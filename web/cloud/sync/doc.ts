// SyncDoc: one notebook's, board's or chat's patch log (web/cloud/design/sync-server.md
// §4).  Named idFromName("doc:" + owner_hash + ":" + doc), so two accounts
// never name the same object.  Reached only from its owner's account object
// (account.ts), which authenticates, pins blobs and admits grants' writes;
// this object holds the graph and the access list, and decides each batch:
//
// - membership is exact (§4.2): each patchflow client's patches carry a
//   consecutive cseq; clients.next_cseq is the next one, so every cseq below
//   it was accepted and none at or above it was; a resend is matched by id
//   in `ranges`; every parent is looked up exactly;
// - the graph is checked and returned beside opaque payloads (§4.1): the
//   server slices payloads by size and never parses them;
// - one batch row per batch, one `ranges` row per client in it (§4);
// - expect_head is compare-and-swap in the same transaction (§4.4);
// - a grant's write commits only if its admission isn't fenced or expired
//   (§4.5); a forward after its pin_expires is refused (§4.3);
// - clearing history installs the root in the new epoch in the same
//   transaction (§4.6);
// - slice 2 (plan-sync-slice2-r9 §5.1, §5.5): each batch's `recv` is
//   max(now, last_recv, recv_floor), so it never goes back and never falls
//   below a collection's cutoff; each batch row carries the chain, hashed over
//   exactly the bytes stored; `pull{upto}` reads a prefix.

import { DurableObject } from "cloudflare:workers";
import { SyncError, LIMITS, RECHECK_MS, attempt, attemptAsync, clientOf, enc, fields, isNat, parseMessage, toB64, type Batch, type Env, type Head, type Result } from "../../sync-protocol/protocol.ts";
export { unwrap, type Result } from "../../sync-protocol/protocol.ts";
import { chainNext, chainSeed, checkDocClaim, checkDocFence, checkUpto, concat, enc as lp, fromHex, hex, utf8 } from "../../sync-protocol/doc-protocol.ts";
import { CHARGE, CLAIM_BOUNDS, DOC_CAPS, FLOOR, FLOOR_LEGACY, FLOOR_LEGACY_V3, FLOOR_V3, LEGACY_ROW, claimsUnused, MIGRATE_SCHEMA_CHARGE, SNAPSHOT_CADENCE, batchRowCharge, clientsCharge, snapshotCharge, snapshotsKept, snapshotsTableCharge, fenceReserve, fieldsBytes, fenceRows, fixedCharge, rangeCharge } from "./charge.ts";
import { clearsHistory, notCleared, testMode, type SyncEnv } from "../../sync/env.ts";
import { SESSION_CHECK_DUE, pastEnd, recheckMs, sessionEnd } from "./session-end.ts";
import { wire, wireRefuseStale, wireText } from "./wire.ts";
import { FloorCache, admitted, floorResult, isStaleBuild, registry, releaseOf, served } from "./floors.ts";
import { CHECKPOINT_STORE_READY, TAIL_DUE_BYTES, TAIL_DUE_PATCHES, TAIL_ITEM_CAP, TAIL_PATCHES_CAP, capState, committedMin, formatTail, isDue, itemBytes, itemBytesOf, overCap, parseTail, utf8Length, type CapInputs, type CapWhy, type ItemFields, type Tail } from "./tail.ts";
import { CHECKPOINT_KEEP_BYTES, PRUNE_MAX, SERVED_MAX, SERVED_MS, checkId, isHold, issueToken, reserveRefusal, sameId, tokenCovers, type CkIdentity, type CkMarker, type CkSlot, type Store } from "./checkpoint.ts";

/** Who sent a batch, as the account object authenticated it. */
export interface Writer {
  /** the account whose session or grant this is */
  account: string;
  /** "session:<device>" or "grant:<id>": a patchflow client is bound to one (§4.2) */
  writer: string;
  /** "person" or "agent:<name>": set by the server, never by the client (§5.2) */
  author: string;
  device: string;
  /** the writer's release, from its account socket (or its document socket's ticket): the floors' check (census r3 §2) */
  release?: unknown;
}
export interface BatchIn extends Writer {
  batch: Batch;
  /** the forwarding account socket's connection (BH-0 r9 §5.3), with snapshots on only: its own commit moves its
   * served coverage on when contiguous */
  conn?: string;
  /** the fence generation each client in the batch was sent under, every one of them (r9 §5.8; doc-protocol's checkFgen) */
  fgen: Record<string, number>;
  /** the account object's pin of the batch's blobs lapses then (§4.3) */
  pin_expires: number;
  /** a grant's write: its admission (§4.5) */
  admit?: { id: string; expires: number };
  /** which socket the batch came by, as the account object knows it (its own socket, or a document socket's
   * socketBatch); kept only in test mode's delivery log (force-reload cloud PR A2, B1) */
  via?: "account" | "doc";
  /** a session's write: its session and the session's end, ms (§2): the write commits only if neither the session is
   * fenced here nor its end has passed (S07) */
  session?: SessionIn;
}
/** The session behind a forwarded write (§2). */
export interface SessionIn { hash: string; expires: number }
export interface BatchOut {
  head: Head;
  /** the bytes stored (the new patches' payloads) */
  bytes: number;
  /** the document's bytes in all, after this batch: what the account object records (CORR-321-2) */
  total: number;
  /** the seq of the stored batch, if any patch was new */
  seq?: number;
  new: number;
  /** resent patches, by id: the seq they were first stored in */
  resent: Record<string, number>;
  /** the blobs the new patches use (the account object holds their pins) */
  blobs: string[];
  /** the head's chain, lowercase hex (r9 §5.1); null in an epoch begun before slice 2 */
  chain: string | null;
  /** the totals' revision: raised with every change to them, so the account applies only a newer total (CORR-SYNC13-2) */
  total_rev: number;
  /** with the history cap effective, once a checkpoint is due (BH-0 r9 §4): the tail after this batch */
  checkpoint?: { due: true; tail_patches: number; tail_bytes: number };
}
/** The ack's `batch` for a stored or resent batch (one shape for the account socket and the document socket) */
export const ackBatch = (out: BatchOut) => ({ seq: out.seq, new: out.new, resent: out.resent, head: { ...out.head, chain: out.chain }, ...(out.checkpoint ? { checkpoint: out.checkpoint } : {}) });
/** doc-protocol.ts's refusals as the server's: the same code and detail (they are thrown as plain objects). */
export function docCheck<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof SyncError) throw e;
    const x = e as { code?: string; message?: string; detail?: Record<string, unknown> };
    if (x?.code === "invalid" || x?.code === "limit") throw new SyncError(x.code, x.message ?? "invalid", x.detail);
    throw e;
  }
}
/** A claim's answer (r9 §5.8), with the document's head and totals for the account object. */
export interface ClaimOut { client: string; fgen: number; next_cseq: number; head: Head; total: number; total_rev: number }
/** A fence's answer (r9 §5.8): each client's terminal state, or absent (never claimed). */
export interface FenceOut { clients: ({ client: string; fgen: number; next_cseq: number } | { client: string; absent: true })[] }
/** What a document reports of its totals: to its init, to info(), and to the account's noteTotal. */
export interface Totals { head: Head; total: number; total_rev: number }
export interface PullOut {
  epoch: number;
  /** with its chain (hex; null in an epoch begun before slice 2), r9 §5.1 */
  head: Head & { chain: string | null };
  items: PullItem[];
  more: boolean;
}

type Row = Record<string, SqlStorageValue>;
/** the history cap's inert reasons already said in this isolate (BH-0 r9 §2: once per isolate, not per request) */
const capLogged = new Set<CapWhy>();
const capLog: CapWhy[] = [];
/**
 * Every message to a socket goes by wire.ts (INV-A7), and only while the socket's session is, as far as this socket
 * knows, live: at or after its stored end nothing is sent and the socket is closed at once (SESSION_CHECK_DUE, so the
 * client connects again and is authenticated afresh), whatever sent it (an answer, another device's patches, presence,
 * a count).  The alarm only cleans up sockets that go quiet (session-end.ts).
 */
const send = (ws: WebSocket, v: unknown) => {
  if (live(ws)) wire(ws, v);
};
/** Whether a socket's session is live as far as it knows; past its stored end, the socket is closed (SESSION_CHECK_DUE)
 * and false: every message to a socket asks this first, whichever wire.ts call sends it. */
const live = (ws: WebSocket): boolean => {
  const att = ws.deserializeAttachment() as SocketAtt | null;
  if (att && !pastEnd(att.session_expires)) return true;
  try {
    ws.close(SESSION_CHECK_DUE, "session check due");
  } catch {}
  return false;
};
/** A patch's pin reference (web/cloud/design/sync-server.md §4.3). */
export const patchRef = (e: Env) => `patch:${clientOf(e.id)}:${e.cseq}:${e.id}`;
type SqlStorageValue = ArrayBuffer | string | number | null;

/** schema v3's clients, as `name` (the table, or its migration shadow). */
function CLIENTS_V3(name: string): string {
  return `CREATE TABLE IF NOT EXISTS ${name} (epoch INTEGER NOT NULL, client TEXT NOT NULL, writer TEXT NOT NULL, next_cseq INTEGER NOT NULL, last_id TEXT NOT NULL, fgen INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER, PRIMARY KEY (epoch, client)) WITHOUT ROWID`;
}
/** schema v3's ranges, as `name`: a rowid table, as before (the recount pages it by rowid). */
function RANGES_V3(name: string): string {
  return `CREATE TABLE IF NOT EXISTS ${name} (epoch INTEGER NOT NULL, client TEXT NOT NULL, first_cseq INTEGER NOT NULL, last_cseq INTEGER NOT NULL, first_id TEXT NOT NULL, last_id TEXT NOT NULL, seq INTEGER NOT NULL, ids TEXT NOT NULL, PRIMARY KEY (epoch, client, first_cseq))`;
}
function RANGES_ID_V3(table: string, index: string): string {
  return `CREATE INDEX IF NOT EXISTS ${index} ON ${table} (epoch, client, first_id)`;
}

// (the tables keyed by text are WITHOUT ROWID, r9 §5.7 errata: a rowid table keyed by text keeps a second
// copy of its key in a hidden index, a page more each and about twice the bytes a row.  A document made
// before keeps its rowid tables, and is charged for them: legacy() below.)
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS acl (account TEXT PRIMARY KEY, role TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS batches (seq INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, author TEXT, writer TEXT, device TEXT, recv INTEGER, envs TEXT NOT NULL, body BLOB NOT NULL, blobs TEXT, chain BLOB, admission TEXT)",
  "CREATE INDEX IF NOT EXISTS batches_admission ON batches (admission) WHERE admission IS NOT NULL",
  // (schema v3, 2b r4 §2.1: clients and ranges keyed by epoch, so a new epoch never meets an old one's rows;
  // clients carry r9 §5.8's fgen and claimed_at, used from stage 2b-3)
  CLIENTS_V3("clients"),
  RANGES_V3("ranges"),
  RANGES_ID_V3("ranges", "ranges_id"),
  "CREATE TABLE IF NOT EXISTS fenced (admission TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID",
  // (a pin's whole identity: (doc, epoch, ref, sha256), so a late release can only remove its own pin, CORR-D81-3)
  "CREATE TABLE IF NOT EXISTS releases (epoch INTEGER NOT NULL, ref TEXT NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY (epoch, ref, sha256)) WITHOUT ROWID",
  // (revoked sessions this document was told of: checked before an attach and on every message, CORR-D81-7)
  "CREATE TABLE IF NOT EXISTS session_fences (session_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID",
];
/** The schema of a document made before the errata (tests only: a DEV document's, to check its charges). */
const LEGACY_SCHEMA = SCHEMA.map((q) => q.replace(/ WITHOUT ROWID$/, ""));
/** The schema version a document's tables have: 3 since stage 2b-2 (meta's `schema`; absent is 2). */
const SCHEMA_VERSION = "3";
/** The v2 clients and ranges (tests only: a document made before 2b-2, to migrate it). */
const V2_TABLES = [
  "CREATE TABLE IF NOT EXISTS clients (client TEXT PRIMARY KEY, writer TEXT NOT NULL, next_cseq INTEGER NOT NULL, last_id TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS ranges (client TEXT NOT NULL, first_cseq INTEGER NOT NULL, last_cseq INTEGER NOT NULL, first_id TEXT NOT NULL, last_id TEXT NOT NULL, seq INTEGER NOT NULL, ids TEXT NOT NULL, PRIMARY KEY (client, first_cseq))",
  "CREATE INDEX IF NOT EXISTS ranges_id ON ranges (client, first_id)",
];
/** The v3 migration's page (LIMIT-SS2B-MIGRATE-1): rows copied in one transaction, and pages a request may do. */
const MIGRATE_ROWS = 1000;
/** The clients takenOf names at most. */
const TAKEN = 200;
const MIGRATE_PAGES = 4;
/** A batch row's text fields' bytes, as fieldsBytes counts them (UTF-8). */
const FIELDS = "coalesce(length(CAST(author AS BLOB)), 0) + coalesce(length(CAST(writer AS BLOB)), 0) + coalesce(length(CAST(device AS BLOB)), 0) + coalesce(length(CAST(admission AS BLOB)), 0)";
/** The charges' version kept in meta: totals counted under any other (or none) are counted again. */
// ("3": schema v3's clients and ranges rows, and each clients row charged its own record, charge.ts's clientsCharge;
// "4": the fixed floor through HEADROOM, charge.ts's FLOOR.  A document counted under "3" (its floor 13 pages exactly)
// is counted again on its first request, as any earlier version is, and reports its new total to its account)
const CHARGES = "4";

/** A batch as `batches` carries it: with its `recv` and its chain (hex; null before slice 2), r9 §5.1. */
export interface PullItem { seq: number; author: string; writer: string; device: string; recv: number; chain: string | null; patches: Env[]; body: string }
const item = (r: Row): PullItem => ({
  seq: Number(r.seq), author: String(r.author), writer: String(r.writer), device: String(r.device), recv: Number(r.recv),
  chain: r.chain === null || r.chain === undefined ? null : hex(new Uint8Array(r.chain as ArrayBuffer)),
  patches: JSON.parse(String(r.envs)), body: toB64(new Uint8Array(r.body as ArrayBuffer)),
});
/**
 * h_b (r9 §5.1): SHA-256("sb-sync-batch-v1" ‖ enc(envs as stored) ‖ body as stored), by WebCrypto,
 * before the transaction, since nothing awaits inside one.  The same bytes as the contract's batchHash.
 */
export async function batchPrehash(envs: string, body: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", concat([utf8("sb-sync-batch-v1"), lp(envs), body]) as Uint8Array<ArrayBuffer>));
}
/** What a batch stores: its new patches only, their envelopes as stored, and their payloads sliced out (§4.2). */
interface Selected { fresh: { env: Env; start: number }[]; resent: Record<string, number>; envs: Env[]; envsJson: string; body: Uint8Array }
/** How often a batch's prehash is retried when its client's state moved meanwhile, before `busy` (r9 §5.1). */
const PREHASH_TRIES = 3;
/** The legacy recount's page (LIMIT-PR13-2): rows and bytes read, and pages a request may do. */
const RECOUNT_ROWS = 500;
const RECOUNT_BYTES = 8 << 20;
const RECOUNT_PAGES = 4;
/**
 * A cleared epoch's paged deletion (2b r4 §2.4): the rows and bytes one step deletes at most, the alarm's pause
 * between steps, and how many retired epochs may wait (a clear past them is refused with `limit`).  Fixed, not
 * configurable (2b r4 §5).
 */
const RETIRE_ROWS = 1000;
const RETIRE_BYTES = 8 << 20;
const RETIRE_PAUSE_MS = 250;
const RETIRED_MAX = 4;
/**
 * The deletion's stages, in order (2b r4 §2.4).  The tables of the first three are made when first used, from stage
 * 2b-7 on (snapshots, compaction); an absent table is empty, so its stage passes at once.  Outputs have none: they are
 * never synced (William, Oct 26).
 */
const RETIRE_STAGES = ["compaction", "snapshots", "segments", "batches", "ranges", "clients"] as const;
type RetireStage = (typeof RETIRE_STAGES)[number];
/** Where a document's deletion stands: whether any remains, the retired epochs with their stages, and the releases waiting. */
export interface RetireOut { more: boolean; retired: [number, string][]; releases: number }
/**
 * A step waits while this many releases are queued for the account, and writes at most about as many (always at least
 * one row's): so a clear's blobs reach `releases` no faster than the alarm hands them back (the size fixture's backlog,
 * 2b r4 §6), and a retired epoch's rows, already charged, never wait behind an unbounded queue.
 */
const RELEASE_BACKLOG = 1000;
/**
 * A deleted document's tables, and each one's key, in the order its pages delete them (2b r4 §2.5).  `meta` goes last,
 * with the storage.  A table made when first used (from 2b-7 on) is added here by the stage that makes it.
 */
/** The snapshots table (2b r4 §3.3), made by the first registration (D-M3); a legacy document gets the rowid form. */
/** Checkpoint release debt (BH-0 r9 §6.4's D): a snapshot row moved to `releases`, its bytes counted until the account
 * acknowledges the release (the releases row's deletion) */
const CK_DEBT_DDL = "CREATE TABLE IF NOT EXISTS ck_debt (epoch INTEGER NOT NULL, at_seq INTEGER NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (epoch, at_seq)) WITHOUT ROWID";
/** A checkpoint's commit, as the account object forwards it (BH-0 r9 §5, §6.4 step 2) */
interface CkCommit { account: string; conn?: string; device?: string; epoch: number; at_seq: number; sha256: string; bytes: number; cut_patch: string; chain?: string; hold: string; cgen: number; kept: number; pin_expires: number; release?: unknown; session?: string; session_expires?: number; sent?: number; rev?: number }
const SNAPSHOTS_DDL = "CREATE TABLE IF NOT EXISTS snapshots (epoch INTEGER NOT NULL, at_seq INTEGER NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, recv INTEGER NOT NULL, PRIMARY KEY (epoch, at_seq)) WITHOUT ROWID";
/** A registered snapshot's answer: its at_seq, the head and totals, and the epoch's snapshots kept, newest first. */
export interface SnapshotOut { at_seq: number; head: Head; total: number; total_rev: number; kept: number[] }
/** `pinned`'s items at most (2b r4 §3.1, fixed). */
const PINNED_MAX = 1000;
const PURGE_TABLES: [string, string][] = [
  ["batches", "seq"], ["ranges", "rowid"], ["clients", "epoch, client"], ["snapshots", "epoch, at_seq"], ["releases", "epoch, ref, sha256"], ["ck_debt", "epoch, at_seq"],
  ["fenced", "admission"], ["session_fences", "session_hash"], ["acl", "account"],
];
/**
 * The session fence's overflow (LIMIT-PR13-1, auth's conditions): an attach
 * whose ticket the account minted at or before fence_all_before + this margin
 * is refused (clock skew between the two objects), and fence_all_before is
 * kept at least the longest ticket's life + a lease's + this margin.
 * Admin-configurable through the environment (SYNC_FENCE_SKEW_MS); the default here.
 */
const FENCE_SKEW_MS = 5_000;
const TICKET_LIFE_MS = 2 * 60_000;
const LEASE_LIFE_MS = 15 * 60_000;

/** What a document socket carries across hibernation. */
interface SocketAtt { account: string; session: string; session_expires: number; device: string; socket: string; role: string; checked: number; owner?: string; release?: unknown }
/** A presence message's largest size, in UTF-8 bytes, and how many a socket relays a second: never stored (§7.9). */
const PRESENCE_BYTES = 4096;
const PRESENCE_RATE = 10;

export class SyncDoc extends DurableObject<SyncEnv> {
  protected sql: SqlStorage;
  /** this object's cache of the force-reload floors (plan r7.2 §2; census r3 §1) */
  private floors = new FloorCache();
  /** Whether this object's writes are floored: every SyncDoc's are.  The DEV size probe's own class (dev-probe.ts,
   * SYNC_DOC_PROBE: DEV only, its own namespace and fixtures, never a user's document, and by design none of this
   * class's outbound bindings) says no (census r3 §1, M7) */
  protected floorsOn(): boolean {
    return true;
  }
  /** The floors' check, a commit's FIRST statement (census r3 §1) */
  private floorCheck(a: { release?: unknown }): void {
    if (this.floorsOn()) this.floors.check(releaseOf(a));
  }
  /** One commit under the floors: a fresh fill awaited, then `run`, whose transaction checks the floors as its first
   * statement; an entry gone stale between the two retried (at most RETRIES); the sentinels answered as `busy` */
  private async floorCommit<T>(run: () => Result<T> | Promise<Result<T>>): Promise<Result<T>> {
    if (!this.floorsOn()) return run();
    try {
      return await admitted(this.floors, this.env.SHARE_DB, run);
    } catch (e) {
      const r = floorResult(e);
      if (r) return r as Result<T>;
      throw e;
    }
  }

  constructor(ctx: DurableObjectState, env: SyncEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // (no table is made until the owner's account object initializes the document)
  }

  private one(q: string, ...b: unknown[]): Row | undefined {
    return this.sql.exec(q, ...b).toArray()[0] as Row | undefined;
  }
  private get(k: string): string | undefined {
    return this.one("SELECT v FROM meta WHERE k = ?", k)?.v as string | undefined;
  }
  private set(k: string, v: string | number) {
    this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, String(v));
  }
  private exists(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'meta'") !== undefined && this.get("doc") !== undefined;
  }
  private head(): Head {
    return { epoch: Number(this.get("epoch") ?? 0), seq: Number(this.get("head_seq") ?? 0) };
  }
  /** The caller's role, or a refusal that looks like a missing document. */
  private role(account: string, write: boolean): string {
    if (!this.exists() || this.get("deleted")) throw new SyncError("unknown_doc", "no such document");
    const r = this.one("SELECT role FROM acl WHERE account = ?", account)?.role as string | undefined;
    if (!r) throw new SyncError("unknown_doc", "no such document");
    if (write && r !== "owner" && r !== "editor") throw new SyncError("forbidden", "this document is read-only for you");
    return r;
  }

  /**
   * Slice 2's state on a document made before it (r9 §5.1), once per instance:
   * the `chain` column; `last_recv` from the stored batches; `recv_floor` 0;
   * and `chain_head`, the epoch's seed if the epoch is empty, else "" (an epoch
   * begun before slice 2 has no chain: its batches, and later ones in it, serve
   * `chain: null` until its next clear starts a chained epoch).
   */
  private upgraded = false;
  /**
   * Run before any request's own transaction, never inside one: the migration
   * commits in a transaction of its own, and only then is it marked done, so a
   * refused request can't roll it back behind a cached flag (CORR-SYNC12-1).
   */
  private ensureUpgraded(pages = MIGRATE_PAGES) {
    if (this.upgraded || !this.exists() || this.get("deleted")) return;
    this.ctx.storage.transactionSync(() => this.migrate());
    // (schema v3, LIMIT-SS2B-MIGRATE-1: in pages, each its own transaction; until the cutover, busy)
    for (let i = 0; i < pages && this.get("schema") !== SCHEMA_VERSION; i++) this.ctx.storage.transactionSync(() => this.migrateV3Page());
    if (this.get("schema") !== SCHEMA_VERSION) {
      this.ctx.waitUntil(this.setAlarmKeepingSockets(Date.now()));
      throw new SyncError("busy", "this document is being upgraded; try again", { retry_after: 1000 });
    }
    this.upgraded = true;
  }
  /**
   * One step of the v3 migration (2b r4 §2.3), in a transaction: clients and
   * ranges are copied, a page at a time, into shadow tables with the v3 keys
   * (epoch: the current one, the only one a v2 document holds rows of), then
   * one cutover drops the old tables and renames the shadows.  meta.migrate
   * holds the phase and the last key copied; every page is idempotent (INSERT
   * OR IGNORE, charging only the rows it inserts), so an abort resumes.  The
   * shadow rows are charged as they are written, so the total covers both
   * copies until the cutover; the cutover sets a charges version that isn't
   * CHARGES, so the paged recount then counts the v3 tables exactly.
   */
  protected migrateV3Page() {
    if (this.get("schema") === SCHEMA_VERSION) return;
    if (this.failMigratePage) {
      this.failMigratePage = false;
      throw new Error("a migration page failed (test seam)");
    }
    const legacy = this.legacy();
    const form = (q: string) => (legacy ? q.replace(/ WITHOUT ROWID$/, "") : q);
    type St = { phase: "clients" | "ranges" | "cutover"; after: string };
    const raw = this.get("migrate");
    if (!raw) {
      // (the old ranges index first: its name is the v3 one's, and nothing reads ranges until the cutover)
      this.sql.exec("DROP INDEX IF EXISTS ranges_id");
      this.sql.exec(form(CLIENTS_V3("clients_v3")));
      this.sql.exec(RANGES_V3("ranges_v3"));
      this.sql.exec(RANGES_ID_V3("ranges_v3", "ranges_id"));
      // (their first pages, charged as they are made: LIMIT-36-1; kept after the cutover, see MIGRATE_SCHEMA_CHARGE)
      this.set("migrate_residue", MIGRATE_SCHEMA_CHARGE);
      this.addBytes(MIGRATE_SCHEMA_CHARGE);
      this.set("migrate", JSON.stringify({ phase: "clients", after: "" } satisfies St));
      this.set("report_pending", 1);
      return;
    }
    const st = JSON.parse(raw) as St;
    const epoch = this.head().epoch;
    if (st.phase === "clients") {
      const rows = this.sql.exec("SELECT client, writer, next_cseq, last_id FROM clients WHERE client > ? ORDER BY client LIMIT ?", st.after, MIGRATE_ROWS).toArray() as Row[];
      let add = 0;
      for (const r of rows) {
        const w = this.sql.exec("INSERT OR IGNORE INTO clients_v3 (epoch, client, writer, next_cseq, last_id) VALUES (?, ?, ?, ?, ?)", epoch, r.client, r.writer, r.next_cseq, r.last_id).rowsWritten;
        if (w > 0) add += clientsCharge(String(r.client), String(r.writer), String(r.last_id), legacy);
      }
      if (add) this.addBytes(add);
      const next: St = rows.length < MIGRATE_ROWS ? { phase: "ranges", after: "-1" } : { phase: "clients", after: String(rows[rows.length - 1].client) };
      this.set("migrate", JSON.stringify(next));
    } else if (st.phase === "ranges") {
      const rows = this.sql.exec("SELECT rowid AS k, client, first_cseq, last_cseq, first_id, last_id, seq, ids FROM ranges WHERE rowid > ? ORDER BY rowid LIMIT ?", Number(st.after), MIGRATE_ROWS).toArray() as Row[];
      let add = 0;
      for (const r of rows) {
        const w = this.sql.exec("INSERT OR IGNORE INTO ranges_v3 (epoch, client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", epoch, r.client, r.first_cseq, r.last_cseq, r.first_id, r.last_id, r.seq, r.ids).rowsWritten;
        if (w > 0) add += rangeCharge(JSON.parse(String(r.ids)) as string[]);
      }
      if (add) this.addBytes(add);
      const next: St = rows.length < MIGRATE_ROWS ? { phase: "cutover", after: "" } : { phase: "ranges", after: String(rows[rows.length - 1].k) };
      this.set("migrate", JSON.stringify(next));
    } else {
      // (the cutover: one transaction, after both copies are complete)
      this.sql.exec("DROP TABLE clients");
      this.sql.exec("DROP TABLE ranges");
      this.sql.exec("ALTER TABLE clients_v3 RENAME TO clients");
      this.sql.exec("ALTER TABLE ranges_v3 RENAME TO ranges");
      this.sql.exec("DELETE FROM meta WHERE k = 'migrate'");
      this.set("schema", SCHEMA_VERSION);
      // (counted again from the v3 rows, by the paged recount: until then the total stays the overcount)
      this.set("charges", "v3-migrated");
    }
    this.set("report_pending", 1);
  }
  private migrate() {
    try {
      this.sql.exec("SELECT chain FROM batches LIMIT 0");
    } catch {
      this.sql.exec("ALTER TABLE batches ADD COLUMN chain BLOB");
    }
    if (this.get("chain_head") === undefined) {
      const { epoch } = this.head();
      const any = this.one("SELECT 1 AS x FROM batches WHERE epoch = ? LIMIT 1", epoch) !== undefined;
      this.set("chain_head", any ? "" : hex(chainSeed(this.get("owner_hash")!, this.get("doc")!, epoch)));
      this.set("last_recv", Number(this.one("SELECT max(recv) AS m FROM batches")?.m ?? 0));
      if (this.get("recv_floor") === undefined) this.set("recv_floor", 0);
    }
  }

  /**
   * r9 §5.7's totals for a document made before them (LIMIT-PR13-2): counted
   * from its rows in pages, each its own transaction of at most RECOUNT_ROWS
   * rows and RECOUNT_BYTES bytes read, with the table, cursor and running sum
   * kept in meta, so an abort resumes where it stopped.  A request does at most
   * RECOUNT_PAGES pages; until the count is done, writes and info() answer busy
   * and the alarm goes on.  Nothing changes the counted rows meanwhile: writes
   * wait, and the alarm drains no releases (fence rows sit in the fixed reserve).
   */
  private async ensureTotals(pages = RECOUNT_PAGES): Promise<void> {
    this.ensureUpgraded();
    if (!this.exists() || this.get("deleted")) return;
    if (this.get("do_bytes") !== undefined) {
      if (this.get("charges") === CHARGES) return;
      // (counted under the earlier charges, by slice 2a-i's code: counted again, from the rows)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM meta WHERE k = 'do_bytes' OR k = 'recount'");
      });
    }
    for (let i = 0; i < pages; i++) {
      if (!this.ctx.storage.transactionSync(() => this.recountPage())) continue;
      // (counted: the new totals are the alarm's to report, armed now, so a request refused after this, whose
      // answer carries no total, still has them reach the account, CORR-38-R3-REV-A-1)
      if (this.get("report_pending")) await this.setAlarmKeepingSockets(Date.now());
      return;
    }
    await this.setAlarmKeepingSockets(Date.now());
    throw new SyncError("busy", "this document is being counted; try again", { retry_after: 1000 });
  }
  /** One page of the recount; true once the totals are set. */
  private recountPage(): boolean {
    if (this.get("do_bytes") !== undefined) return true;
    const raw = this.get("recount");
    type St = { charges: string; phase: "batches" | "ranges" | "clients"; after: number | string; acc: number };
    let st = raw ? (JSON.parse(raw) as St) : null;
    // (progress kept under other charges, or before they were kept with it, has their fixed charge in its acc: it is
    // dropped and the count starts again, once; progress under these charges resumes, CORR-38-REV-A-1)
    if (st && st.charges !== CHARGES) st = null;
    if (!st) {
      const rows = fenceRows(Number(this.get("fence_rows") ?? NaN) || undefined);
      this.set("fence_rows", rows);
      const count = (t: string) => Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n);
      st = { charges: CHARGES, phase: "batches", after: -1, acc: this.fixedRows(rows, count) };
    }
    let n = 0, bytes = 0, more = false;
    let last: number | string = st.after;
    const q = st.phase === "batches"
      ? this.sql.exec(`SELECT seq AS k, envs, length(body) AS b, ${FIELDS} AS f FROM batches WHERE seq > ? ORDER BY seq`, st.after)
      : st.phase === "ranges"
        ? this.sql.exec("SELECT rowid AS k, ids FROM ranges WHERE rowid > ? ORDER BY rowid", st.after)
        // (clients by their key, (epoch, client), as a JSON pair: the last one counted)
        : this.sql.exec("SELECT epoch, client, writer, last_id FROM clients WHERE (epoch, client) > (?, ?) ORDER BY epoch, client", ...(JSON.parse(String(st.after)) as [number, string]));
    for (const r of q as Iterable<Row>) {
      if (n >= RECOUNT_ROWS || bytes >= RECOUNT_BYTES) {
        more = true;
        break;
      }
      if (st.phase === "batches") {
        const envs = String(r.envs);
        bytes += envs.length;
        st.acc += batchRowCharge(envs, Number(r.b), Number(r.f));
        last = Number(r.k);
      } else if (st.phase === "ranges") {
        const ids = String(r.ids);
        bytes += ids.length;
        st.acc += rangeCharge(JSON.parse(ids) as string[]);
        last = Number(r.k);
      } else {
        bytes += String(r.client).length + String(r.writer).length + String(r.last_id).length;
        st.acc += clientsCharge(String(r.client), String(r.writer), String(r.last_id), this.legacy());
        last = JSON.stringify([Number(r.epoch), String(r.client)]);
      }
      n++;
    }
    if (more) {
      this.set("recount", JSON.stringify({ ...st, after: last }));
      return false;
    }
    if (st.phase === "batches") {
      this.set("recount", JSON.stringify({ charges: CHARGES, phase: "ranges", after: -1, acc: st.acc } satisfies St));
      return false;
    }
    if (st.phase === "ranges") {
      this.set("recount", JSON.stringify({ charges: CHARGES, phase: "clients", after: JSON.stringify([-1, ""]), acc: st.acc } satisfies St));
      return false;
    }
    this.sql.exec("DELETE FROM meta WHERE k = 'recount'");
    this.setBytes(st.acc);
    this.set("charges", CHARGES);
    this.set("report_pending", 1);
    return true;
  }
  /** Whether the totals are counted, under these charges. */
  protected counted(): boolean {
    return this.get("do_bytes") !== undefined && this.get("charges") === CHARGES;
  }
  private skewMs(): number {
    const v = Number((this.env as { SYNC_FENCE_SKEW_MS?: string }).SYNC_FENCE_SKEW_MS);
    return Number.isSafeInteger(v) && v >= 0 ? v : FENCE_SKEW_MS;
  }
  /**
   * Whether this document has the rowid schema it was made with before the
   * errata (DEV and test documents only: none in production).  It keeps it,
   * and is charged for it: a larger fixed charge, and LEGACY_ROW for each
   * releases row and each pair of fence rows.
   */
  private legacyCache: boolean | undefined;
  protected legacy(): boolean {
    if (this.legacyCache === undefined) {
      const q = this.one("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'meta'")?.sql;
      if (q === undefined) return false;
      this.legacyCache = !/WITHOUT ROWID\s*$/i.test(String(q));
    }
    return this.legacyCache;
  }
  private releaseCharge(): number {
    return this.legacy() ? LEGACY_ROW : CHARGE.releases;
  }
  /** The fixed charge, any fence rows over the reserve, the releases rows, and a v3 migration's residue (clients rows are charged each, with the rows). */
  private fixedRows(rows: number, count: (t: string) => number): number {
    const legacy = this.legacy();
    const fenceBytes = legacy
      ? Math.ceil(((count("fenced") + count("session_fences")) * LEGACY_ROW) / 2)
      : count("fenced") * CHARGE.fenced + count("session_fences") * CHARGE.session_fences;
    return fixedCharge(rows, legacy) + Math.max(0, fenceBytes - fenceReserve(rows, legacy)) + count("releases") * this.releaseCharge() + Number(this.get("migrate_residue") ?? 0) + this.snapshotsCharge() + this.ckDebtCharge();
  }
  /** The snapshots table's charge (2b-7): its first pages once made, and each row's (a few rows: K an epoch, at most 8). */
  private snapshotsCharge(): number {
    if (!this.hasTable("snapshots")) return 0;
    const legacy = this.legacy();
    return snapshotsTableCharge(legacy) + Number(this.one("SELECT COUNT(*) AS n FROM snapshots")!.n) * snapshotCharge(legacy);
  }
  private fenceRowCap(): number {
    return fenceRows(Number(this.get("fence_rows") ?? NaN) || undefined);
  }
  /** fixedRows now, counted from the tables (a clear's change to it: the fence rows it drops). */
  private fixedNow(): number {
    return this.fixedRows(this.fenceRowCap(), (t: string) => Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n));
  }

  // ---- retired epochs (2b r4 §2.4): meta's `retired`, a JSON list of [epoch, stage], lowest epoch first

  /** The epochs cleared and not yet deleted, each with the stage its deletion is at. */
  private retiredEpochs(): [number, RetireStage][] {
    const r = this.get("retired");
    return r ? (JSON.parse(r) as [number, RetireStage][]) : [];
  }
  private setRetired(list: [number, RetireStage][]) {
    if (list.length) this.set("retired", JSON.stringify(list));
    else this.sql.exec("DELETE FROM meta WHERE k = 'retired'");
  }
  protected hasTable(t: string): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t) !== undefined;
  }
  /**
   * One step of a retired epoch's deletion (2b r4 §2.4), inside a transaction: on the lowest retired epoch's current
   * stage, up to RETIRE_ROWS rows and RETIRE_BYTES bytes of that epoch, by key; their blobs' whole identities written
   * to `releases`; the rows deleted by the same keys, each one's charge with it, and the releases rows' added.  Once
   * the stage's table holds no row of that epoch the next stage follows, and after the last the epoch is gone.  It
   * needs no cursor: a retired epoch gets no new row, so a step repeated after an abort finds what is left.  While
   * RELEASE_BACKLOG releases wait for the account it does nothing.  True while any deletion remains.
   */
  protected retireStep(): boolean {
    const list = this.retiredEpochs();
    if (list.length === 0) return false;
    // (the stages whose table is absent pass at once, in this step: an absent table is empty)
    const own = (s: RetireStage) => s === "batches" || s === "ranges" || s === "clients";
    while (!own(list[0][1]) && !this.hasTable(list[0][1])) list[0] = [list[0][0], RETIRE_STAGES[RETIRE_STAGES.indexOf(list[0][1]) + 1]];
    this.setRetired(list);
    const [epoch, stage] = list[0];
    const releases = () => Number(this.one("SELECT COUNT(*) AS n FROM releases")!.n);
    const queued = releases();
    if (queued >= RELEASE_BACKLOG) return true;
    let d = 0;
    if (stage === "batches") {
      const rows = this.sql.exec(`SELECT seq, envs, length(body) AS b, ${FIELDS} AS f FROM batches WHERE epoch = ? ORDER BY seq LIMIT ?`, epoch, RETIRE_ROWS).toArray() as Row[];
      let bytes = 0, blobs = 0, n = 0;
      for (const r of rows) {
        const envsJson = String(r.envs);
        const envs = JSON.parse(envsJson) as Env[];
        const k = envs.reduce((m, e) => m + (e.blobs?.length ?? 0), 0);
        if (n > 0 && (bytes + envsJson.length + Number(r.b) > RETIRE_BYTES || blobs + k > RELEASE_BACKLOG)) break;
        bytes += envsJson.length + Number(r.b);
        blobs += k;
        for (const e of envs) for (const sha of e.blobs ?? []) this.sql.exec("INSERT OR IGNORE INTO releases (epoch, ref, sha256) VALUES (?, ?, ?)", epoch, patchRef(e), sha);
        this.sql.exec("DELETE FROM batches WHERE seq = ?", r.seq);
        d -= batchRowCharge(envsJson, Number(r.b), Number(r.f));
        n++;
      }
      // (the releases rows written, counted from the table: a rowid table's rowsWritten counts its index entries too)
      d += (releases() - queued) * this.releaseCharge();
    } else if (stage === "ranges") {
      let bytes = 0, n = 0;
      for (const r of this.sql.exec("SELECT rowid AS k, ids FROM ranges WHERE epoch = ? ORDER BY client, first_cseq LIMIT ?", epoch, RETIRE_ROWS).toArray() as Row[]) {
        const ids = String(r.ids);
        if (n > 0 && bytes + ids.length > RETIRE_BYTES) break;
        bytes += ids.length;
        this.sql.exec("DELETE FROM ranges WHERE rowid = ?", r.k);
        d -= rangeCharge(JSON.parse(ids) as string[]);
        n++;
      }
    } else if (stage === "snapshots") {
      // (a retired epoch's snapshots: each blob's identity to releases, the row and its charge gone; a few rows)
      const queued0 = releases();
      for (const r of this.sql.exec("SELECT at_seq, sha256, bytes FROM snapshots WHERE epoch = ? ORDER BY at_seq LIMIT ?", epoch, RETIRE_ROWS).toArray() as Row[]) {
        this.sql.exec("INSERT OR IGNORE INTO releases (epoch, ref, sha256) VALUES (?, ?, ?)", epoch, `snapshot:${Number(r.at_seq)}`, r.sha256);
        this.sql.exec("DELETE FROM snapshots WHERE epoch = ? AND at_seq = ?", epoch, r.at_seq);
        d -= snapshotCharge(this.legacy());
        // (its bytes stay counted as debt until the account acknowledges: BH-0 r9 §6.4)
        this.toDebt(epoch, Number(r.at_seq), String(r.sha256), Number(r.bytes));
      }
      d += (releases() - queued0) * this.releaseCharge();
    } else if (stage === "clients") {
      for (const r of this.sql.exec("SELECT client, writer, last_id FROM clients WHERE epoch = ? ORDER BY client LIMIT ?", epoch, RETIRE_ROWS).toArray() as Row[]) {
        this.sql.exec("DELETE FROM clients WHERE epoch = ? AND client = ?", epoch, r.client);
        d -= clientsCharge(String(r.client), String(r.writer), String(r.last_id), this.legacy());
      }
    } else if (this.hasTable(stage)) {
      // (a table made when first used whose stage has no step here: never before the stage that makes it adds one)
      throw new Error(`no deletion step for ${stage}`);
    }
    if (d !== 0) {
      this.addBytes(d);
      this.set("report_pending", 1);
    }
    // (the stage is done once its table holds no row of the epoch: an absent table never does)
    if (!this.hasTable(stage) || !this.one(`SELECT 1 AS x FROM ${stage} WHERE epoch = ? LIMIT 1`, epoch)) {
      const at = RETIRE_STAGES.indexOf(stage);
      if (at + 1 < RETIRE_STAGES.length) list[0] = [epoch, RETIRE_STAGES[at + 1]];
      else list.shift();
      this.setRetired(list);
    }
    return list.length > 0;
  }

  // ---- the document's whole budget (r9 §5.7)

  /** `do_bytes`: everything in this object's SQLite, by §5.7's charges. */
  protected doBytes(): number {
    return Number(this.get("do_bytes") ?? 0);
  }
  /** `total`: do_bytes plus segments' R2 bytes (none before stage 2b). */
  private total(): number {
    return Number(this.get("total") ?? 0);
  }
  private setBytes(n: number) {
    this.set("do_bytes", n);
    this.set("total", n);
    this.set("total_rev", this.totalRev() + 1);
  }
  private totalRev(): number {
    return Number(this.get("total_rev") ?? 0);
  }
  private totals(): Totals {
    return { head: this.head(), total: this.total(), total_rev: this.totalRev() };
  }
  /** Change both totals by `d` (in the transaction that changes the rows); the new total. */
  private addBytes(d: number): number {
    const n = this.doBytes() + d;
    this.setBytes(n);
    return n;
  }
  private capsOverride: { do_bytes: number; total: number } | null = null;
  /** This document's caps: a course document's, or one's own (r9 §5.7). */
  private caps(): { do_bytes: number; total: number } {
    return this.capsOverride ?? (this.get("course") ? DOC_CAPS.course : DOC_CAPS.own);
  }
  /** Refuse, before anything is written, a change that would take either total over its cap. */
  private fits(charge: number) {
    const cap = this.caps();
    if (this.doBytes() + charge > cap.do_bytes || this.total() + charge > cap.total)
      throw new SyncError("limit", "This document has reached its size limit for syncing.", { limit: "doc_bytes", max: cap.do_bytes, total_max: cap.total });
  }
  /** The document's charge counted from its rows at once (tests, and a clear's small remainder). */
  protected recount(): number {
    const rows = this.fenceRowCap();
    const count = (t: string) => Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n);
    let n = this.fixedRows(rows, count);
    for (const r of this.sql.exec(`SELECT envs, length(body) AS b, ${FIELDS} AS f FROM batches`).toArray() as Row[]) n += batchRowCharge(String(r.envs), Number(r.b), Number(r.f));
    for (const r of this.sql.exec("SELECT ids FROM ranges").toArray() as Row[]) n += rangeCharge(JSON.parse(String(r.ids)) as string[]);
    for (const r of this.sql.exec("SELECT client, writer, last_id FROM clients").toArray() as Row[]) n += clientsCharge(String(r.client), String(r.writer), String(r.last_id), this.legacy());
    return n;
  }
  /** Tests only: the running totals beside a recount from the rows. */
  async testRecount(): Promise<{ do_bytes: number; total: number; total_rev: number; recount: number; counting: boolean } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    // (the slice-2 columns only: a reading never advances the v3 migration, so the fixture can measure it mid-way)
    this.ctx.storage.transactionSync(() => this.migrate());
    return { do_bytes: this.doBytes(), total: this.total(), total_rev: this.totalRev(), recount: this.recount(), counting: !this.counted() };
  }
  /** Tests only: add `n` synthetic old batches (empty envelopes' worth of metadata, its own client each) without charging them, as a document from before §5.7 holds. */
  async testSeedLegacy(a: { n: number }): Promise<void> {
    if (!testMode(this.env) || !this.exists()) return;
    this.ensureUpgraded();
    const head = this.head();
    this.ctx.storage.transactionSync(() => {
      for (let i = 1; i <= a.n; i++) {
        const seq = head.seq + i;
        const id = `${seq.toString(36).padStart(11, "0")}_legacy${i}`;
        this.sql.exec("INSERT INTO batches (seq, epoch, author, writer, device, recv, envs, body, blobs, chain, admission) VALUES (?, ?, 'person', 'session:legacy', 'legacy', 0, ?, ?, NULL, NULL, NULL)", seq, head.epoch, JSON.stringify([{ cseq: 1, id, parents: [], size: 0 }]), new Uint8Array(0));
        if (this.get("schema") === SCHEMA_VERSION) this.sql.exec("INSERT INTO ranges (epoch, client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, ?, 1, 1, ?, ?, ?, ?)", head.epoch, `legacy${i}`, id, id, seq, JSON.stringify([id]));
        else this.sql.exec("INSERT INTO ranges (client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, 1, 1, ?, ?, ?, ?)", `legacy${i}`, id, id, seq, JSON.stringify([id]));
      }
      this.set("head_seq", head.seq + a.n);
      this.set("chain_head", "");
    });
  }
  /** Tests only: the object's SQLite size beside its charge (the databaseSize fixture, r9 §5.7 errata §6). */
  async testSize(): Promise<{ databaseSize: number; do_bytes: number; legacy: boolean } | null> {
    if (!testMode(this.env)) return null;
    return { databaseSize: this.sql.databaseSize, do_bytes: this.doBytes(), legacy: this.legacy() };
  }
  /** Tests only: make the next init use the rowid schema, as a DEV document from before the errata has. */
  protected legacyInit = false;
  async testLegacySchema(): Promise<void> {
    if (testMode(this.env)) this.legacyInit = true;
  }
  /** Tests only: make the next init use v2's clients and ranges, as a document made before 2b-2 has (then migrated, §2.3). */
  protected v2Init = false;
  async testV2Schema(): Promise<void> {
    if (testMode(this.env)) this.v2Init = true;
  }
  /** Tests only: the next v3 migration page throws once, as an unexpected SQL failure would (CORR-36-REV-A-1). */
  private failMigratePage = false;
  async testFailNextMigratePage(): Promise<void> {
    if (testMode(this.env)) this.failMigratePage = true;
  }
  /** Tests only: arm the alarm now, with no request (the migration's own continuation, CORR-36-REV-A-1). */
  async testArmAlarm(): Promise<void> {
    if (testMode(this.env)) await this.setAlarmKeepingSockets(Date.now());
  }
  /** Tests only: run up to `pages` steps of a pending v3 migration; done once it is. */
  async testMigratePages(a: { pages: number }): Promise<{ done: boolean; phase: string | null; databaseSize: number; do_bytes: number }> {
    if (!testMode(this.env) || !this.exists()) return { done: false, phase: null, databaseSize: 0, do_bytes: 0 };
    return { ...this.migratePagesNow(a.pages), databaseSize: this.sql.databaseSize, do_bytes: this.doBytes() };
  }
  /** Up to `pages` steps of a pending v3 migration (for the tests' and the DEV probe's size fixture). */
  protected migratePagesNow(pages: number): { done: boolean; phase: string | null } {
    this.ctx.storage.transactionSync(() => this.migrate());
    for (let i = 0; i < pages && this.get("schema") !== SCHEMA_VERSION; i++) this.ctx.storage.transactionSync(() => this.migrateV3Page());
    const m = this.get("migrate");
    return { done: this.get("schema") === SCHEMA_VERSION, phase: m ? (JSON.parse(m) as { phase: string }).phase : null };
  }
  /** Tests only: `n` batches, clients and ranges rows in a v2 document's tables, as one made before 2b-2 holds; see seedV2Rows. */
  async testSeedV2(a: { n: number }): Promise<void> {
    if (testMode(this.env) && this.exists()) this.seedV2Rows(a.n);
  }
  /**
   * `n` batches of one patch each, each from its own client, written straight
   * into a v2 document's tables (which no request writes any more: the first
   * one migrates the document), with the longest ids the protocol allows (a
   * 64-character client, so a 76-character id) and a 64-character device; then
   * the totals counted from the rows, under the charges before v3.  For the
   * size fixture's migration step (2b r4 §6).
   */
  protected seedV2Rows(n: number) {
    if (this.get("schema") === SCHEMA_VERSION) throw new SyncError("invalid", "not a v2 document");
    const head = this.head();
    const device = "d".repeat(64);
    this.ctx.storage.transactionSync(() => {
      for (let i = 1; i <= n; i++) {
        const seq = head.seq + i;
        const client = (`v2c${i}_`).padEnd(64, "x");
        const id = `${seq.toString(36).padStart(11, "0")}_${client}`;
        this.sql.exec("INSERT INTO batches (seq, epoch, author, writer, device, recv, envs, body, blobs, chain, admission) VALUES (?, ?, 'person', ?, ?, 0, ?, ?, NULL, NULL, NULL)", seq, head.epoch, `session:${device}`, device, JSON.stringify([{ cseq: 1, id, parents: [], size: 1 }]), new Uint8Array(1));
        this.sql.exec("INSERT INTO ranges (client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, 1, 1, ?, ?, ?, ?)", client, id, id, seq, JSON.stringify([id]));
        this.sql.exec("INSERT INTO clients (client, writer, next_cseq, last_id) VALUES (?, ?, 2, ?)", client, `session:${device}`, id);
      }
      this.set("head_seq", head.seq + n);
      this.set("chain_head", "");
      this.setBytes(this.recount());
      this.set("charges", "2");
    });
  }
  /** Tests only: end this instance at once, as a crash would (in-memory state lost; storage kept). */
  async testAbort(): Promise<void> {
    if (testMode(this.env)) this.ctx.abort("test abort");
  }
  /** Tests only: run up to `pages` pages of a pending recount. */
  async testRecountPages(a: { pages: number }): Promise<boolean> {
    if (!testMode(this.env) || !this.exists()) return false;
    this.ensureUpgraded();
    for (let i = 0; i < a.pages; i++) if (this.ctx.storage.transactionSync(() => this.recountPage())) return true;
    return false;
  }
  /** Tests only: the head's seq set to `seq`, as a document at the end of its sequence would hold (the counter domain, 2b r4 §2.1). */
  async testSetHeadSeq(a: { seq: number }): Promise<void> {
    if (testMode(this.env) && this.exists()) this.setHeadSeqNow(a.seq);
  }
  /** The head's seq set to `seq` (the size fixture's high-seq cliff step, LIMIT-36-2; and the tests). */
  protected setHeadSeqNow(seq: number) {
    if (!Number.isSafeInteger(seq) || seq < this.head().seq) throw new SyncError("invalid", "a head seq only rises, within the safe integers");
    this.ctx.storage.transactionSync(() => this.set("head_seq", seq));
  }
  /** Tests only: the retired epochs and their stages, the releases waiting, and each epoch's rows in batches, ranges and clients. */
  async testRetired(): Promise<{ retired: [number, string][]; releases: number; rows: Record<string, Record<string, number>> } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    const rows: Record<string, Record<string, number>> = {};
    for (const t of ["batches", "ranges", "clients"])
      for (const r of this.sql.exec(`SELECT epoch, COUNT(*) AS n FROM ${t} GROUP BY epoch`).toArray() as Row[]) (rows[String(r.epoch)] ??= {})[t] = Number(r.n);
    return { retired: this.retiredEpochs(), releases: Number(this.one("SELECT COUNT(*) AS n FROM releases")!.n), rows };
  }
  /** Tests only: up to `steps` deletion steps, each its own transaction (retireStepsNow). */
  async testRetireSteps(a: { steps: number }): Promise<RetireOut | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return this.retireStepsNow(a.steps);
  }
  /**
   * Tests only: while held (this instance only), the alarm does nothing after its migration and recount: no deletion
   * step, no release drain, no report.  So a test, or the size fixture, drives the steps and the drain itself.
   */
  protected alarmHeld = false;
  async testHoldAlarm(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.alarmHeld = a.on;
  }
  /** Tests only: drop up to `n` releases with their charge, as the account's acknowledgement does (dropReleasesNow). */
  async testDropReleases(a: { n: number }): Promise<number> {
    if (!testMode(this.env) || !this.exists()) return 0;
    return this.dropReleasesNow(a.n);
  }
  /** Tests only: a snapshot's release queued with no debt row, as one pruned before the store kept debt (CK-2) */
  async testQueueRelease(a: { epoch: number; ref: string; sha256: string }): Promise<void> {
    if (testMode(this.env) && this.exists()) this.ctx.storage.transactionSync(() => this.sql.exec("INSERT OR IGNORE INTO releases (epoch, ref, sha256) VALUES (?, ?, ?)", a.epoch, a.ref, a.sha256));
  }
  /** Tests only: the rows of each table a deleted document must not write to (fence, session fence, access). */
  async testCounts(): Promise<Record<string, number> | null> {
    if (!testMode(this.env) || !this.hasStorage()) return null;
    const out: Record<string, number> = {};
    for (const t of ["batches", "ranges", "clients", "fenced", "session_fences", "acl", "releases"]) out[t] = this.hasTable(t) ? Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n) : 0;
    return out;
  }
  /** Tests only: `rows` synthetic ranges rows of `ids` 76-character ids each, as large batches leave them (purge's byte bound, LIMIT-43-REV-D-1). */
  async testSeedRanges(a: { rows: number; ids: number }): Promise<void> {
    if (!testMode(this.env) || !this.exists()) return;
    const epoch = this.head().epoch;
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i < a.rows; i++) {
        const client = `seedr${i}_`.padEnd(64, "r");
        const ids = Array.from({ length: a.ids }, (_, j) => `${(j + 1).toString(36).padStart(11, "0")}_${client}`);
        this.sql.exec("INSERT INTO ranges (epoch, client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, ?, 1, ?, ?, ?, 0, ?)", epoch, client, a.ids, ids[0], ids[ids.length - 1], JSON.stringify(ids));
      }
    });
  }
  /** Tests only: up to `pages` of a deleted document's pages (purgePage), and whether rows remain; with `finish`, its storage then deleted as the alarm would. */
  async testPurgePages(a: { pages: number; finish?: boolean }): Promise<{ more: boolean; storage: boolean } | null> {
    if (!testMode(this.env)) return null;
    let more = this.hasStorage();
    for (let i = 0; i < a.pages && more && this.hasTable("meta") && this.get("deleted"); i++) more = this.purgePage();
    if (a.finish && !more && this.hasStorage()) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
    }
    return { more, storage: this.hasStorage() };
  }
  /** Up to `steps` deletion steps (the tests' and the DEV probe's size fixture), then where the deletion stands. */
  protected retireStepsNow(steps: number): RetireOut {
    let more = this.retiredEpochs().length > 0;
    for (let i = 0; i < steps && more; i++) more = this.ctx.storage.transactionSync(() => this.retireStep());
    return { more, retired: this.retiredEpochs(), releases: Number(this.one("SELECT COUNT(*) AS n FROM releases")!.n) };
  }
  /**
   * Up to `n` releases dropped, each with its charge, in one transaction: what the alarm does once the account has
   * released them (alarmAccount), without the account (the size fixture's objects have none).  How many went.
   */
  protected dropReleasesNow(n: number): number {
    return this.ctx.storage.transactionSync(() => {
      let gone = 0;
      for (const r of this.sql.exec("SELECT epoch, ref, sha256 FROM releases LIMIT ?", n).toArray() as Row[]) gone += this.sql.exec("DELETE FROM releases WHERE epoch = ? AND ref = ? AND sha256 = ?", r.epoch, r.ref, r.sha256).rowsWritten;
      if (gone > 0) {
        this.addBytes(-gone * this.releaseCharge());
        this.set("report_pending", 1);
      }
      return gone;
    });
  }
  /** Tests only: the fence overflow's time (fence_all_before), first set to `at` if given; null when there is none. */
  async testFenceAll(a: { at?: number }): Promise<number | null> {
    if (!testMode(this.env)) return null;
    if (typeof a.at === "number") this.ctx.storage.transactionSync(() => this.set("fence_all_before", a.at!));
    const v = this.get("fence_all_before");
    return v === undefined ? null : Number(v);
  }
  /** Tests only: the next `n` pinned lookups answer an error, as a document failing mid-settlement (the review's N14) */
  private failPinnedNext = 0;
  async testFailPinned(a: { n: number }): Promise<void> {
    if (testMode(this.env)) this.failPinnedNext = a.n;
  }
  /** Tests only: small caps, to reach them. */
  async testSetCaps(a: { do_bytes: number; total: number } | null): Promise<void> {
    if (testMode(this.env)) this.capsOverride = a;
  }
  private chainHead(): string | null {
    return this.get("chain_head") || null;
  }

  /** Made by its owner's account object, once; again is a no-op. */
  async init(a: { owner_account: string; owner_hash: string; doc: string; kind: string; expires: number; fence_rows?: number; release?: unknown }): Promise<Result<Totals & { made: boolean; counted: boolean }>> {
    await this.gate(`init:${a.doc}`);
    // (a call the account object has stopped waiting for can't make the document, CORR-5E2-1; every init carries its
    // expiry, so a delayed one can't make a deleted document again, 2b r4 §2.5)
    if (!Number.isSafeInteger(a.expires) || this.expiryNow() > a.expires) return { error: { code: "busy", message: "this call expired; send again" } };
    // (the object's name holds the owner: anything else is a caller's mistake, never a claim)
    return this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync(() => {
      this.floorCheck(a);
      // (again as of this transaction, after the floors' await: a call that lapsed while the fill waited makes nothing, O3-DATA-1)
      if (this.expiryNow() > a.expires) throw new SyncError("busy", "this call expired; send again");
      if (this.ctx.id.name !== undefined && this.ctx.id.name !== `doc:${a.owner_hash}:${a.doc}`) throw new SyncError("forbidden", "not this document");
      // (the schema is made for a new document only: an existing one keeps its tables, and is migrated, §2.3)
      if (!this.exists()) {
        const base = this.legacyInit ? LEGACY_SCHEMA : SCHEMA;
        const v2 = this.v2Init ? V2_TABLES.map((q) => (this.legacyInit ? q.replace(/ WITHOUT ROWID$/, "") : q)) : null;
        // (a test's v2 document: the same schema, with clients and ranges as before 2b-2)
        for (const q of base) if (!(v2 && /^CREATE (TABLE|INDEX) IF NOT EXISTS (clients|ranges|ranges_id) /.test(q))) this.sql.exec(q);
        for (const q of v2 ?? []) this.sql.exec(q);
      }
      const had = this.get("doc");
      if (had !== undefined) {
        if (had !== a.doc || this.get("owner_account") !== a.owner_account) throw new SyncError("forbidden", "not this document");
        if (this.get("deleted")) throw new SyncError("unknown_doc", "this document was deleted");
        // (already made: its totals as they stand, or not counted yet if it predates them)
        return { ...this.totals(), made: false, counted: this.counted() };
      }
      this.set("doc", a.doc);
      this.set("owner_account", a.owner_account);
      this.set("owner_hash", a.owner_hash);
      this.set("kind", a.kind);
      this.set("created", Date.now());
      // (this incarnation's identity: never repeated, whatever the clock says, CORR-43-R2-REV-A-2)
      this.set("incarnation", crypto.randomUUID());
      this.set("epoch", 1);
      this.set("head_seq", 0);
      // (its fixed charge, meta and the fence reserve, r9 §5.7 and LIMIT-PR13-1: the account held it before this call)
      const rows = fenceRows(a.fence_rows);
      this.set("fence_rows", rows);
      this.setBytes(fixedCharge(rows, this.legacy()));
      // (a test's legacy document is left as slice 2a-i made one: counted under no charges' version, so counted again)
      if (!this.legacy()) this.set("charges", CHARGES);
      this.set("recv_floor", 0);
      this.set("last_recv", 0);
      this.set("chain_head", hex(chainSeed(a.owner_hash, a.doc, 1)));
      // (its history tail, counted from its first batch: BH-0 r9 §3)
      this.set("tail", formatTail({ patches: 0, bytes: 0 }));
      if (!this.v2Init) this.set("schema", SCHEMA_VERSION);
      this.sql.exec("INSERT INTO acl (account, role) VALUES (?, 'owner')", a.owner_account);
      return { ...this.totals(), made: true, counted: true };
    })));
  }

  /** Decide one batch (§4.1-4.5), in one transaction. */
  async batch(a: BatchIn): Promise<Result<BatchOut>> {
    const id = a.batch.patches[0]?.id ?? "";
    // (tests only: the server's own record of each batch it was asked to commit, and by which socket kind)
    if (testMode(this.env)) this.deliveries.push({ doc: a.batch.doc, client: clientOf(id), cseq: a.batch.patches[0]?.cseq ?? 0, via: a.via ?? "account" });
    await this.gate(`before:${id}`);
    const r = await this.batchNow(a);
    await this.gate(`after:${id}`);
    if (this.lose) {
      this.lose = false;
      throw new Error("the answer was lost (test seam)");
    }
    return r;
  }
  /**
   * r9 §5.1: the subset to store is worked out first (a synchronous read), and
   * h_b hashed over exactly it, outside any transaction.  The transaction then
   * works it out again: if the epoch or the subset changed meanwhile (another
   * batch of the same client committed, or a clear), it starts over, at most
   * PREHASH_TRIES times, then answers `busy`.  So the stored bytes and h_b agree.
   */
  private async batchNow(a: BatchIn): Promise<Result<BatchOut>> {
    const up = await attemptAsync(() => this.ensureTotals());
    if ("error" in up) return up;
    // (a test seam: a batch held by its client before its commit, as the old-front runner's holdForward asks)
    await this.gate(`batch-client:${clientOf(a.batch.patches[0]?.id ?? "")}`);
    for (let i = 0; i < PREHASH_TRIES; i++) {
      const pre = attempt(() => this.ctx.storage.transactionSync(() => this.admitBatch(a, Date.now())));
      if ("error" in pre) return pre;
      if (pre.ok.sel.fresh.length === 0) return { ok: this.unchanged(pre.ok.head, pre.ok.sel) };
      const hb = await batchPrehash(pre.ok.sel.envsJson, pre.ok.sel.body);
      // (a test seam: hold a batch between its prehash and its transaction, as a slow hash would)
      await this.gate(`prehash:${a.batch.patches[0]?.id ?? ""}`);
      const r = await this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync((): { out: BatchOut } | { retry: true } => {
        this.floorCheck(a);
        const now = Date.now();
        const { head, sel } = this.admitBatch(a, now);
        if (sel.fresh.length === 0) return { out: this.unchanged(head, sel) };
        if (head.epoch !== pre.ok.head.epoch || sel.envsJson !== pre.ok.sel.envsJson) return { retry: true };
        const out = this.store(a, head, sel, hb, now);
        // (a document its first claim made has no kind yet: the first batch that names one gives it, 2b-3)
        if (a.batch.kind && !this.get("kind")) this.set("kind", a.batch.kind);
        // (the test seam: this document's answers are lost after the commit, §4.3)
        if (testMode(this.env) && this.env.SYNC_TEST_LOSE === a.batch.doc) this.lose = true;
        return { out };
      })));
      if ("error" in r) return r;
      if ("out" in r.ok) {
        const o = r.ok.out;
        if (a.conn && o.seq !== undefined) this.serve(a.conn, a.device, o.head.epoch, o.seq - 1, o.seq, null, Date.now());
        return { ok: o };
      }
    }
    return { error: { code: "busy", message: "this client's batches raced; send again", detail: { retry_after: 1000 } } };
  }
  /** The checks before any write, then the subset to store; inside a transaction. */
  private admitBatch(a: BatchIn, now: number): { head: Head; sel: Selected } {
    this.role(a.account, true);
    const b = a.batch;
    const head = this.head();
    if (b.epoch !== head.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head });
    // (a forward the account object has given up on can't commit: §4.3)
    if (this.expiryNow(now) > a.pin_expires) throw new SyncError("busy", "this forward expired; send again");
    if (a.admit) {
      // (past the fence rows' cap, every grant's write is refused until the overflowing fences have expired: LIMIT-PR13-1, fail closed)
      if (now > a.admit.expires || now < Number(this.get("grant_fence_all_until") ?? 0) || this.one("SELECT 1 AS x FROM fenced WHERE admission = ?", a.admit.id)) throw new SyncError("forbidden", "this write's grant changed; it was not committed");
    }
    this.sessionHeld(a.session, this.sessionNow(now));
    const sel = this.select(a, head);
    // ---- compare-and-swap on the head (§4.4), only for a batch with something new
    if (sel.fresh.length > 0 && b.expect_head && (b.expect_head.epoch !== head.epoch || b.expect_head.seq !== head.seq)) throw new SyncError("conflict", "the document moved on", { head });
    return { head, sel };
  }
  private unchanged(head: Head, sel: Selected): BatchOut {
    return { head, bytes: 0, total: this.total(), total_rev: this.totalRev(), new: 0, resent: sel.resent, blobs: [], chain: this.chainHead() };
  }
  private lose = false;
  /** Tests only: the rows whose envelopes and bodies the last pull read from storage, their body bytes, and any text its
   * sizing read materialized (S07 P2) */
  private pullRead = { rows: 0, bodyBytes: 0, sizingText: 0 };
  async testPullRead(): Promise<{ rows: number; bodyBytes: number; sizingText: number } | null> {
    return testMode(this.env) ? this.pullRead : null;
  }

  /**
   * Tests only: make this document's recount in progress look as charges "3"'s code left it (CORR-38-REV-A-1): its
   * progress without a charges version, and its acc with the floors of then (13 and 20 pages exactly).
   */
  /** Tests only: the recount in progress, as kept in meta (its charges version, phase, cursor and acc), or null. */
  async testRecountState(): Promise<{ charges?: string; phase: string; after: number | string; acc: number } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    const raw = this.get("recount");
    return raw ? JSON.parse(raw) : null;
  }
  async testRecountV3(): Promise<boolean> {
    if (!testMode(this.env) || !this.exists()) return false;
    const raw = this.get("recount");
    if (!raw) return false;
    this.ctx.storage.transactionSync(() => {
      const { charges: _, ...st } = JSON.parse(raw) as { charges?: string; acc: number };
      const old = this.legacy() ? FLOOR_LEGACY - FLOOR_LEGACY_V3 : FLOOR - FLOOR_V3;
      this.set("recount", JSON.stringify({ ...st, acc: st.acc - old }));
      this.set("charges", "3");
    });
    return true;
  }
  /**
   * Tests only: make this document look as one made, and counted, under charges "3": its floor 13 pages exactly
   * (FLOOR_V3, not FLOOR; FLOOR_LEGACY_V3 for the rowid schema), so its totals are that much lower than its
   * recount now.  With `report`, that total is a new total_rev (the test tells the account it, as charges 3's code would
   * have), and nothing is left pending.
   */
  async testChargesV3(a: { report?: boolean } = {}): Promise<void> {
    if (!testMode(this.env) || !this.exists()) return;
    this.ctx.storage.transactionSync(() => {
      const old = this.doBytes() - (this.legacy() ? FLOOR_LEGACY - FLOOR_LEGACY_V3 : FLOOR - FLOOR_V3);
      if (a.report) this.setBytes(old);
      else {
        this.set("do_bytes", old);
        this.set("total", old);
      }
      this.set("charges", "3");
    });
  }
  /**
   * Tests only: make this document look as one made before slice 2 does (no chain in this epoch); with
   * `dropColumn`, its real old schema too (no `chain` column).
   */
  async testForgetChain(a: { dropColumn?: boolean; totals?: boolean } = {}): Promise<void> {
    if (!testMode(this.env) || !this.exists()) return;
    this.ctx.storage.transactionSync(() => {
      if (a.dropColumn) this.sql.exec("ALTER TABLE batches DROP COLUMN chain");
      else this.sql.exec("UPDATE batches SET chain = NULL");
      for (const k of ["chain_head", "last_recv", "recv_floor", ...(a.totals ? ["do_bytes", "total"] : [])]) this.sql.exec("DELETE FROM meta WHERE k = ?", k);
    });
    this.upgraded = false;
  }

  // ---- the clock a call's or a forward's expiry is decided by: the real one, unless a test froze it
  // (testFreezeExpiry), so a test whose subject isn't expiry doesn't depend on how fast its box answers
  private frozenExpiry: number | null = null;
  private expiryNow(now = Date.now()): number {
    return this.frozenExpiry ?? now;
  }
  /** Tests only (SYNC_TEST_PIN_MS bound): freeze expiry at the given instant or the time of this call.
   * Fences, alarms and sessions keep their own clocks. Pass on: false to resume. */
  async testFreezeExpiry(a: { on: boolean; at?: number }): Promise<void> {
    if (!testMode(this.env)) return;
    this.frozenExpiry = a.on ? (a.at ?? Date.now()) : null;
  }
  /** Tests only (SYNC_TEST_PIN_MS bound): the clock a checkpoint's commit judges its session's end by runs `ms` ahead
   * of the real one (as the account's testCkSessionSkew); 0 restores the real clock. */
  private ckSessionSkew = 0;
  async testCkSessionSkew(a: { ms: number }): Promise<void> {
    if (!testMode(this.env)) return;
    // (refused, never taken as 0: a test would then run on the real clock without knowing it)
    if (!Number.isSafeInteger(a.ms)) throw new Error(`testCkSessionSkew: ms is ${a.ms}, not an integer`);
    this.ckSessionSkew = a.ms;
  }

  // ---- test seams (SYNC_TEST_PIN_MS bound, in web/cloud/sync/test-sync.mjs only): gates that hold one
  // batch before it is decided, or after it is decided and before it answers, for interleavings
  private gates = new Map<string, { wait: Promise<void>; open: () => void }>();
  async hold(a: { name: string }): Promise<void> {
    if (!testMode(this.env)) return;
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    this.gates.set(a.name, { wait, open });
  }
  /** (`waiting`: open the request waiting at the gate now, leaving a gate held again for the next one, as #6511's test does) */
  async open(a: { name: string; waiting?: boolean }): Promise<void> {
    if (a.waiting) return this.opened.get(a.name)?.open();
    const g = this.gates.get(a.name) ?? this.opened.get(a.name);
    this.gates.delete(a.name);
    g?.open();
  }
  private opened = new Map<string, { wait: Promise<void>; open: () => void }>();

  // ---- tests only (force-reload cloud PR A2, design r2 §3, §5): off outside test mode
  private deliveries: { doc: string; client: string; cseq: number; via: string }[] = [];
  /** The batches this object was asked to commit, each with the socket kind it came by (B1's server witness) */
  async testDeliveries(): Promise<{ doc: string; client: string; cseq: number; via: string }[]> {
    return testMode(this.env) ? this.deliveries.slice() : [];
  }
  /** The gates a request is waiting at now (held: the runner's entered-hold witness) */
  async testWaiting(): Promise<string[]> {
    return testMode(this.env) ? [...this.opened.keys()].sort() : [];
  }

  /**
   * The document's durable content and sequence, as one sha256 (the O3-DATA-1 controls' witness; A2-DATA-1): every row of its batches, ranges, clients
   * and snapshots tables (whatever their schema's names), all columns, in the order of all their columns, then the
   * frozen meta keys.  Each value framed (a type byte, a 4-byte length, its bytes), each table and row delimited.
   * Read only (never ensureTotals); bounded: past 20,000 rows, or past 64 MiB at ANY framed value (the last row's and the
   * meta's included, so nothing over the cap is ever allocated or hashed), `overflow` (the caller STOPs).  `max_bytes` /
   * `max_rows`: a smaller cap, for the test of the cap itself (O3-DATA-2).
   */
  async testDigest(a: { max_bytes?: number; max_rows?: number } = {}): Promise<{ digest: string; rows: number; bytes: number } | { overflow: true; rows: number; bytes: number } | null> {
    if (!testMode(this.env)) return null;
    const cap = (v: unknown, max: number) => (Number.isSafeInteger(v) && (v as number) >= 0 ? Math.min(max, v as number) : max);
    const MAX_ROWS = cap(a?.max_rows, 20_000), MAX_BYTES = cap(a?.max_bytes, 64 << 20);
    const parts: Uint8Array[] = [];
    let rows = 0, bytes = 0;
    const te = new TextEncoder();
    const over = new Error("overflow");
    const frame = (v: unknown) => {
      const [tag, body] = v === null || v === undefined ? [0, new Uint8Array(0)] : v instanceof ArrayBuffer ? [3, new Uint8Array(v)] : typeof v === "number" ? [1, te.encode(String(v))] : [2, te.encode(String(v))];
      if (bytes + 5 + body.length > MAX_BYTES) throw over;
      const h = new Uint8Array(5);
      h[0] = tag;
      new DataView(h.buffer).setUint32(1, body.length);
      parts.push(h, body);
      bytes += 5 + body.length;
    };
    if (!this.exists()) return { digest: "none", rows: 0, bytes: 0 };
    try {
      this.digestFrames(frame, () => { if (++rows > MAX_ROWS) throw over; });
    } catch (e) {
      if (e === over) return { overflow: true, rows, bytes };
      throw e;
    }
    const all = new Uint8Array(bytes);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
    return { digest: [...h].map((x) => x.toString(16).padStart(2, "0")).join(""), rows, bytes };
  }
  /** testDigest's frames, in order: each table's rows (`row` before each one, which counts it), then the meta */
  private digestFrames(frame: (v: unknown) => void, row: () => void) {
    const tables = (this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND (name IN ('batches', 'snapshots') OR name LIKE 'ranges%' OR name LIKE 'clients%') ORDER BY name").toArray() as Row[]).map((r) => String(r.name));
    for (const t of tables) {
      frame("table:" + t);
      const cols = (this.sql.exec(`PRAGMA table_info("${t}")`).toArray() as Row[]).map((c) => String(c.name));
      const q = `SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${t}" ORDER BY ${cols.map((_, i) => i + 1).join(", ")}`;
      for (const r of this.sql.exec(q) as Iterable<Row>) {
        row();
        frame("row");
        for (const c of cols) frame(r[c] ?? null);
      }
    }
    // (the meta that defines the document's identity, head and epoch: frozen, nothing volatile)
    for (const k of ["chain_head", "deleted", "doc", "epoch", "head_seq", "kind", "last_recv"]) { frame("meta:" + k); frame(this.get(k) ?? null); }
  }
  /** K-D1, the content-corruption control: batch `seq`'s body changed in place (its first byte flipped), its length,
   * head and totals kept */
  async testCorruptBody(a: { seq: number }): Promise<boolean> {
    if (!testMode(this.env) || !this.exists()) return false;
    const r = this.one("SELECT body FROM batches WHERE seq = ?", a.seq);
    if (!r || !(r.body instanceof ArrayBuffer) || r.body.byteLength === 0) return false;
    const b = new Uint8Array(r.body.slice(0));
    b[0] ^= 0xff;
    this.sql.exec("UPDATE batches SET body = ? WHERE seq = ?", b.buffer, a.seq);
    return true;
  }
  private async gate(name: string): Promise<void> {
    const g = this.gates.get(name);
    if (!g) return;
    // (each gate holds one batch: the first to reach it)
    this.gates.delete(name);
    this.opened.set(name, g);
    await g.wait;
    this.opened.delete(name);
  }

  /** Which of a batch's patches are new, checked exactly (§4.2); reads only. */
  private select(a: BatchIn, head: Head): Selected {
    const b = a.batch;
    // ---- per client: consecutive cseq, increasing ids, resends matched exactly (§4.2)
    const byClient = new Map<string, { next: number; fgen: number; lastId: string; last?: Env; fresh: number }>();
    const accepted = new Set<string>(); // ids of this batch already known: earlier in it, resent or new
    const resent: Record<string, number> = {};
    const fresh: { env: Env; start: number }[] = [];
    let offset = 0;
    for (const env of b.patches) {
      const start = offset;
      offset += env.size;
      const client = clientOf(env.id);
      let c = byClient.get(client);
      if (!c) {
        // (a client is claimed before any batch of it (r9 §5.8): the claim, or a clear's root, made its row, so a batch
        // never binds a client to its writer by itself)
        const row = this.one("SELECT writer, next_cseq, last_id, fgen FROM clients WHERE epoch = ? AND client = ?", head.epoch, client);
        if (!row) throw new SyncError("unknown_client", "claim the client first", { client });
        if (String(row.writer) !== a.writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
        c = { next: Number(row.next_cseq), fgen: Number(row.fgen), lastId: String(row.last_id), fresh: 0 };
        byClient.set(client, c);
      }
      if (c.last) {
        if (env.cseq !== c.last.cseq + 1 || !(env.id > c.last.id)) throw new SyncError("order", "a client's patches go in order: consecutive cseq, increasing ids", { client, next_cseq: c.next });
      }
      c.last = env;
      if (env.cseq < c.next) {
        // a resend: it must be exactly the patch stored at that cseq
        const r = this.one("SELECT first_cseq, seq, ids FROM ranges WHERE epoch = ? AND client = ? AND first_cseq <= ? AND last_cseq >= ? ORDER BY first_cseq DESC LIMIT 1", head.epoch, client, env.cseq, env.cseq);
        const ids = r ? (JSON.parse(String(r.ids)) as string[]) : [];
        if (!r || ids[env.cseq - Number(r.first_cseq)] !== env.id) throw new SyncError("conflict", "this cseq was accepted for another patch", { client, cseq: env.cseq });
        resent[env.id] = Number(r.seq);
        accepted.add(env.id);
        continue;
      }
      // new: exactly the next one (a gap is refused, never skipped)
      const expected = c.next + c.fresh;
      if (env.cseq !== expected) throw new SyncError("order", "a gap in this client's patches", { client, next_cseq: expected });
      // (and a later patch has a larger id than every one accepted before it)
      if (c.fresh === 0 && !(env.id > c.lastId)) throw new SyncError("order", "a client's ids only increase", { client, next_cseq: expected });
      for (const p of env.parents) if (!accepted.has(p) && !this.known(p, head.epoch)) throw new SyncError("order", "a parent isn't accepted yet", { parent: p });
      // (a new patch only under its client's current fgen: an older one was fenced, and its batch is refused whole, so
      // none of what was sent before the fence commits after it; a newer one the server never gave. An accepted
      // patch's resend, above, is answered whatever its fgen, r9 §5.8 and 2b r4 §2.6)
      const g = (a.fgen ?? {})[client];
      if (!Number.isSafeInteger(g)) throw new SyncError("invalid", "batch fgen: one generation for each client in the batch", { client });
      if (g < c.fgen) throw new SyncError("fenced", "this client was fenced: send under its new fgen", { client, fgen: c.fgen, next_cseq: c.next });
      if (g > c.fgen) throw new SyncError("invalid", "an fgen the server never gave", { client, fgen: c.fgen });
      accepted.add(env.id);
      c.fresh++;
      fresh.push({ env, start });
    }
    // ---- the new patches only, their payloads sliced out by size, never parsed (§4.2)
    const body = new Uint8Array(fresh.reduce((n, f) => n + f.env.size, 0));
    let at = 0;
    for (const f of fresh) {
      body.set(b.body.subarray(f.start, f.start + f.env.size), at);
      at += f.env.size;
    }
    const envs = fresh.map((f) => f.env);
    return { fresh, resent, envs, envsJson: JSON.stringify(envs), body };
  }

  /**
   * Store a selected batch (inside the transaction that selected it): its
   * `recv` = max(now, last_recv, recv_floor), and its chain from the head's,
   * with the h_b hashed over exactly `sel` (r9 §5.1).
   */
  private store(a: Writer & { admit?: { id: string } }, head: Head, sel: Selected, hb: Uint8Array, now: number, root = false): BatchOut {
    const { envs, body, resent } = sel;
    // (the seq is the head's + 1, from meta's head_seq, which only rises, a clear's root included: never reused; its
    // domain is a safe integer, refused before any write past it, 2b r4 §2.1)
    if (head.seq >= Number.MAX_SAFE_INTEGER) throw new SyncError("limit", "this document's sequence is exhausted", { limit: "seq", max: Number.MAX_SAFE_INTEGER });
    const seq = head.seq + 1;
    // ---- its whole charge (r9 §5.7): the row and a `ranges` row per client (each client's row was charged by its
    // claim, as its first batch leaves it: charge.ts's clientsCharge); checked against both caps before anything is written
    const groups = new Map<string, Env[]>();
    for (const e of envs) groups.set(clientOf(e.id), [...(groups.get(clientOf(e.id)) ?? []), e]);
    let charge = batchRowCharge(sel.envsJson, body.length, fieldsBytes({ ...a, admission: a.admit?.id }));
    for (const [, es] of groups) charge += rangeCharge(es.map((e) => e.id));
    // (a clear's root is the one write admitted over the caps: clearNow)
    if (!root) this.fits(charge);
    const recv = Math.max(now, Number(this.get("last_recv") ?? 0), Number(this.get("recv_floor") ?? 0));
    const prev = this.get("chain_head") ?? "";
    const chain = prev === "" ? null : chainNext(fromHex(prev), { seq, recv, epoch: head.epoch, author: a.author, writer: a.writer, hb });
    // ---- the history tail (BH-0 r9 §3-§4): this batch's item as `pull` will serve it, onto the tail since the newest
    // checkpoint (a clear's root starts the new epoch's); with the cap effective, a batch that would take the tail past
    // either cap is refused whole, before anything is written, and an uncounted document admits no new patch
    const tail: Tail = root ? { patches: 0, bytes: 0 } : this.tail();
    const n = sel.fresh.length;
    const ib = itemBytes({ seq, author: a.author, writer: a.writer, device: a.device, recv, chain: chain ? hex(chain) : null }, sel.envsJson, body.length);
    const capped = this.capOn();
    if (capped) {
      if (!tail) throw new SyncError("busy", "this document's history needs a checkpoint before more is added", { checkpoint: "required", room_patches: 0, room_bytes: 0 });
      const over = overCap(tail, n, ib);
      if (over) throw new SyncError("busy", over.checkpoint === "split" ? "this batch doesn't fit the history before a checkpoint: send less" : "this document's history needs a checkpoint before more is added", over);
    }
    const after = tail ? { patches: tail.patches + n, bytes: tail.bytes + ib } : null;
    const blobs = [...new Set(envs.flatMap((e) => e.blobs ?? []))];
    this.sql.exec(
      "INSERT INTO batches (seq, epoch, author, writer, device, recv, envs, body, blobs, chain, admission) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      seq, head.epoch, a.author, a.writer, a.device, recv, sel.envsJson, body, blobs.length ? JSON.stringify(blobs) : null, chain, a.admit?.id ?? null,
    );
    for (const [client, es] of groups) {
      this.sql.exec(
        "INSERT INTO ranges (epoch, client, first_cseq, last_cseq, first_id, last_id, seq, ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        head.epoch, client, es[0].cseq, es[es.length - 1].cseq, es[0].id, es[es.length - 1].id, seq, JSON.stringify(es.map((e) => e.id)),
      );
      // (the row exists: its claim's, or the clear's bootstrap; its fgen and claimed_at stay)
      this.sql.exec("UPDATE clients SET next_cseq = ?, last_id = ? WHERE epoch = ? AND client = ?", es[es.length - 1].cseq + 1, es[es.length - 1].id, head.epoch, client);
    }
    this.set("head_seq", seq);
    this.set("last_recv", recv);
    if (chain) this.set("chain_head", hex(chain));
    if (after) this.set("tail", formatTail(after));
    const total = this.addBytes(charge);
    const checkpoint = capped && after && isDue(after) ? { due: true as const, tail_patches: after.patches, tail_bytes: after.bytes } : undefined;
    return { head: { epoch: head.epoch, seq }, bytes: body.length, total, total_rev: this.totalRev(), seq, new: sel.fresh.length, resent, blobs, chain: chain ? hex(chain) : null, ...(checkpoint ? { checkpoint } : {}) };
  }


  // ---- checkpoints (BH-0 r9 §5-§8, the implementation map de912fd1): the one candidate slot, the overlay marker, the
  // store over the whole document, reservation, commit, settlement and release, and the connections' served coverage

  private slot(): CkSlot | null {
    const v = this.get("ck_slot");
    return v ? (JSON.parse(v) as CkSlot) : null;
  }
  private setSlot(s: CkSlot | null) {
    if (s) this.set("ck_slot", JSON.stringify(s));
    else this.sql.exec("DELETE FROM meta WHERE k = 'ck_slot'");
  }
  private marker(): CkMarker | null {
    const v = this.get("ck_marker");
    return v ? (JSON.parse(v) as CkMarker) : null;
  }
  private setMarker(m: CkMarker | null) {
    if (m) this.set("ck_marker", JSON.stringify(m));
    else this.sql.exec("DELETE FROM meta WHERE k = 'ck_marker'");
  }
  /** A reserved candidate past its expiry becomes releasing, still counted (r9 §6.4: expiry is never release evidence) */
  private ageSlot(now: number): CkSlot | null {
    const s = this.slot();
    if (s && s.state === "reserved" && now > s.expires) {
      const r: CkSlot = { ...s, state: "releasing" };
      this.setSlot(r);
      return r;
    }
    return s;
  }
  /** The checkpoints' debt table (r9 §6.4's D): made when first used, its first pages charged then */
  private ensureCkDebt() {
    if (this.hasTable("ck_debt")) return;
    const c = snapshotsTableCharge(this.legacy());
    this.fits(c);
    this.sql.exec(this.legacy() ? CK_DEBT_DDL.replace(/ WITHOUT ROWID$/, "") : CK_DEBT_DDL);
    this.addBytes(c);
  }
  /** D's charge, for the recount: its first pages once made, a releases row's charge a row */
  private ckDebtCharge(): number {
    if (!this.hasTable("ck_debt")) return 0;
    return snapshotsTableCharge(this.legacy()) + Number(this.one("SELECT COUNT(*) AS n FROM ck_debt")!.n) * this.releaseCharge();
  }
  /** A snapshot row moved to releases: its bytes become debt until the account acknowledges (in the caller's transaction) */
  private toDebt(epoch: number, at_seq: number, sha256: string, bytes: number) {
    this.ensureCkDebt();
    const had = this.one("SELECT 1 AS x FROM ck_debt WHERE epoch = ? AND at_seq = ?", epoch, at_seq);
    this.sql.exec("INSERT OR IGNORE INTO ck_debt (epoch, at_seq, sha256, bytes) VALUES (?, ?, ?, ?)", epoch, at_seq, sha256, bytes);
    if (!had) this.addBytes(this.releaseCharge());
  }
  /** The store over the whole document (r9 §6.4) */
  /** Whether a snapshot's release is queued with no debt row (CK-2): pruned before the store kept its bytes, so the
   * store can't count it, and nothing more is admitted until the drain has acknowledged it (fail closed) */
  private untracked(): boolean {
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'releases'")) return false;
    const debt = this.hasTable("ck_debt");
    return this.one(debt
      ? "SELECT 1 AS x FROM releases r WHERE r.ref LIKE 'snapshot:%' AND NOT EXISTS (SELECT 1 FROM ck_debt d WHERE d.epoch = r.epoch AND r.ref = 'snapshot:' || d.at_seq AND d.sha256 = r.sha256) LIMIT 1"
      : "SELECT 1 AS x FROM releases WHERE ref LIKE 'snapshot:%' LIMIT 1") !== undefined;
  }
  private ckStore(now = Date.now()): Store {
    const r = this.hasTable("snapshots") ? this.one("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM snapshots")! : { n: 0, b: 0 };
    const d = this.hasTable("ck_debt") ? this.one("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM ck_debt")! : { n: 0, b: 0 };
    const s = this.ageSlot(now);
    return { rRows: Number(r.n), rBytes: Number(r.b), dRows: Number(d.n), dBytes: Number(d.b), cRows: s ? 1 : 0, cBytes: s ? s.id.bytes : 0 };
  }
  /** The epoch's kept checkpoints, newest first: the bounded identities a conflict carries (r9 §6.2) */
  private keptIds(epoch: number): { at_seq: number; sha256: string; bytes: number }[] {
    if (!this.hasTable("snapshots")) return [];
    return (this.sql.exec("SELECT at_seq, sha256, bytes FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC LIMIT 16", epoch).toArray() as Row[]).map((r) => ({ at_seq: Number(r.at_seq), sha256: String(r.sha256), bytes: Number(r.bytes) }));
  }

  /** Step 1 (r9 §6.4): a candidate's reservation, before the account pins anything */
  async reserveCheckpoint(a: { account: string; hold: string; reserve_deadline: number; expires: number; id: CkIdentity; kept: number }): Promise<Result<{ cgen: number }>> {
    await this.gate(`reserve:${a.hold}`);
    return attempt(() => this.ctx.storage.transactionSync(() => {
      if (this.role(a.account, true) !== "owner") throw new SyncError("forbidden", "only the owner registers a checkpoint");
      const now = Date.now();
      if (!isHold(a.hold) || !Number.isSafeInteger(a.reserve_deadline) || !Number.isSafeInteger(a.expires)) throw new SyncError("invalid", "reserve: hold and times");
      let id: { ok: CkIdentity };
      try {
        id = { ok: checkId(a.id) };
      } catch {
        throw new SyncError("invalid", "reserve: the candidate's identity");
      }
      // (a request delivered at or after its fixed deadline is refused, a duplicate included: r9 §6.4 step 1)
      if (now >= a.reserve_deadline) throw new SyncError("invalid", "this reservation's time has passed", { why: "late" });
      const head = this.head();
      if (id.ok.epoch !== head.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head });
      const s = this.ageSlot(now);
      if (s && s.hold === a.hold && s.state === "reserved" && sameId(s.id, id.ok)) return { cgen: s.cgen };
      const why = reserveRefusal(this.ckStore(now), snapshotsKept(a.kept), id.ok.bytes, !!s || !!this.marker(), this.untracked());
      if (why) throw new SyncError("busy", why === "checkpoint_staging" ? "another checkpoint is being registered" : "earlier checkpoints are still being released", { why, retry_after: 1000 });
      const cgen = Number(this.get("ck_cgen") ?? 0) + 1;
      this.set("ck_cgen", cgen);
      this.setSlot({ state: "reserved", cgen, hold: a.hold, id: id.ok, reserve_deadline: a.reserve_deadline, expires: a.expires });
      return { cgen };
    }));
  }
  /** Step 3.2 (r9 §6.4): what became of `hold`'s candidate, from the slot and the marker alone; a reserved one is
   * turned to releasing, so it can never commit afterwards */
  async settleCheckpoint(a: { hold: string }): Promise<Result<{ outcome: "committed" | "releasing" | "none"; cgen?: number }>> {
    return attempt(() => this.ctx.storage.transactionSync(() => {
      const m = this.marker();
      if (m && m.hold === a.hold) return { outcome: "committed" as const, cgen: m.cgen };
      const s = this.ageSlot(Date.now());
      if (s && s.hold === a.hold) {
        if (s.state === "reserved") this.setSlot({ ...s, state: "releasing" });
        return { outcome: "releasing" as const, cgen: s.cgen };
      }
      return { outcome: "none" as const };
    }));
  }
  /** Step 3.4 (r9 §6.4): the account's acknowledgment, after its own unpin/convert transaction committed: frees only
   * the slot or marker with exactly this (hold, cgen); anything else is a no-op success */
  async releaseCheckpoint(a: { hold: string; cgen?: number; outcome: "committed" | "releasing" | "none" }): Promise<Result<{ freed: boolean }>> {
    return attempt(() => this.ctx.storage.transactionSync(() => {
      const m = this.marker();
      if (a.outcome === "committed" && m && m.hold === a.hold && m.cgen === a.cgen) {
        this.setMarker(null);
        return { freed: true };
      }
      const s = this.slot();
      if (a.outcome === "releasing" && s && s.hold === a.hold && s.cgen === a.cgen && s.state === "releasing") {
        this.setSlot(null);
        return { freed: true };
      }
      return { freed: false };
    }));
  }

  /**
   * Step 2's commit (r9 §5, §6, §8.1): a checkpoint registration, from the owner's account object, with its candidate
   * reserved and its blob pinned.  In one transaction, everything checked first; any refusal turns the candidate to
   * releasing (still counted, D-M2: nothing else moves), and is answered after the transaction.
   */
  private commitCheckpoint(a: CkCommit): SnapshotOut | { refused: SyncError } {
    const now = Date.now();
    const head = this.head();
    if (this.role(a.account, true) !== "owner") throw new SyncError("forbidden", "only the owner registers a checkpoint");
    const id: CkIdentity = { epoch: a.epoch, at_seq: a.at_seq, sha256: a.sha256, bytes: a.bytes };
    const answer = (): SnapshotOut => ({ at_seq: a.at_seq, head, total: this.total(), total_rev: this.totalRev(), kept: this.keptIds(head.epoch).map((k) => k.at_seq) });
    // (an exact retry of a committed one: the same answer, nothing changed (r9 §6.2))
    const m = this.marker();
    if (m && m.hold === a.hold && m.cgen === a.cgen && sameId(m.id, id)) return answer();
    const s = this.ageSlot(now);
    if (!s || s.hold !== a.hold || s.cgen !== a.cgen) throw new SyncError("conflict", "this checkpoint's reservation isn't this one", { kept: this.keptIds(head.epoch) });
    if (s.state !== "reserved") throw new SyncError("busy", "this checkpoint's reservation has lapsed", { why: "checkpoint_staging", retry_after: 1000 });
    const refuse = (e: SyncError) => {
      this.setSlot({ ...s, state: "releasing" });
      return { refused: e };
    };
    // ---- the originating session, at the effect (CK-4): one revoked since is refused, its candidate released; and a
    // revocation the account counted since this document last heard ends every coverage and token first (r9 §5.3)
    this.noteRev(a.rev);
    if (typeof a.session !== "string" || this.fencedSession(a.session)) return refuse(new SyncError("forbidden", "this session was ended"));
    // (one expired since the account checked it, while the forward waited here, is refused too; and while the fence
    // table's overflow stands (fence_all_before: a revoked session past the rows' cap has no row of its own), so is any
    // forward the account sent at or before it, plus the skew margin, as an attach's ticket is (fail closed).  The
    // overflow is kept longer than a forward's pin window (PIN_MS), so a forward sent before it can't outlive it)
    if (!(typeof a.session_expires === "number" && now + this.ckSessionSkew < a.session_expires)) return refuse(new SyncError("forbidden", "this session has expired"));
    const fa = Number(this.get("fence_all_before") ?? 0);
    if (fa && !(typeof a.sent === "number" && a.sent > fa + this.skewMs())) return refuse(new SyncError("forbidden", "this session may have been ended; send again"));
    // (and a forward the account says it sent later than this document's clock, past the margin, is refused: a wrong
    // clock would carry a forward sent before the overflow past it)
    if (typeof a.sent === "number" && a.sent > now + this.skewMs()) return refuse(new SyncError("forbidden", "this forward's send time is ahead of this document's clock; send again"));
    if (!sameId(s.id, id)) return refuse(new SyncError("conflict", "this checkpoint isn't the one reserved", { kept: this.keptIds(head.epoch) }));
    if (this.expiryNow(now) > a.pin_expires) return refuse(new SyncError("busy", "this forward expired; send again"));
    if (a.epoch !== head.epoch) return refuse(new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head }));
    // ---- the exact cut (r9 §5.1): cut_patch is the last envelope of the stored batch at_seq
    const b = this.one("SELECT envs, recv, chain FROM batches WHERE seq = ? AND epoch = ?", a.at_seq, head.epoch);
    if (!b) return refuse(new SyncError("invalid", "a checkpoint is at a batch of this epoch", { why: "cut" }));
    const envs = JSON.parse(String(b.envs)) as Env[];
    if (envs.length === 0 || envs[envs.length - 1].id !== a.cut_patch) return refuse(new SyncError("invalid", "cut_patch is the last patch of batch at_seq", { why: "cut" }));
    // ---- the kept ones (as today's: the same at_seq with another digest; at or before the latest)
    const made = this.hasTable("snapshots");
    if (made) {
      const had = this.one("SELECT sha256, bytes FROM snapshots WHERE epoch = ? AND at_seq = ?", head.epoch, a.at_seq);
      if (had) return refuse(new SyncError("conflict", "a checkpoint at this at_seq was registered with another digest", { kept: this.keptIds(head.epoch) }));
    }
    const latest = made ? this.one("SELECT at_seq, recv FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC LIMIT 1", head.epoch) : undefined;
    if (latest && a.at_seq <= Number(latest.at_seq)) return refuse(new SyncError("conflict", "a newer checkpoint is registered", { latest_at_seq: Number(latest.at_seq), kept: this.keptIds(head.epoch) }));
    // ---- eligibility (r9 §5.3, §8.1): this connection was served through at_seq; an uncounted document's first one at
    // its exact head, or, once an epoch, from the device's verified cursor at the head (its chain the stored one)
    const tail = this.tail();
    const sv = this.servedOf(a.conn, a.device, head.epoch, now);
    const chainAt = b.chain === null || b.chain === undefined ? null : hex(new Uint8Array(b.chain as ArrayBuffer));
    let viaChain = false;
    if (!tail) {
      if (a.at_seq !== head.seq) return refuse(new SyncError("invalid", "this document's first checkpoint is at its head", { why: "not_head", head_seq: head.seq }));
      if (sv < head.seq) {
        const used = this.get(`ck_legacy:${head.epoch}`);
        if (a.chain && chainAt && a.chain === chainAt && !used) viaChain = true;
        else return refuse(new SyncError("invalid", "this device hasn't been served the history through at_seq", { why: "not_materialized", served_through: sv }));
      }
    } else if (sv < a.at_seq) return refuse(new SyncError("invalid", "this device hasn't been served the history through at_seq", { why: "not_materialized", served_through: sv }));
    // ---- the residual tail (r9 §6.1(a)): the batches after at_seq, as pull serves them, within both caps (a scan of at
    // most TAIL_PATCHES_CAP rows: each batch has a patch)
    const res = this.residual(head.epoch, a.at_seq);
    if (!res) return refuse(new SyncError("limit", "too much history after this checkpoint", { limit: "residual", max_patches: TAIL_PATCHES_CAP, max_bytes: TAIL_ITEM_CAP }));
    // ---- progress (r9 §6.1(b)) or the old cadence; a document's first counted checkpoint is exempt from progress
    if (tail && !this.progressed(tail, res, latest, a.at_seq, now)) {
      return refuse(new SyncError("limit", "a checkpoint needs more history since the last", { limit: "snapshot_cadence", ...this.cadenceLeft(latest, a.at_seq, now) }));
    }
    // ---- stored and charged; the candidate becomes the row, with the marker (the overlay: never a second row)
    const legacy = this.legacy();
    const charge = snapshotCharge(legacy) + (made ? 0 : snapshotsTableCharge(legacy));
    const fit = attempt(() => this.fits(charge));
    if ("error" in fit) return refuse(new SyncError(fit.error.code, fit.error.message, fit.error.detail));
    if (!made) this.sql.exec(legacy ? SNAPSHOTS_DDL.replace(/ WITHOUT ROWID$/, "") : SNAPSHOTS_DDL);
    this.sql.exec("INSERT INTO snapshots (epoch, at_seq, sha256, bytes, recv) VALUES (?, ?, ?, ?, ?)", head.epoch, a.at_seq, a.sha256, a.bytes, now);
    this.addBytes(charge);
    this.setSlot(null);
    this.setMarker({ cgen: a.cgen, hold: a.hold, id });
    this.set("tail", formatTail(res));
    if (viaChain) this.set(`ck_legacy:${head.epoch}`, 1);
    this.reclaim(head.epoch, a.at_seq, snapshotsKept(a.kept));
    return answer();
  }
  /** The residual tail after `at_seq`, counted as the tail is, or null past either cap (a bounded scan) */
  private residual(epoch: number, at_seq: number): { patches: number; bytes: number } | null {
    let patches = 0, bytes = 0, rows = 0;
    // (SQL lengths only, the envelopes never read or decoded (r9 §6.3): their count, their UTF-8 length, the body's;
    // the item's other fields are a bounded shell, O(1) per row)
    for (const r of this.sql.exec("SELECT seq, author, writer, device, recv, chain, json_array_length(envs) AS n, length(CAST(envs AS BLOB)) AS e, length(body) AS b FROM batches WHERE epoch = ? AND seq > ? ORDER BY seq LIMIT ?", epoch, at_seq, TAIL_PATCHES_CAP + 1) as Iterable<Row>) {
      rows++;
      patches += Number(r.n);
      bytes += itemBytesOf({ seq: Number(r.seq), author: String(r.author), writer: String(r.writer), device: String(r.device), recv: Number(r.recv), chain: r.chain === null || r.chain === undefined ? null : hex(new Uint8Array(r.chain as ArrayBuffer)) }, Number(r.e), Number(r.b));
      if (patches > TAIL_PATCHES_CAP || bytes > TAIL_ITEM_CAP) return this.scanned(rows, bytes), null;
    }
    this.scanned(rows, bytes);
    return { patches, bytes };
  }
  /** (r9 §6.3: the largest residual scan since testScan last read it, rows read and bytes summed, for the tests) */
  private scanMax = { rows: 0, bytes: 0 };
  private scanned(rows: number, bytes: number): void {
    this.scanMax = { rows: Math.max(this.scanMax.rows, rows), bytes: Math.max(this.scanMax.bytes, bytes) };
  }
  /** r9 §6.1: at least TAIL_DUE_PATCHES or TAIL_DUE_BYTES of progress since the newest cut (the tail less the residual),
   * or the old cadence (doc.ts's SNAPSHOT_CADENCE rule, as registration had it) */
  private progressed(tail: { patches: number; bytes: number }, res: { patches: number; bytes: number }, latest: Row | undefined, at_seq: number, now: number): boolean {
    if (tail.patches - res.patches >= TAIL_DUE_PATCHES || tail.bytes - res.bytes >= TAIL_DUE_BYTES) return true;
    const left = this.cadenceLeft(latest, at_seq, now);
    return (left.retry_after_batches === 0 || left.retry_after_bytes === 0) && left.retry_after_ms === 0;
  }
  private cadenceLeft(latest: Row | undefined, at_seq: number, now: number) {
    const C = this.snapshotCadence();
    const since = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(length(body)), 0) AS b FROM batches WHERE epoch = ? AND seq > ? AND seq <= ?", this.head().epoch, latest ? Number(latest.at_seq) : 0, at_seq)!;
    return {
      retry_after_batches: Math.max(0, C.batches - Number(since.n)),
      retry_after_bytes: Math.max(0, C.bytes - Number(since.b)),
      retry_after_ms: latest ? Math.max(0, C.everyMs - (now - Number(latest.recv))) : 0,
    };
  }
  /** After a commit (r9 §6.4 step 2): retained rows to debt, retired epochs first, then the epoch's oldest, never the
   * newest (just registered), at most PRUNE_MAX, until rows(R) <= K and bytes(R) + bytes(D) <= the keep line */
  private reclaim(epoch: number, newest: number, k: number) {
    const queued = Number(this.one("SELECT COUNT(*) AS n FROM releases")!.n);
    let moved = 0, d = 0;
    for (; moved < PRUNE_MAX; moved++) {
      const st = this.ckStore();
      if (st.rRows <= k && st.rBytes + st.dBytes <= CHECKPOINT_KEEP_BYTES) break;
      const r = this.one("SELECT epoch, at_seq, sha256, bytes FROM snapshots WHERE NOT (epoch = ? AND at_seq = ?) ORDER BY (epoch = ?), epoch, at_seq LIMIT 1", epoch, newest, epoch);
      if (!r) break;
      this.sql.exec("INSERT OR IGNORE INTO releases (epoch, ref, sha256) VALUES (?, ?, ?)", r.epoch, `snapshot:${Number(r.at_seq)}`, r.sha256);
      this.sql.exec("DELETE FROM snapshots WHERE epoch = ? AND at_seq = ?", r.epoch, r.at_seq);
      d -= snapshotCharge(this.legacy());
      this.toDebt(Number(r.epoch), Number(r.at_seq), String(r.sha256), Number(r.bytes));
    }
    d += (Number(this.one("SELECT COUNT(*) AS n FROM releases")!.n) - queued) * this.releaseCharge();
    if (d) this.addBytes(d);
  }

  // ---- served coverage (r9 §5.3): per authenticated account-socket connection, in this object's memory only (bounded,
  // SERVED_MAX; lost with it, which fails closed: the device pulls again, or presents its token)
  private served = new Map<string, { device: string; epoch: number; through: number; expires: number }>();
  private servedOf(conn: string | undefined, device: string | undefined, epoch: number, now: number): number {
    const s = conn ? this.served.get(conn) : undefined;
    return s && s.device === device && s.epoch === epoch && s.expires >= now ? s.through : 0;
  }
  /** A pull answer to this connection covering (from, to]: contiguous with what it was served (or `base`, a cut or a
   * token's), so its coverage moves on; otherwise it stays */
  private serve(conn: string, device: string, epoch: number, from: number, to: number, base: number | null, now: number) {
    const had = this.served.get(conn);
    let through = had && had.device === device && had.epoch === epoch && had.expires >= now ? had.through : 0;
    if (base !== null && base > through) through = base;
    if (from <= through) through = Math.max(through, to);
    if (!had && this.served.size >= SERVED_MAX) {
      let old: string | null = null, at = Infinity;
      for (const [k, v] of this.served) if (v.expires < at) { at = v.expires; old = k; }
      if (old) this.served.delete(old);
    }
    this.served.set(conn, { device, epoch, through, expires: now + SERVED_MS });
  }
  /** The document's token key, made on first need (meta `ck_key`: its generation and 32 random bytes) */
  private tokenKey(): { gen: number; key: Uint8Array } {
    const v = this.get("ck_key");
    if (v) {
      const o = JSON.parse(v) as { gen: number; key: string };
      return { gen: o.gen, key: fromHex(o.key) };
    }
    const key = crypto.getRandomValues(new Uint8Array(32));
    this.ctx.storage.transactionSync(() => this.set("ck_key", JSON.stringify({ gen: 1, key: hex(key) })));
    return { gen: 1, key };
  }
  /**
   * An owner session revoked (r9 §5.3): the account counts its revocations and sends the count with each pull and
   * commit; a count this document hasn't seen rotates the key and ends every connection's coverage, so a token issued
   * before the revocation is dead at its next use (a lazy key_gen increment, never a fan-out to every document).  In the
   * caller's transaction.
   */
  private noteRev(rev: number | undefined) {
    if (rev === undefined || !Number.isSafeInteger(rev) || rev <= Number(this.get("ck_rev") ?? 0)) return;
    this.set("ck_rev", rev);
    this.rotateTokenKey();
    this.served.clear();
  }
  /** A clear (and a delete) rotates the key: every token of the old epoch is dead (r9 §5.3) */
  private rotateTokenKey() {
    const v = this.get("ck_key");
    if (!v) return;
    const o = JSON.parse(v) as { gen: number; key: string };
    this.set("ck_key", JSON.stringify({ gen: o.gen + 1, key: hex(crypto.getRandomValues(new Uint8Array(32))) }));
  }

  /** The history tail's counters (BH-0 r9 §3), or null if this document isn't counted */
  private tail(): Tail {
    return parseTail(this.get("tail"));
  }
  /** Whether the history cap is effective here (BH-0 r9 §2): fail closed, and said once per isolate when a switch is on
   * but something else keeps it inert */
  private capOn(): boolean {
    const why = capState(this.capInputs());
    if (why !== "on" && why !== "switch_off" && !capLogged.has(why)) {
      capLogged.add(why);
      capLog.push(why);
      console.log(`sync: the history cap is switched on but inert: ${why}`);
    }
    return why === "on";
  }
  private capInputs(): CapInputs {
    const env = this.env as { SYNC_SNAPSHOTS?: string; SYNC_HISTORY_CAP?: string };
    const real: CapInputs = { snapshots: env.SYNC_SNAPSHOTS, cap: env.SYNC_HISTORY_CAP, min: committedMin(), served: served().n, registry: registry(), storeReady: CHECKPOINT_STORE_READY };
    return this.capOverride ? { ...real, ...this.capOverride } : real;
  }
  private capOverride: Partial<CapInputs> | null = null;
  /** Tests only: replace some of the cap's inputs (the switches, the minimum, the served n, the store) for this object */
  async testHistoryCap(a: Partial<CapInputs> | null): Promise<CapWhy | null> {
    if (!testMode(this.env)) return null;
    this.capOverride = a;
    return capState(this.capInputs());
  }
  /** Tests only: the checkpoint state (BH-0 r9 §6.4): the slot, the marker, the store, the debt rows, the tail */
  async testCk(): Promise<{ slot: CkSlot | null; marker: CkMarker | null; store: Store; debt: Row[]; kept: Row[]; tail: Tail } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return this.ctx.storage.transactionSync(() => ({
      store: this.ckStore(), slot: this.slot(), marker: this.marker(), tail: this.tail(),
      debt: this.hasTable("ck_debt") ? (this.sql.exec("SELECT epoch, at_seq, sha256, bytes FROM ck_debt ORDER BY epoch, at_seq").toArray() as Row[]) : [],
      kept: this.hasTable("snapshots") ? (this.sql.exec("SELECT epoch, at_seq, sha256, bytes FROM snapshots ORDER BY epoch, at_seq").toArray() as Row[]) : [],
    }));
  }
  /** Tests only: the largest residual scan (rows read, bytes summed) since the last call, and start again (r9 §6.3) */
  async testScan(): Promise<{ rows: number; bytes: number } | null> {
    if (!testMode(this.env)) return null;
    const m = this.scanMax;
    this.scanMax = { rows: 0, bytes: 0 };
    return m;
  }
  /** Tests only: the residual scan's SQL lengths of a text as stored (r9 §6.3), beside tail.ts's JS definitions */
  async testLengths(a: { text: string }): Promise<{ sql: number; js: number; n: number | null; jsN: number | null } | null> {
    if (!testMode(this.env)) return null;
    const r = this.sql.exec("SELECT length(CAST(? AS BLOB)) AS e, CASE WHEN json_valid(?) THEN json_array_length(?) END AS n", a.text, a.text, a.text).one();
    let jsN: number | null = null;
    try { const v = JSON.parse(a.text); jsN = Array.isArray(v) ? v.length : null; } catch { /* (not JSON) */ }
    return { sql: Number(r.e), js: utf8Length(a.text), n: r.n === null ? null : Number(r.n), jsN };
  }
  /** Tests only: tail.ts's itemBytes, for the closed worst case no socket message can carry (BH-0 r9 §4.1) */
  async testItemBytes(a: { fields: ItemFields; envsJson: string; bodyLength: number }): Promise<number | null> {
    return testMode(this.env) ? itemBytes(a.fields, a.envsJson, a.bodyLength) : null;
  }
  /** Tests only: the tail's counters as kept (null: uncounted), and this isolate's once-only inert reasons */
  async testTail(a: { forget?: boolean; raw?: string } = {}): Promise<{ tail: Tail; logged: string[] } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    if (a.forget) this.ctx.storage.transactionSync(() => this.sql.exec("DELETE FROM meta WHERE k = 'tail'"));
    // (a stored value as given, for the parse's fail-closed cases)
    if (a.raw !== undefined) this.ctx.storage.transactionSync(() => this.set("tail", a.raw!));
    return { tail: this.tail(), logged: capLog.slice() };
  }

  /** Whether patch `id` was accepted, exactly (§4.2): its client's range, and that range's ids. */
  private known(id: string, epoch: number): boolean {
    const r = this.one("SELECT last_id, ids FROM ranges WHERE epoch = ? AND client = ? AND first_id <= ? ORDER BY first_id DESC LIMIT 1", epoch, clientOf(id), id);
    return !!r && id <= String(r.last_id) && (JSON.parse(String(r.ids)) as string[]).includes(id);
  }

  /** Batches after `after` in `epoch` (§5.2), bounded in items and bytes. */
  /**
   * Register a snapshot (design §4.7; 2b r4 §3.3, r1 §3.1), from the owner's account object, which pinned its blob as
   * `snapshot:<at_seq>` and held its row (and the table's first pages) first.  In one transaction: the owner's call,
   * not expired; `at_seq` a batch of the current epoch; then:
   * - the same `(at_seq, sha256, bytes)` already held answers the same, and changes nothing; another `sha256` or `bytes`
   *   at that `at_seq` is a bare `conflict`, and changes nothing, so settlement can't keep the wrong digest;
   * - at or before the epoch's latest snapshot: `conflict` with `{latest_at_seq}`, so the client offers past it;
   * - the cadence (SNAPSHOT_CADENCE): (enough batches OR bytes since the latest, or the epoch's start) AND an hour since
   *   the latest; else `limit` `snapshot_cadence` with what is left of each, `retry_after_batches`, `retry_after_bytes`
   *   and `retry_after_ms`, always all three (core doc-vectors.json's `refusals`, the contract: core #216);
   * - stored, charged; and the epoch's snapshots beyond the newest K (the caller's effective `kept`, clamped) pruned,
   *   their identities to `releases` (D-M2: a registration that fails prunes nothing; the newest is always kept).
   */
  async snapshot(a: { account: string; epoch: number; at_seq: number; sha256: string; bytes: number; kept: number; pin_expires: number; release?: unknown } & Partial<CkCommit>): Promise<Result<SnapshotOut>> {
    // (a test seam: a snapshot held before its commit; off outside test mode)
    await this.gate(`snapshot:${a.at_seq}`);
    const up = await attemptAsync(() => this.ensureTotals());
    if ("error" in up) return up;
    // (a checkpoint (BH-0 r9): its own commit, the candidate reserved first; a snapshot without cut_patch is 2b-7's,
    // unchanged below)
    if (a.cut_patch !== undefined) {
      const c = await this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync(() => {
        this.floorCheck(a);
        return this.commitCheckpoint(a as CkCommit);
      })));
      if ("error" in c) return c;
      if ("refused" in c.ok) return { error: { code: c.ok.refused.code, message: c.ok.refused.message, ...(c.ok.refused.detail ? { detail: c.ok.refused.detail } : {}) } };
      await this.setAlarmKeepingSockets(Date.now());
      return { ok: c.ok };
    }
    const out = await this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync((): SnapshotOut => {
      this.floorCheck(a);
      if (this.role(a.account, true) !== "owner") throw new SyncError("forbidden", "only the owner registers a snapshot");
      const now = Date.now();
      if (this.expiryNow(now) > a.pin_expires) throw new SyncError("busy", "this forward expired; send again");
      const head = this.head();
      if (a.epoch !== head.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head });
      if (!Number.isSafeInteger(a.at_seq) || a.at_seq < 1 || !/^[0-9a-f]{64}$/.test(a.sha256) || !isNat(a.bytes)) throw new SyncError("invalid", "snapshot: at_seq, sha256 and bytes");
      if (!this.one("SELECT 1 AS x FROM batches WHERE seq = ? AND epoch = ?", a.at_seq, head.epoch)) throw new SyncError("invalid", "a snapshot is at a batch of this epoch", { at_seq: a.at_seq });
      const legacy = this.legacy();
      const made = this.hasTable("snapshots");
      const answer = (): SnapshotOut => ({
        at_seq: a.at_seq, head, total: this.total(), total_rev: this.totalRev(),
        kept: (this.sql.exec("SELECT at_seq FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC", head.epoch).toArray() as Row[]).map((r) => Number(r.at_seq)),
      });
      if (made) {
        const had = this.one("SELECT sha256, bytes FROM snapshots WHERE epoch = ? AND at_seq = ?", head.epoch, a.at_seq);
        if (had) {
          if (String(had.sha256) !== a.sha256 || Number(had.bytes) !== a.bytes) throw new SyncError("conflict", "a snapshot at this at_seq was registered with another digest");
          return answer();
        }
      }
      // ---- the cadence, since the epoch's latest snapshot (or its start)
      const C = this.snapshotCadence();
      const latest = made ? this.one("SELECT at_seq, recv FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC LIMIT 1", head.epoch) : undefined;
      if (latest && a.at_seq <= Number(latest.at_seq)) throw new SyncError("conflict", "a newer snapshot is registered", { latest_at_seq: Number(latest.at_seq) });
      const since = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(length(body)), 0) AS b FROM batches WHERE epoch = ? AND seq > ? AND seq <= ?", head.epoch, latest ? Number(latest.at_seq) : 0, a.at_seq)!;
      const left = {
        retry_after_batches: Math.max(0, C.batches - Number(since.n)),
        retry_after_bytes: Math.max(0, C.bytes - Number(since.b)),
        retry_after_ms: latest ? Math.max(0, C.everyMs - (now - Number(latest.recv))) : 0,
      };
      // (allowed iff (batches OR bytes) AND the hour: the vector's rule, so a client waiting for it never waits for a part already met)
      if (!((left.retry_after_batches === 0 || left.retry_after_bytes === 0) && left.retry_after_ms === 0))
        throw new SyncError("limit", "a snapshot needs more history, or an hour, since the last", { limit: "snapshot_cadence", ...left });
      // ---- the whole store's rules, as a checkpoint's reservation has them (CK-2): no candidate and no standing marker,
      // retained + debt under the keep line, no untracked release, the snapshot within a candidate's reserve
      const K = snapshotsKept(a.kept);
      const why = reserveRefusal(this.ckStore(now), K, a.bytes, !!this.ageSlot(now) || !!this.marker(), this.untracked());
      if (why) throw new SyncError("busy", why === "checkpoint_staging" ? "another checkpoint is being registered" : "earlier checkpoints are still being released", { why, retry_after: 1000 });
      // ---- stored and charged (the table's first pages too, if this makes it: the account held both)
      const charge = snapshotCharge(legacy) + (made ? 0 : snapshotsTableCharge(legacy));
      this.fits(charge);
      if (!made) this.sql.exec(legacy ? SNAPSHOTS_DDL.replace(/ WITHOUT ROWID$/, "") : SNAPSHOTS_DDL);
      this.sql.exec("INSERT INTO snapshots (epoch, at_seq, sha256, bytes, recv) VALUES (?, ?, ?, ?, ?)", head.epoch, a.at_seq, a.sha256, a.bytes, now);
      // (the tail is counted from the newest checkpoint; until BH-0a-2 recounts it from the new one, the document is
      // left uncounted, fail closed: BH-0 r9 §8.1)
      this.sql.exec("DELETE FROM meta WHERE k = 'tail'");
      this.addBytes(charge);
      // ---- reclamation as a checkpoint's (r9 §6.4, CK-2): the older rows released into debt, counted until the account
      // acknowledges their release
      this.reclaim(head.epoch, a.at_seq, K);
      return answer();
    })));
    // (released identities go back to the account from the alarm)
    if ("ok" in out) await this.setAlarmKeepingSockets(Date.now());
    return out;
  }

  /** The snapshot cadence: the protocol's (SNAPSHOT_CADENCE), or lifted by a test, or on a probe object (its own namespace). */
  protected cadenceOverride: { batches: number; bytes: number; everyMs: number } | null = null;
  protected snapshotCadence(): { batches: number; bytes: number; everyMs: number } {
    return this.cadenceOverride ?? SNAPSHOT_CADENCE;
  }
  /** Tests only: this instance's snapshot cadence (null: the protocol's). */
  /** Tests only: the current epoch's snapshots kept, newest first. */
  async testSnapshotsKept(): Promise<number[]> {
    if (!testMode(this.env) || !this.hasTable("snapshots")) return [];
    return (this.sql.exec("SELECT at_seq FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC", this.head().epoch).toArray() as Row[]).map((r) => Number(r.at_seq));
  }
  async testSnapshotCadence(a: { batches: number; bytes: number; everyMs: number } | null): Promise<void> {
    if (testMode(this.env)) this.cadenceOverride = a;
  }
  /**
   * Whether each non-patch identity is held now (2b r4 §3.1): of the current epoch, and a row of its type holding that
   * integer with that sha256.  For settling a pin whose answer was lost (`accepted` stays the patches').  At most
   * 1,000 items.  Today: `snapshot:<at_seq>`; anything else is not held.
   */
  async pinned(a: { items: { epoch: number; ref: string; sha256: string }[] }): Promise<Result<boolean[]>> {
    return attempt(() => {
      if (this.failPinnedNext > 0 && testMode(this.env)) {
        this.failPinnedNext--;
        throw new SyncError("unavailable", "pinned: failing (test seam)");
      }
      if (!Array.isArray(a.items) || a.items.length > PINNED_MAX) throw new SyncError("limit", "pinned: too many items", { limit: "pinned_items", max: PINNED_MAX });
      if (!this.exists() || this.get("deleted")) return a.items.map(() => false);
      this.ensureUpgraded();
      const made = this.hasTable("snapshots"), mk = this.marker();
      return a.items.map((x) => {
        const m = /^snapshot:(\d{1,16})$/.exec(String(x.ref));
        if (!m) return false;
        // (a checkpoint committed and not yet acknowledged is held wherever its row has gone since, retired or moved to
        // debt, until the acknowledgment: a reviewer's MAP-1 on de912fd1)
        if (mk && mk.id.epoch === x.epoch && mk.id.at_seq === Number(m[1]) && mk.id.sha256 === String(x.sha256)) return true;
        // (a retained row of its own epoch: the current one's, or a retired one's not yet deleted)
        return made && this.one("SELECT 1 AS x FROM snapshots WHERE epoch = ? AND at_seq = ? AND sha256 = ?", x.epoch, Number(m[1]), String(x.sha256)) !== undefined;
      });
    });
  }

  /**
   * A page of batches (§5.2); with the checkpoint fields (BH-0 r9 §5.3, §8; BH-0b-1's grammar), the account object
   * forwarding its socket's `conn` and `device` only with snapshots on:
   * - `start: "snapshot"`: the newest checkpoint's descriptor and the tail after it, one answer (the cap bounds it);
   * - `token`: a string, the device's coverage through `after`, or null to ask; the answer carries one.
   * Each answer to a connection moves its served coverage on when contiguous with it (or with a cut or token).
   */
  async pull(a: { account: string; epoch: number; after: number; upto?: number; limit?: number; conn?: string; device?: string; start?: "snapshot"; token?: string | null; rev?: number }): Promise<Result<PullOut & { checkpoint?: Record<string, unknown> | null; token?: string }>> {
    const r = attempt(() => {
      if (a.start !== "snapshot") return { out: this.pullNow(a) as PullOut & { checkpoint?: Record<string, unknown> | null }, base: null as number | null };
      // (the newest checkpoint of the epoch, its descriptor from its batch row; the tail after it in one answer)
      const head = this.head();
      if (a.epoch !== head.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head });
      const k = this.hasTable("snapshots") ? this.one("SELECT at_seq, sha256, bytes FROM snapshots WHERE epoch = ? ORDER BY at_seq DESC LIMIT 1", head.epoch) : undefined;
      const b = k ? this.one("SELECT envs, recv, chain FROM batches WHERE seq = ? AND epoch = ?", k.at_seq, head.epoch) : undefined;
      const envs = b ? (JSON.parse(String(b.envs)) as Env[]) : [];
      const cp = k && b && b.chain !== null && b.chain !== undefined && envs.length
        ? { epoch: head.epoch, at_seq: Number(k.at_seq), recv_at: Number(b.recv), chain_at: hex(new Uint8Array(b.chain as ArrayBuffer)), cut_patch: envs[envs.length - 1].id, sha256: String(k.sha256), bytes: Number(k.bytes) }
        : null;
      const out = this.pullNow({ ...a, after: cp ? cp.at_seq : 0, upto: undefined }, { items: TAIL_PATCHES_CAP, bytes: TAIL_ITEM_CAP });
      return { out: { ...out, checkpoint: cp }, base: cp ? cp.at_seq : 0 };
    });
    if ("error" in r) return r;
    const { out, base } = r.ok;
    if (!a.conn || !a.device) return { ok: out };
    if (a.rev !== undefined) this.ctx.storage.transactionSync(() => this.noteRev(a.rev));
    const now = Date.now();
    const from = a.start === "snapshot" ? (base ?? 0) : a.after;
    const to = out.items.length ? out.items[out.items.length - 1].seq : out.more ? from : Math.min(a.upto ?? out.head.seq, out.head.seq);
    const scope = { owner_hash: this.get("owner_hash")!, doc: this.get("doc")!, epoch: out.epoch, device: a.device };
    let tokenBase: number | null = base;
    if (typeof a.token === "string") {
      const { gen, key } = this.tokenKey();
      if (await tokenCovers(key, gen, scope, a.after, a.token, now)) tokenBase = a.after;
    }
    this.serve(a.conn, a.device, out.epoch, from, to, tokenBase, now);
    if (a.start === undefined && a.token === undefined) return { ok: out };
    const { gen, key } = this.tokenKey();
    return { ok: { ...out, token: await issueToken(key, gen, scope, this.servedOf(a.conn, a.device, out.epoch, now), now) } };
  }
  /** `upto` (r9 §5.5): batches ≤ upto only, which must be ≤ the head; never a snapshot.  `cap`: a checkpoint start's
   * bounds instead of a page's (the tail's caps) */
  private pullNow(a: { account: string; epoch: number; after: number; upto?: number; limit?: number }, cap?: { items: number; bytes: number }): PullOut {
    this.ensureUpgraded();
    this.role(a.account, false);
    const head = this.head();
    if (a.epoch !== head.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: head.epoch, head });
    if (a.upto !== undefined && (a.upto < a.after || a.upto > head.seq)) throw new SyncError("invalid", "pull: upto is from `after` to the head", { head });
    const limit = cap ? cap.items : Math.min(Math.max(1, a.limit ?? LIMITS.pullDefault), LIMITS.pullMax);
    const upto = a.upto ?? head.seq;
    // (which batches fit is decided from their sizes alone, the bodies' and the envelopes', and only those batches'
    // bodies and envelopes are read: a pull holds about its byte budget, never `limit` batches' worth; the first always
    // fits, so one large batch still makes progress)
    const sizes = this.sql.exec("SELECT seq, length(body) AS n, length(envs) AS e FROM batches WHERE epoch = ? AND seq > ? AND seq <= ? ORDER BY seq LIMIT ?", head.epoch, a.after, upto, limit + 1).toArray() as Row[];
    let bytes = 0, take = 0, sizingText = 0;
    let more = sizes.length > limit;
    // (tests only: any text or bytes the sizing read materialized, which must be none: it reads lengths)
    if (testMode(this.env)) for (const r of sizes) for (const v of [r.n, r.e]) sizingText += typeof v === "string" ? v.length : v instanceof ArrayBuffer ? v.byteLength : 0;
    for (const r of sizes.slice(0, limit)) {
      // (base64 is 4/3 of the bytes; the envelopes are counted as stored)
      const cost = Math.ceil(Number(r.n) / 3) * 4 + Number(r.e) + 200;
      if (take > 0 && bytes + cost > (cap ? cap.bytes : LIMITS.pullBytes)) {
        more = true;
        break;
      }
      bytes += cost;
      take++;
    }
    const items: PullOut["items"] = [];
    let read = 0;
    if (take > 0) {
      const last = Number(sizes[take - 1].seq);
      for (const r of this.sql.exec("SELECT seq, author, writer, device, recv, envs, body, chain FROM batches WHERE epoch = ? AND seq > ? AND seq <= ? ORDER BY seq", head.epoch, a.after, last)) {
        read += (r.body as ArrayBuffer).byteLength;
        items.push(item(r as Row));
      }
    }
    if (testMode(this.env)) this.pullRead = { rows: items.length, bodyBytes: read, sizingText };
    return { epoch: head.epoch, head: { ...head, chain: this.chainHead() }, items, more };
  }

  /**
   * Claim a client (r9 §5.8): before any batch of it, the client is bound to its writer.  In one transaction, for the
   * document's current epoch only (else stale_epoch, and nothing changes): a client with no row gets one (next_cseq
   * 1, fgen 0, claimed_at now), charged as its first batch will leave it (charge.ts's clientsCharge); the same writer's
   * row answers as it is, so a claim resent after a lost answer gets the same answer; another writer's is forbidden.
   * Within the caps: the writer's unused claims, its claims a minute, and the epoch's clients.
   */
  async claim(a: { account: string; writer: string; epoch: number; client: string; claims_unused: number; expires: number; release?: unknown }): Promise<Result<ClaimOut>> {
    await this.gate(`claim:${a.client}`);
    const up = await attemptAsync(() => this.ensureTotals());
    if ("error" in up) return up;
    return this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync(() => {
      this.floorCheck(a);
      this.role(a.account, true);
      const now = Date.now();
      if (this.expiryNow(now) > a.expires) throw new SyncError("busy", "this call expired; send again");
      const head = this.head();
      this.sameEpoch(a.epoch, head);
      const row = this.one("SELECT writer, next_cseq, fgen FROM clients WHERE epoch = ? AND client = ?", head.epoch, a.client);
      if (row) {
        if (String(row.writer) !== a.writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
        return { client: a.client, fgen: Number(row.fgen), next_cseq: Number(row.next_cseq), head, total: this.total(), total_rev: this.totalRev() };
      }
      const caps = this.claimCaps(a.claims_unused);
      const unused = Number(this.one("SELECT COUNT(*) AS n FROM clients WHERE epoch = ? AND writer = ? AND next_cseq = 1", head.epoch, a.writer)!.n);
      if (unused >= caps.unused) throw new SyncError("limit", "too many unused claims: use one you hold", { limit: "unused_claims", max: caps.unused });
      const recent = Number(this.one("SELECT COUNT(*) AS n FROM clients WHERE epoch = ? AND writer = ? AND claimed_at > ?", head.epoch, a.writer, now - 60_000)!.n);
      if (recent >= caps.perMinute) throw new SyncError("rate", "too many claims by this writer on this document this minute", { retry_after: 60_000 });
      const all = Number(this.one("SELECT COUNT(*) AS n FROM clients WHERE epoch = ?", head.epoch)!.n);
      if (all >= CLAIM_BOUNDS.epochClients) throw new SyncError("limit", "too many clients in this document's epoch", { limit: "epoch_clients", max: CLAIM_BOUNDS.epochClients });
      const charge = clientsCharge(a.client, a.writer, "", this.legacy());
      this.fits(charge);
      this.sql.exec("INSERT INTO clients (epoch, client, writer, next_cseq, last_id, fgen, claimed_at) VALUES (?, ?, ?, 1, '', 0, ?)", head.epoch, a.client, a.writer, now);
      const total = this.addBytes(charge);
      return { client: a.client, fgen: 0, next_cseq: 1, head, total, total_rev: this.totalRev() };
    })));
  }
  /**
   * The claim caps a writer gets (2b r4 §2.6 and §5): the unused claims the account's limits give, clamped again to
   * their hard range, and 8 claims a minute.  The DEV size probe's objects lift both (dev-probe.ts), so its fixtures
   * can make their thousands of clients; and a test can (testClaimCaps).
   */
  protected claimCaps(unused: number): { unused: number; perMinute: number } {
    const real = { unused: claimsUnused(unused), perMinute: CLAIM_BOUNDS.perMinute };
    return testMode(this.env) && this.claimCapsOverride ? { ...real, ...this.claimCapsOverride } : real;
  }
  private claimCapsOverride: { unused?: number; perMinute?: number } | null = null;
  /** Tests only: other claim caps for this instance, each one given replacing the real one (null: the real ones). */
  async testClaimCaps(a: { unused?: number; perMinute?: number } | null): Promise<void> {
    if (testMode(this.env)) this.claimCapsOverride = a;
  }
  /** A claim or fence names the document's current epoch (2b r4 §2.4): else stale_epoch, with the epoch and head. */
  private sameEpoch(epoch: number, head: Head) {
    if (epoch !== head.epoch) throw new SyncError("stale_epoch", "this claim or fence is for another epoch of the document", { epoch: head.epoch, head });
  }
  /**
   * Fence clients (r9 §5.8), in one transaction, for the current epoch only (else stale_epoch): every client named is
   * checked before anything changes (another writer's refuses the whole message); a client with no row was never
   * claimed and is answered absent; each other's fgen is raised to its target, and answered with its next_cseq, for
   * good: no batch under an older fgen commits after it.
   */
  async docFence(a: { account: string; writer: string; epoch: number; clients: { client: string; target: number }[]; expires: number; release?: unknown }): Promise<Result<FenceOut>> {
    // (a test seam: a fence held before its commit, as a slow one would be; off outside test mode)
    await this.gate(`fence:${a.clients[0]?.client ?? ""}`);
    const up = await attemptAsync(() => this.ensureTotals());
    if ("error" in up) return up;
    return this.floorCommit(() => attempt(() => this.ctx.storage.transactionSync(() => {
      this.floorCheck(a);
      this.role(a.account, true);
      if (this.expiryNow() > a.expires) throw new SyncError("busy", "this call expired; send again");
      const head = this.head();
      this.sameEpoch(a.epoch, head);
      const rows = a.clients.map(({ client, target }) => ({ client, target, row: this.one("SELECT writer, next_cseq, fgen FROM clients WHERE epoch = ? AND client = ?", head.epoch, client) }));
      for (const x of rows) if (x.row && String(x.row.writer) !== a.writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
      return {
        clients: rows.map(({ client, target, row }) => {
          if (!row) return { client, absent: true as const };
          const fgen = Math.max(Number(row.fgen), target);
          if (fgen !== Number(row.fgen)) this.sql.exec("UPDATE clients SET fgen = ? WHERE epoch = ? AND client = ?", fgen, head.epoch, client);
          return { client, fgen, next_cseq: Number(row.next_cseq) };
        }),
      };
    })));
  }

  /**
   * Clear history (§4.6; 2b r4 §2.4): from the owner's session only.  In one transaction: the head must be
   * `expect_head`; the root is one parentless patch from a client claimed in the current epoch, under its current
   * fgen, and its next cseq; the epoch rises, and the old one is retired (at most RETIRED_MAX wait): its batches,
   * ranges and clients rows stay, charged, until the alarm deletes them in pages (retireStep), its blobs to
   * `releases` as they go; the root's client's new-epoch row is made with its writer, fgen and claimed_at carried
   * over (the one row made without a claim); and the root is the new epoch's first batch, stored as any other.  So
   * the document always has a value.  A resend of the same clear (its root, from its writer) answers the same
   * result; any other refusal changes nothing.
   */
  async clear(a: Writer & { expect_head: Head; root: Batch; fgen: Record<string, number>; pin_expires: number; session?: SessionIn }): Promise<Result<BatchOut>> {
    if (!clearsHistory(this.env)) return attempt(() => { throw notCleared(); });
    return attemptAsync(() => this.clearNow(a)).catch((e) => { const r = floorResult(e); if (r) return r as Result<BatchOut>; throw e; });
  }
  /** (not by itself: clear() asks first whether it may. The size probe's objects, fixtures of its own, call it past that: dev-probe.ts) */
  protected async clearNow(a: Writer & { expect_head: Head; root: Batch; fgen: Record<string, number>; pin_expires: number; session?: SessionIn }): Promise<BatchOut> {
    // (the root's h_b first, outside the transaction (r9 §5.1): in the new epoch, it is all new)
    const p0 = a.root.patches[0];
    const preJson = p0 ? JSON.stringify([p0]) : "";
    const hb = p0 ? await batchPrehash(preJson, a.root.body.subarray(0, p0.size)) : new Uint8Array(32);
    await this.ensureTotals();
    // (a test seam: a clear held before its commit; off outside test mode)
    await this.gate(`clear:${p0?.id ?? ""}`);
    const now = Date.now();
    const commit = (f: () => BatchOut | { again: BatchOut }) => (this.floorsOn() ? admitted(this.floors, this.env.SHARE_DB, f) : f());
    const out = await commit(() => this.ctx.storage.transactionSync((): BatchOut | { again: BatchOut } => {
      this.floorCheck(a);
      if (this.role(a.account, true) !== "owner" || !a.writer.startsWith("session:") || a.author !== "person") throw new SyncError("forbidden", "only the owner, from a session, clears history");
      // (the time as of this transaction, after the floors' await: a lease that lapsed while the fill waited can't commit, O3-DATA-1)
      const at = Date.now();
      this.sessionHeld(a.session, this.sessionNow(at));
      if (this.expiryNow(at) > a.pin_expires) throw new SyncError("busy", "this forward expired; send again");
      const head = this.head();
      const r = a.root;
      if (r.patches.length !== 1 || r.patches[0].parents.length !== 0) throw new SyncError("invalid", "the root is one patch, with no parents");
      const env = r.patches[0], client = clientOf(env.id);
      // (a resend after a lost answer: the root is already this epoch's first batch.  It must be that root exactly
      // (its id, cseq and shape) and from its writer, or it's refused and nothing changes; its fgen isn't asked
      // again, as an accepted patch's resend isn't, 2b r4 §2.4)
      if (a.expect_head.epoch === head.epoch - 1) {
        const first = this.one("SELECT seq, writer, envs FROM batches WHERE epoch = ? ORDER BY seq LIMIT 1", head.epoch);
        const stored = first ? (JSON.parse(String(first.envs)) as Env[])[0] : undefined;
        if (first && stored && stored.id === env.id) {
          if (String(first.writer) !== a.writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
          if (stored.cseq !== env.cseq || JSON.stringify(stored.parents) !== JSON.stringify(env.parents) || stored.size !== env.size) throw new SyncError("conflict", "this root was stored with another cseq or shape", { client, cseq: stored.cseq });
          const seq = Number(first.seq);
          return { again: { head, bytes: 0, total: this.total(), total_rev: this.totalRev(), seq, new: 0, resent: { [env.id]: seq }, blobs: [], chain: this.chainHead() } };
        }
      }
      if (a.expect_head.epoch !== head.epoch || a.expect_head.seq !== head.seq) throw new SyncError("conflict", "the document moved on", { head });
      // ---- the bootstrap's conditions, before anything changes (2b r4 §2.4 step 2): the clearing client is claimed in
      // the current epoch, by this writer, under its current fgen; the root is its next patch
      const row = this.one("SELECT writer, next_cseq, last_id, fgen, claimed_at FROM clients WHERE epoch = ? AND client = ?", head.epoch, client);
      if (!row) throw new SyncError("unknown_client", "claim the client first", { client });
      if (String(row.writer) !== a.writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
      const g = (a.fgen ?? {})[client];
      if (!Number.isSafeInteger(g)) throw new SyncError("invalid", "clear fgen: the root's client's generation", { client });
      if (g < Number(row.fgen)) throw new SyncError("fenced", "this client was fenced: send under its new fgen", { client, fgen: Number(row.fgen), next_cseq: Number(row.next_cseq) });
      if (g > Number(row.fgen)) throw new SyncError("invalid", "an fgen the server never gave", { client, fgen: Number(row.fgen) });
      if (env.cseq !== Number(row.next_cseq) || !(env.id > String(row.last_id))) throw new SyncError("order", "the root is its client's next patch", { client, next_cseq: Number(row.next_cseq) });
      // (the old epoch is retired, not deleted (2b r4 §2.4 step 4): its rows stay, charged, until the alarm's steps
      // delete them; at most RETIRED_MAX wait, and a clear past them is refused before anything changes)
      const retired = this.retiredEpochs();
      if (retired.length >= RETIRED_MAX) throw new SyncError("limit", "this document's earlier clears are still being deleted; try again", { limit: "retired_epochs", max: RETIRED_MAX, retry_after: 1000 });
      const fixed = this.fixedNow();
      this.sql.exec("DELETE FROM fenced");
      const next = { epoch: head.epoch + 1, seq: head.seq };
      this.set("epoch", next.epoch);
      // (a clear ends every connection's coverage and every token of the old epoch: BH-0 r9 §5.3)
      this.rotateTokenKey();
      this.served.clear();
      this.setRetired([...retired, [head.epoch, RETIRE_STAGES[0]]]);
      // (the root's client's new-epoch row (2b r4 §2.4 step 6): its writer, fgen and claimed_at carried over; next_cseq
      // the root's own until the root is stored below, which moves it on as for any accepted batch; charged as the root
      // leaves it, with any fence rows over the reserve the clear dropped)
      this.sql.exec("INSERT INTO clients (epoch, client, writer, next_cseq, last_id, fgen, claimed_at) VALUES (?, ?, ?, ?, ?, ?, ?)", next.epoch, client, a.writer, env.cseq, String(row.last_id), Number(row.fgen), row.claimed_at ?? null);
      this.addBytes(this.fixedNow() - fixed + clientsCharge(client, a.writer, env.id, this.legacy()));
      // (the new epoch's chain starts at its seed; its root gets recv by the batch rule, r9 §5.1)
      this.set("chain_head", hex(chainSeed(this.get("owner_hash")!, this.get("doc")!, next.epoch)));
      const sel = this.select({ ...a, batch: { ...r, epoch: next.epoch }, pin_expires: a.pin_expires }, next);
      if (sel.envsJson !== preJson) throw new SyncError("invalid", "the root is one patch, with no parents");
      // (the root is admitted over the document's caps: the retired rows still count until deleted, and a document at
      // its caps must still be able to clear; the account held it, and RETIRED_MAX bounds how many roots that is)
      return this.store(a, next, sel, hb, at, true);
    }));
    if ("again" in out) return out.again;
    // (the released blobs go back to the account object from the alarm)
    await this.setAlarmKeepingSockets(now);
    return out;
  }

  /**
   * Fence admissions (§4.5): from now until each one's expiry, a write
   * carrying it is refused.  Answers with the ones already committed, and
   * their seq, so the account object logs them as committed.
   */
  async fence(a: { ids: { id: string; expires: number }[] }): Promise<Record<string, number>> {
    // (a deleted document commits nothing more, and writes nothing: 2b r4 §2.5)
    if (!this.exists() || this.get("deleted")) return {};
    this.ensureUpgraded();
    return this.ctx.storage.transactionSync(() => {
      const done: Record<string, number> = {};
      // (the rows live in the fixed reserve: at most fence_rows of them, expired ones pruned first; past that, every
      // grant's write is refused until the overflowing fences have expired, so a fence is never lost: LIMIT-PR13-1)
      this.sql.exec("DELETE FROM fenced WHERE expires < ?", Date.now() - 60_000);
      const cap = this.fenceRowCap();
      for (const f of a.ids) {
        const live = Number(this.one("SELECT COUNT(*) AS n FROM fenced")!.n);
        if (!this.one("SELECT 1 AS x FROM fenced WHERE admission = ?", f.id) && live >= cap) {
          this.set("grant_fence_all_until", Math.max(Number(this.get("grant_fence_all_until") ?? 0), f.expires));
        } else {
          this.sql.exec("INSERT INTO fenced (admission, expires) VALUES (?, ?) ON CONFLICT(admission) DO UPDATE SET expires = max(expires, excluded.expires)", f.id, f.expires);
        }
        // (in the current epoch only: a retired epoch's rows are deleted in steps, and the answer can't depend on how far
        // they have got, so a cleared batch answers as uncommitted, as when a clear deleted at once)
        const r = this.one("SELECT seq FROM batches WHERE admission = ? AND epoch = ?", f.id, this.head().epoch);
        if (r) done[f.id] = Number(r.seq);
      }
      return done;
    });
  }

  /**
   * Which of these patches this document holds, exactly (§4.2, §4.3): by
   * epoch and id, answered as "epoch:id".  A patch of an epoch that isn't
   * the current one is never held: clearing dropped it.
   */
  async accepted(a: { ids: { epoch: number; id: string }[] }): Promise<Result<string[]>> {
    // (test seams: each call may be held by its own gate, accepted:<id>#<n>; and every call may fail)
    const id = a.ids[0]?.id ?? "";
    const n = (this.acceptedCalls.get(id) ?? 0) + 1;
    this.acceptedCalls.set(id, n);
    if (this.failAccepted) throw new Error("the document is unavailable (test seam)");
    const before = this.acceptedNow(a);
    await this.gate(`accepted:${id}#${n}`);
    return before;
  }
  private acceptedCalls = new Map<string, number>();
  private failAccepted = false;
  /** Tests only: make accepted() fail, as an outage would. */
  async setFailAccepted(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.failAccepted = a.on;
  }
  private acceptedNow(a: { ids: { epoch: number; id: string }[] }): Result<string[]> {
    return attempt(() => {
      if (!this.exists() || this.get("deleted")) return [];
      this.ensureUpgraded();
      const epoch = this.head().epoch;
      return a.ids.filter((x) => x.epoch === epoch && this.known(x.id, epoch)).map((x) => `${x.epoch}:${x.id}`);
    });
  }

  /** What this object has accepted from a client: for settling a pin or an admission whose answer was lost. */
  async status(a: { client: string; admission?: string }): Promise<{ next_cseq: number; committed?: number; head: Head }> {
    if (!this.exists()) return { next_cseq: 1, head: { epoch: 0, seq: 0 } };
    this.ensureUpgraded();
    const c = this.one("SELECT next_cseq FROM clients WHERE epoch = ? AND client = ?", this.head().epoch, a.client);
    // (the current epoch's only, as fence's answer: 2b r4 §2.4)
    const r = a.admission ? this.one("SELECT seq FROM batches WHERE admission = ? AND epoch = ?", a.admission, this.head().epoch) : undefined;
    return { next_cseq: c ? Number(c.next_cseq) : 1, ...(r ? { committed: Number(r.seq) } : {}), head: this.head() };
  }

  /** How many patches the document has taken of each client in its epoch, at most TAKEN clients of them: said to the owner
   * with the refusal of a document synced in the clear (account.ts pull). */
  async takenOf(): Promise<Result<{ clients: [string, number][]; more?: true }>> {
    return attempt(() => this.taken());
  }
  private taken(): { clients: [string, number][]; more?: true } {
    if (!this.exists()) return { clients: [] };
    this.ensureUpgraded();
    const rows = this.sql.exec("SELECT client, next_cseq - COALESCE((SELECT MIN(first_cseq) FROM ranges r WHERE r.epoch = c.epoch AND r.client = c.client), 1) AS n FROM clients c WHERE epoch = ? AND next_cseq > 1 ORDER BY client LIMIT ?", this.head().epoch, TAKEN + 1).toArray() as Row[];
    return { clients: rows.slice(0, TAKEN).map((r) => [String(r.client), Number(r.n)] as [string, number]).filter(([, n]) => n > 0), ...(rows.length > TAKEN ? { more: true as const } : {}) };
  }

  /**
   * Raise `recv_floor` (r9 §5.1, CORR-SS2-4): durable, and it only rises.  A
   * collection at deadline `d` raises it to ≥ d in the transaction that fixes
   * its cutoff (§6.2, stage 2f), so `{recv < d}` can't grow after that.
   */
  async raiseRecvFloor(a: { floor: number }): Promise<Result<{ recv_floor: number }>> {
    this.ensureUpgraded();
    return attempt(() => this.ctx.storage.transactionSync(() => {
      if (!this.exists() || this.get("deleted")) throw new SyncError("unknown_doc", "no such document");
      if (!isNat(a.floor)) throw new SyncError("invalid", "recv_floor is a time in ms");
      const f = Math.max(Number(this.get("recv_floor") ?? 0), a.floor);
      this.set("recv_floor", f);
      return { recv_floor: f };
    }));
  }

  /** The head and the document's total bytes: for settling a batch's hold whose answer was lost (§6.1). */
  async info(): Promise<Totals & { exists: boolean }> {
    if (!this.exists()) return { head: { epoch: 0, seq: 0 }, total: 0, total_rev: 0, exists: false };
    // (never a total that isn't counted yet: a document from before §5.7 is counted first, CORR-SYNC13-1;
    // until it is, this throws busy, and the account keeps its hold and asks again)
    await this.ensureTotals();
    return { ...this.totals(), exists: true };
  }

  // ---- document sockets (§2, §5.1)

  private ownerAccount() {
    return this.accountOf(this.get("owner_hash")!);
  }
  /** The account object of `owner_hash` (a socket carries it, so its close needs no storage: CORR-43-R2-REV-A-1). */
  private accountOf(owner_hash: string) {
    const ns = this.env.SYNC_ACCOUNT!;
    return ns.get(ns.idFromName("acct:" + owner_hash));
  }
  // (tests only: the time the session check reads, fixed at an instant, so a write at exactly its session's end can be
  // asked about; every other clock of the write stays the real one)
  private sessionAt: number | null = null;
  async testSessionAt(a: { at: number | null }): Promise<void> {
    if (testMode(this.env)) this.sessionAt = a.at;
  }
  private sessionNow(now: number): number {
    return testMode(this.env) && this.sessionAt !== null ? this.sessionAt : now;
  }
  /** A forwarded session write's own check, inside its transaction (§2, S07): its session not fenced here (a revoke
   * fences every document the session forwarded to) and not past its end. */
  private sessionHeld(s: SessionIn | undefined, now: number): void {
    if (s && (now >= s.expires || this.fencedSession(s.hash))) throw new SyncError("forbidden", "this session was ended; the write was not committed");
  }
  private fencedSession(session: string): boolean {
    return this.one("SELECT 1 AS x FROM session_fences WHERE session_hash = ? AND expires > ?", session, Date.now()) !== undefined;
  }

  /**
   * The upgrade, from the Worker, which authenticated the session: the
   * ticket is redeemed once from the account object, then the session's
   * fence and the access list are checked and the socket accepted, with
   * no await between those checks and the accept (CORR-D81-7).
   */
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("upgrade required", { status: 426 });
    const account = req.headers.get("x-sync-account") ?? "";
    const session = req.headers.get("x-sync-session") ?? "";
    const nonce = new URL(req.url).searchParams.get("ticket") ?? "";
    const no = (status: number, error: string) => Response.json({ error }, { status });
    if (!this.exists() || this.get("deleted")) return no(404, "unknown_doc");
    // (the document this attach is for: made at `born`; redeem's await may outlast its deletion, or its deletion and a
    // new document of the same name (a new generation), CORR-43-REV-A-1)
    // (its incarnation, and its owner's account object, taken before the await: after it, the storage they come from
    // may be gone, CORR-43-R2-REV-A-1 and -2)
    const born = this.incarnation();
    const owner = this.ownerAccount();
    const r = await owner.redeem({ nonce, doc: this.get("doc")!, account, session });
    if ("error" in r) return no(403, r.error.code);
    // ---- from here to acceptWebSocket, nothing awaits
    if (!this.live(born)) {
      this.ctx.waitUntil(owner.lease({ socket: r.ok.socket, release: true }));
      return no(404, "unknown_doc");
    }
    // (after a fence overflow, only a ticket the account minted after it, past the skew margin, attaches: LIMIT-PR13-1)
    const fa = Number(this.get("fence_all_before") ?? 0);
    if (this.fencedSession(session) || (fa && !(r.ok.minted_at > fa + this.skewMs()))) {
      this.ctx.waitUntil(owner.lease({ socket: r.ok.socket, release: true }));
      return no(403, "forbidden");
    }
    const role = this.one("SELECT role FROM acl WHERE account = ?", account)?.role as string | undefined;
    if (!role || this.ctx.getWebSockets().length >= LIMITS.docSocketsPerDoc) {
      this.ctx.waitUntil(owner.lease({ socket: r.ok.socket, release: true }));
      return no(role ? 503 : 404, role ? "busy" : "unknown_doc");
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [`s:${session}`, `a:${account}`]);
    pair[1].serializeAttachment({ account, session, session_expires: r.ok.session_expires, device: r.ok.device, socket: r.ok.socket, role, checked: Date.now(), owner: this.get("owner_hash"), release: r.ok.release } satisfies SocketAtt);
    // (the socket's end: the alarm cleans it up then if it has gone quiet; never awaited before the answer)
    this.ctx.waitUntil(this.alarmBy(r.ok.session_expires));
    const n = this.ctx.getWebSockets().length;
    for (const ws of this.ctx.getWebSockets()) send(ws, { t: "watching", doc: this.get("doc"), n });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    let att = ws.deserializeAttachment() as SocketAtt;
    let req: unknown;
    try {
      // (the fence and the access list, on every message, before anything else)
      if (this.fencedSession(att.session)) return this.end(ws, "session ended");
      const role = this.one("SELECT role FROM acl WHERE account = ?", att.account)?.role as string | undefined;
      if (!role) return this.end(ws, "no access");
      const m = parseMessage(raw);
      req = m.req;
      // (at its stored end, or every RECHECK_MS of use: D1 again, and this message is its holder's activity)
      if (pastEnd(att.session_expires) || Date.now() - att.checked >= recheckMs(this.env, RECHECK_MS)) {
        if (!(await this.recheck(ws, att))) return;
        // (the attachment as the recheck left it: its session's end moved, and this message's forward carries the new one)
        att = ws.deserializeAttachment() as SocketAtt;
        // (deleted meanwhile: its sockets were closed, and this one is ended too, CORR-43-REV-A-1)
        if (!this.exists() || this.get("deleted")) return this.end(ws, "this document was deleted");
      }
      if (m.t === "presence") {
        fields(m, ["t", "state"], "presence");
        const text = JSON.stringify(m.state ?? null);
        // (in UTF-8 bytes; and coalesced per socket, the latest wins, at most PRESENCE_RATE a second, LIMIT-6D6-2)
        if (enc.encode(text).length > PRESENCE_BYTES) throw new SyncError("limit", "presence is small", { limit: "presence_bytes", max: PRESENCE_BYTES });
        this.presence(ws, att.device, m.state ?? null);
        return;
      }
      if (!isNat(req)) throw new SyncError("invalid", "req");
      if (m.t === "doc_claim" || m.t === "doc_fence") {
        // (r9 §5.8: on an rw document socket, decided by the account object as on its own socket, 2b-3)
        if (role !== "owner" && role !== "editor") throw new SyncError("forbidden", "this document is read-only for you");
        const c = m.t === "doc_claim" ? docCheck(() => checkDocClaim(m)) : docCheck(() => checkDocFence(m));
        if (c.doc !== this.get("doc")) throw new SyncError("invalid", "this socket is for another document");
        const n = this.inflight.get(ws) ?? 0;
        if (n >= LIMITS.inflight) throw new SyncError("busy", "too many requests unanswered");
        this.inflight.set(ws, n + 1);
        let r: Result<Record<string, unknown>>;
        try {
          r = await this.ownerAccount().socketDocCall({ account: att.account, session: att.session, device: att.device, release: releaseOf(att), message: { ...m, owner: this.get("owner_hash") } });
        } finally {
          this.inflight.set(ws, (this.inflight.get(ws) ?? 1) - 1);
        }
        if ("error" in r) throw new SyncError(r.error.code, r.error.message, r.error.detail);
        send(ws, { t: "ack", req, ...r.ok });
        return;
      }
      if (m.t === "batch") {
        if (role !== "owner" && role !== "editor") throw new SyncError("forbidden", "this document is read-only for you");
        fields(m, ["t", "req", "doc", "epoch", "expect_head", "patches", "body", "fgen"], "batch");
        if (m.doc !== this.get("doc")) throw new SyncError("invalid", "this socket is for another document");
        // (at most `inflight` unanswered on a socket, LIMIT-6D6-1)
        const n = this.inflight.get(ws) ?? 0;
        if (n >= LIMITS.inflight) throw new SyncError("busy", "too many requests unanswered");
        this.inflight.set(ws, n + 1);
        let r: Result<BatchOut>;
        try {
          // the account object decides it, as for a batch from its own socket: its rate limits, the
          // session not revoked, blobs pinned, then this object's batch(), and the head it records
          // itself (LIMIT-6D6-1, CORR-6D6-2, CORR-6D6-3)
          r = await this.ownerAccount().socketBatch({ account: att.account, session: att.session, expires: att.session_expires, device: att.device, release: releaseOf(att), batch: { owner: this.get("owner_hash"), ...Object.fromEntries(["doc", "epoch", "expect_head", "patches", "body", "fgen"].filter((k) => Object.prototype.hasOwnProperty.call(m, k)).map((k) => [k, m[k]])) } });
        } finally {
          this.inflight.set(ws, (this.inflight.get(ws) ?? 1) - 1);
        }
        if ("error" in r) throw new SyncError(r.error.code, r.error.message, r.error.detail);
        send(ws, { t: "ack", req, batch: ackBatch(r.ok) });
        // (the others are told only while the batch's epoch is still the current one, and its row is read from the
        // current epoch only: a clear during the forward retired it, and a retired body is no one's to see,
        // CORR-42-REV-A-1. Nothing awaits between this check, the read and the sends)
        // (nor once the document is deleted: its retained rows are no one's to see, CORR-43-REV-A-1)
        const gone = !this.exists() || !!this.get("deleted");
        const cur = gone ? -1 : this.head().epoch;
        if (!gone && r.ok.new > 0 && r.ok.seq !== undefined && r.ok.head.epoch === cur) {
          this.ensureUpgraded();
          const row = this.sql.exec("SELECT seq, author, writer, device, recv, envs, body, chain FROM batches WHERE seq = ? AND epoch = ?", r.ok.seq, cur).toArray()[0] as Row | undefined;
          if (row) {
            const live = { t: "batches", doc: m.doc, epoch: cur, items: [item(row)], more: false };
            for (const o of this.ctx.getWebSockets()) if (o !== ws) send(o, live);
          }
        }
        return;
      }
      throw new SyncError("invalid", "unknown message");
    } catch (e) {
      if (e instanceof SyncError && e.code === "limit" && e.detail?.limit === "message_bytes") return ws.close(1009, "message too large");
      // (a stale build's write on a document socket: pushed with no req, then 4426, as on the account socket (D-1))
      if (isStaleBuild(e)) return live(ws) ? wireRefuseStale(ws, { message: e.message, ...e.detail }) : undefined;
      const x = e instanceof SyncError ? { code: e.code, detail: { message: e.message, ...e.detail } } : { code: "busy", detail: { message: "try again" } };
      send(ws, { t: "error", ...(isNat(req) ? { req } : {}), ...x });
    }
  }

  private inflight = new WeakMap<WebSocket, number>();
  private presenceAt = new WeakMap<WebSocket, { last: number; pending?: unknown; timer?: ReturnType<typeof setTimeout> }>();
  /** Relay a socket's presence to the others: at most PRESENCE_RATE a second, the latest kept, never stored. */
  private presence(ws: WebSocket, device: string, state: unknown) {
    const now = Date.now();
    const p = this.presenceAt.get(ws) ?? { last: 0 };
    this.presenceAt.set(ws, p);
    const gap = 1000 / PRESENCE_RATE;
    const flush = (st: unknown) => {
      p.last = Date.now();
      p.pending = undefined;
      p.timer = undefined;
      // (a presence queued before the document was deleted isn't relayed after, CORR-43-REV-A-1)
      if (!this.exists() || this.get("deleted")) return;
      for (const o of this.ctx.getWebSockets()) if (o !== ws) send(o, { t: "presence", device, state: st });
    };
    if (now - p.last >= gap && !p.timer) return flush(state);
    p.pending = state;
    p.timer ??= setTimeout(() => flush(p.pending), Math.max(0, gap - (now - p.last)));
  }

  /** Every RECHECK_MS of use: the D1 session, and the socket's lease renewed (§2, LIMIT-D817-4). */
  private async recheck(ws: WebSocket, att: SocketAtt): Promise<boolean> {
    const owner = this.ownerAccount();
    const due = () => {
      ws.close(SESSION_CHECK_DUE, "session check due");
      return false;
    };
    const r = await sessionEnd(this.env, att.session, att.account, true);
    // (every decision on the clock after its await: a read, touch or lease that took long never lets a message through
    // past the end)
    if (r === "gone") {
      this.end(ws, "session ended");
      return false;
    }
    // (D1 unable to say: still before its stored end, the socket carries on; at it, it closes to connect again)
    if (r === "unknown") return pastEnd(att.session_expires, Date.now()) ? due() : true;
    if (pastEnd(r, Date.now())) return due();
    const l = await owner.lease({ socket: att.socket, session: att.session });
    // (tests only: the lease's answer held, to show the end is checked again after it)
    const hold = Number((this.env as { SYNC_TEST_LEASE_HOLD_MS?: string }).SYNC_TEST_LEASE_HOLD_MS);
    if (testMode(this.env) && hold > 0) await new Promise((res) => setTimeout(res, hold));
    if ("error" in l) {
      // (its lease only ran out while it was quiet, its session live just now: closed to connect again, never as revoked. Or
      // the document is no longer served (account.ts notPlain): the ticket it asks for then says so)
      if ((l.error.detail?.lapsed === true || l.error.code === "unknown_doc") && this.exists() && !this.get("deleted") && !this.fencedSession(att.session)) return due();
      this.end(ws, "this socket's lease ended");
      return false;
    }
    // (after the awaits: deleted (or gone) meanwhile, nothing more is read, CORR-43-R2-REV-A-1; then the fence again,
    // since a revoke may have landed meanwhile)
    if (!this.exists() || this.get("deleted")) {
      this.end(ws, "this document was deleted");
      return false;
    }
    if (this.fencedSession(att.session)) {
      this.end(ws, "session ended");
      return false;
    }
    const t = Date.now();
    if (pastEnd(r, t)) return due();
    ws.serializeAttachment({ ...att, checked: t, session_expires: r } satisfies SocketAtt);
    // (not awaited: the message is decided now, on this clock; the alarm follows)
    this.ctx.waitUntil(this.alarmBy(r));
    return true;
  }

  /** setAlarm, but never later than socketsDue (the earliest open socket's end, or a second from now for one already
   * past): every alarm this document sets goes by here */
  private setAlarmKeepingSockets(t: number): Promise<void> {
    return this.ctx.storage.setAlarm(Math.min(t, this.socketsDue() ?? Infinity));
  }
  /** The alarm no later than `t`, nor than socketsDue: a later alarm never postpones a socket's cleanup. */
  private async alarmBy(t: number): Promise<void> {
    const due = Math.min(t, this.socketsDue() ?? Infinity);
    const at = await this.ctx.storage.getAlarm();
    if (at === null || due < at) await this.ctx.storage.setAlarm(due);
  }
  /** When the alarm should next look at sockets: the earliest stored end of any open socket, exactly; an end already
   * past, a second from now; null with none.  (Cleanup only: the send and receive checks are the boundary, and the
   * alarm may run later than this) */
  private socketsDue(): number | null {
    let t: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      // (open sockets only: one already closing waits for its client, and never keeps the alarm firing)
      if (ws.readyState !== 1) continue;
      const e = (ws.deserializeAttachment() as SocketAtt | null)?.session_expires;
      if (typeof e === "number" && (t === null || e < t)) t = e;
    }
    // (a future end exactly; an end already past or now (not yet swept, or D1 couldn't say) is looked at again a second
    // later, never at once in a loop)
    if (t === null) return null;
    const now = Date.now();
    return t <= now ? now + 1000 : t;
  }
  /** Tests only: this document's sockets as the server sees them (its session's hash, its state, its stored end) */
  async testSockets(): Promise<{ session: string; readyState: number; end: number }[]> {
    if (!testMode(this.env)) return [];
    return this.ctx.getWebSockets().map((ws) => {
      const a = ws.deserializeAttachment() as SocketAtt | null;
      return { session: a?.session ?? "", readyState: ws.readyState, end: a?.session_expires ?? 0 };
    });
  }
  /**
   * The alarm's part for sockets: each one whose stored end has come is checked against D1 once (activity elsewhere
   * may have moved it); still live, it keeps the new end; gone, it closes as revoked; D1 unable to say, it closes to
   * connect again.  Never a touch: an alarm isn't anyone's activity.  Nor a recheck: the lease isn't renewed here, so
   * `checked` stays, and a message after a quiet time still meets recheck() and its lease.
   */
  private async sweepSockets(now: number): Promise<void> {
    // (tests only: the alarm held off sockets, to show the send and receive checks stand without it)
    if (testMode(this.env) && (this.env as { SYNC_TEST_NO_SWEEP?: string }).SYNC_TEST_NO_SWEEP === "1") return;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAtt | null;
      if (!att || !pastEnd(att.session_expires, Date.now())) continue;
      const r = await sessionEnd(this.env, att.session, att.account, false);
      const t = Date.now();
      if (r === "gone") this.end(ws, "session ended");
      else if (r === "unknown" || pastEnd(r, t)) ws.close(SESSION_CHECK_DUE, "session check due");
      else ws.serializeAttachment({ ...att, session_expires: r } satisfies SocketAtt);
    }
  }

  private end(ws: WebSocket, why: string) {
    // (revoked: told so only while the socket's stored end is ahead; past it, closed with nothing sent)
    const att = ws.deserializeAttachment() as SocketAtt | null;
    if (att && !pastEnd(att.session_expires)) wire(ws, { t: "revoked" });
    try {
      ws.close(4401, why);
    } catch {}
  }

  async webSocketClose(ws: WebSocket, code: number) {
    const att = ws.deserializeAttachment() as SocketAtt | null;
    // (the lease back to the owner's account object: named by the socket's own attachment, since a close may come after
    // the document's storage is gone; a socket attached before 2b-5 falls back to the storage, if any, CORR-43-R2-REV-A-1)
    const owner = att?.owner ?? (this.exists() ? this.get("owner_hash") : undefined);
    if (att?.socket && owner) this.ctx.waitUntil(this.accountOf(owner).lease({ socket: att.socket, release: true }).catch(() => {}));
    try {
      ws.close(code, "closed");
    } catch {}
  }

  /**
   * A revoked session (§2): recorded durably, then its sockets closed.  The
   * account object's revoke completes only once this has answered.
   */
  async fenceSession(a: { session: string; expires: number; keepOpen?: boolean }): Promise<void> {
    // (a deleted document's sockets are already closed, and it takes no new one: nothing to record)
    if (!this.exists() || this.get("deleted")) return;
    this.ensureUpgraded();
    // (at most fence_rows rows, in the fixed reserve, expired ones pruned first. Past that, fail closed (LIMIT-PR13-1,
    // auth's conditions): fence_all_before = now refuses every attach whose ticket the account minted before it (+ a
    // skew margin), and every socket is closed; it is kept a ticket's + a lease's life + the margin at least)
    const overflow = this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM session_fences WHERE expires < ?", Date.now());
      const now = Date.now();
      const fa = Number(this.get("fence_all_before") ?? 0);
      if (fa && now > fa + TICKET_LIFE_MS + LEASE_LIFE_MS + this.skewMs()) this.sql.exec("DELETE FROM meta WHERE k = 'fence_all_before'");
      const has = this.one("SELECT 1 AS x FROM session_fences WHERE session_hash = ?", a.session) !== undefined;
      if (!has && Number(this.one("SELECT COUNT(*) AS n FROM session_fences")!.n) >= this.fenceRowCap()) {
        this.set("fence_all_before", now);
        return true;
      }
      this.sql.exec("INSERT INTO session_fences (session_hash, expires) VALUES (?, ?) ON CONFLICT(session_hash) DO UPDATE SET expires = max(expires, excluded.expires)", a.session, a.expires);
      return false;
    });
    if (overflow) {
      for (const ws of this.ctx.getWebSockets()) this.end(ws, "session ended");
      return;
    }
    // (keepOpen, a test seam: the fence without its close, so the check on every message is what refuses)
    if (a.keepOpen && testMode(this.env)) return;
    for (const ws of this.ctx.getWebSockets(`s:${a.session}`)) this.end(ws, "session ended");
  }

  /**
   * Change an account's access (§7.9; from the owner's account object): in
   * the same request, the sockets of an account that lost access close, and
   * those whose role changed carry the new role.  The owner can't be removed.
   */
  async setAccess(a: { account: string; role: "editor" | "viewer" | null }): Promise<Result<null>> {
    return attempt(() => {
      if (!this.exists() || this.get("deleted")) throw new SyncError("unknown_doc", "no such document");
      if (a.account === this.get("owner_account")) throw new SyncError("forbidden", "the owner's access can't change");
      if (a.role === null) this.sql.exec("DELETE FROM acl WHERE account = ?", a.account);
      else this.sql.exec("INSERT INTO acl (account, role) VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET role = excluded.role", a.account, a.role);
      for (const ws of this.ctx.getWebSockets(`a:${a.account}`)) {
        if (a.role === null) this.end(ws, "no access");
        else ws.serializeAttachment({ ...(ws.deserializeAttachment() as SocketAtt), role: a.role } satisfies SocketAtt);
      }
      return null;
    });
  }

  /**
   * Delete this document (§7; 2b r4 §2.5, two-phase), from its owner's account object's purge, which marked its row
   * `deleting` first and asks again until the answer is `done`.  An expired call is refused before any storage access.
   * On an object with storage: it is marked deleted in one transaction (if it isn't yet), its sockets close, and the
   * alarm deletes its rows in pages (purgePage) and then its storage; the answer is `deleting`.  On an object with no
   * storage the answer is `done`, every time, so a lost answer's repeat is answered the same.  Its blobs are the
   * account's, which releases them by its own pins.
   */
  async purge(a: { expires: number }): Promise<Result<{ state: "deleting" | "done" }>> {
    if (!Number.isSafeInteger(a?.expires) || this.expiryNow() > a.expires) return { error: { code: "busy", message: "this call expired; send again" } };
    if (!this.hasStorage()) return { ok: { state: "done" } };
    if (this.hasTable("meta") && !this.get("deleted")) this.ctx.storage.transactionSync(() => this.set("deleted", Date.now()));
    for (const ws of this.ctx.getWebSockets()) this.end(ws, "this document was deleted");
    // (armed on every call, so a deletion an abort interrupted goes on whenever the account asks again)
    await this.setAlarmKeepingSockets(Date.now());
    return { ok: { state: "deleting" } };
  }
  /**
   * This document's incarnation: a random token its init writes, never repeated (CORR-43-R2-REV-A-2); a document made
   * before it gets one on its first attach.  Deleted and made again under the same name, it has another.
   */
  private incarnation(): string {
    const t = this.get("incarnation");
    if (t) return t;
    const n = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => this.set("incarnation", n));
    return n;
  }
  /** Whether this is still the live document of incarnation `born`: not deleted, not gone, not remade. */
  private live(born: string): boolean {
    return this.exists() && !this.get("deleted") && this.get("incarnation") === born;
  }
  /** Tests only: set `created` (a same-clock remake: the incarnation, not the clock, tells documents apart). */
  async testSetCreated(a: { created: number }): Promise<{ created: string | undefined; incarnation: string | undefined } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    this.ctx.storage.transactionSync(() => this.set("created", a.created));
    return { created: this.get("created"), incarnation: this.get("incarnation") };
  }
  /** Whether this object holds any storage of its own (the runtime's tables aside). */
  protected hasStorage(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' LIMIT 1") !== undefined;
  }
  /**
   * One page of a deleted document's deletion (2b r4 §2.5), in a transaction: up to RETIRE_ROWS rows, and RETIRE_BYTES
   * of batches, from every table and every epoch, by key, with no `releases` (the account releases by its own pins)
   * and no charges (nothing reads them any more).  True while any row remains; then the alarm deletes the storage.
   */
  protected purgePage(): boolean {
    return this.ctx.storage.transactionSync(() => {
      let n = 0, bytes = 0;
      for (const [t, key] of PURGE_TABLES) {
        if (n >= RETIRE_ROWS) break;
        if (!this.hasTable(t)) continue;
        const cols = key.split(", ");
        // (the variable-sized rows count their bytes against the page's RETIRE_BYTES: batches' envelopes and bodies,
        // ranges' ids, as #42's retire step does; the first row always goes, so a page always progresses,
        // LIMIT-43-REV-D-1)
        const sel = t === "batches"
          ? `SELECT seq, length(envs) + length(body) AS b FROM batches ORDER BY seq LIMIT ?`
          : t === "ranges"
            ? `SELECT rowid, length(ids) AS b FROM ranges LIMIT ?`
            : `SELECT ${key} FROM ${t} LIMIT ?`;
        for (const r of this.sql.exec(sel, RETIRE_ROWS - n).toArray() as Row[]) {
          if (t === "batches" || t === "ranges") {
            if (n > 0 && bytes + Number(r.b) > RETIRE_BYTES) return true;
            bytes += Number(r.b);
          }
          this.sql.exec(`DELETE FROM ${t} WHERE ${cols.map((c) => `${c} = ?`).join(" AND ")}`, ...cols.map((c) => r[c]));
          n++;
        }
      }
      return PURGE_TABLES.some(([t]) => this.hasTable(t) && this.one(`SELECT 1 AS x FROM ${t} LIMIT 1`) !== undefined);
    });
  }
  /** The rows a deleted document's pages have left to delete (the DEV purge canary's progress). */
  protected purgeRowsLeft(): number {
    return PURGE_TABLES.reduce((n, [t]) => n + (this.hasTable(t) ? Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n) : 0), 0);
  }
  /** Whether this object is a deleted document still being paged (the DEV purge canary). */
  protected purging(): boolean {
    return this.hasTable("meta") && !!this.get("deleted");
  }
  /** The alarm of a deleted document: its next page, or, once no row is left, its storage deleted. */
  private async purgeAlarm(): Promise<void> {
    let more: boolean;
    try {
      more = this.purgePage();
    } catch (e) {
      await this.setAlarmKeepingSockets(Date.now() + (testMode(this.env) ? 200 : 60_000));
      throw e;
    }
    if (more) {
      await this.setAlarmKeepingSockets(Date.now() + RETIRE_PAUSE_MS);
      return;
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** The alarm: hands released blobs back to the owner's account object until it acknowledges (§4.3). */
  /**
   * The alarm: a pending recount's pages (LIMIT-PR13-2); then released blobs
   * handed back to the owner's account object until it acknowledges (§4.3);
   * then any total the account hasn't heard (a release drain, or the end of a
   * recount: changes no answer carries) reported until it acknowledges
   * (CORR-SYNC13-2), ordered by total_rev so a late report is harmless.
   */
  /** Tests only: how many times this object's alarm has run since it started */
  private alarmRuns = 0;
  async testAlarmRuns(): Promise<number> {
    return testMode(this.env) ? this.alarmRuns : 0;
  }
  /** Tests only: the alarm as set now */
  async testAlarm(): Promise<number | null> {
    return testMode(this.env) ? this.ctx.storage.getAlarm() : null;
  }
  async alarm(): Promise<void> {
    this.alarmRuns++;
    // (sockets past their stored end first; and whatever the rest does, the alarm is then no later than socketsDue (the
    // next open socket's end, or a second from now for one already past), so nothing the document schedules later
    // postpones that cleanup; the send and receive checks, not the alarm, are the boundary)
    await this.sweepSockets(Date.now());
    try {
      await this.alarmWork();
    } finally {
      const s = this.socketsDue();
      if (s !== null) await this.alarmBy(s);
    }
  }
  private async alarmWork(): Promise<void> {
    // (a deleted document's alarm only deletes it, 2b r4 §2.5; held, by a test, it does nothing)
    if (this.hasTable("meta") && this.get("deleted")) return this.alarmHeld ? undefined : this.purgeAlarm();
    if (!this.exists()) return;
    // (a migration or recount still running answers its own busy, having re-armed the alarm: its next pages follow.
    // Anything else is unexpected (CORR-36-REV-A-1): the alarm is re-armed here, and the error rethrown, so the
    // pending work is never stranded on an idle document, and a failure to re-arm propagates too)
    try {
      this.ensureUpgraded();
      if (!this.counted()) await this.ensureTotals();
    } catch (e) {
      if (e instanceof SyncError && e.code === "busy") return;
      await this.setAlarmKeepingSockets(Date.now() + (testMode(this.env) ? 200 : 60_000));
      throw e;
    }
    // (a retired epoch's next deletion step, 2b r4 §2.4: only once the totals are counted, since it changes the counted
    // rows; its releases are handed back below, and the next step follows after RETIRE_PAUSE_MS)
    if (this.alarmHeld) return;
    let retiring = false;
    try {
      retiring = this.ctx.storage.transactionSync(() => this.retireStep());
    } catch (e) {
      await this.setAlarmKeepingSockets(Date.now() + (testMode(this.env) ? 200 : 60_000));
      throw e;
    }
    // (an account that failed keeps its own backoff; otherwise the next step is armed, unless something sooner is)
    if (!(await this.alarmAccount()) || !retiring) return;
    const at = await this.ctx.storage.getAlarm();
    if (at === null || at > Date.now() + RETIRE_PAUSE_MS) await this.setAlarmKeepingSockets(Date.now() + RETIRE_PAUSE_MS);
  }
  /** The alarm's calls to the owner's account object: released blobs, then any total it hasn't heard; false if one failed (re-armed after a backoff). */
  private async alarmAccount(): Promise<boolean> {
    const owner = this.get("owner_hash")!;
    const doc = this.get("doc")!;
    const account = this.env.SYNC_ACCOUNT!.get(this.env.SYNC_ACCOUNT!.idFromName("acct:" + owner));
    // (a checkpoint committed but not yet acknowledged keeps its pin: its releases row waits for the marker to clear,
    // BH-0 r9 §6.4)
    const mk = this.marker();
    const rows = (this.sql.exec("SELECT epoch, ref, sha256 FROM releases LIMIT 501").toArray() as Row[]).filter((r) => !(mk && Number(r.epoch) === mk.id.epoch && String(r.ref) === `snapshot:${mk.id.at_seq}` && String(r.sha256) === mk.id.sha256)).slice(0, 500);
    if (rows.length > 0) {
      try {
        await account.release({ doc, pins: rows.map((r) => ({ epoch: Number(r.epoch), ref: String(r.ref), sha256: String(r.sha256) })) });
        this.ctx.storage.transactionSync(() => {
          let gone = 0;
          for (const r of rows) {
            gone += this.sql.exec("DELETE FROM releases WHERE epoch = ? AND ref = ? AND sha256 = ?", r.epoch, r.ref, r.sha256).rowsWritten;
            // (a checkpoint's debt is acknowledged with its releases row: its bytes no longer counted)
            const sm = /^snapshot:(\d{1,16})$/.exec(String(r.ref));
            if (sm && this.hasTable("ck_debt") && this.sql.exec("DELETE FROM ck_debt WHERE epoch = ? AND at_seq = ? AND sha256 = ?", r.epoch, Number(sm[1]), r.sha256).rowsWritten > 0) this.addBytes(-this.releaseCharge());
          }
          if (gone > 0) {
            this.addBytes(-gone * this.releaseCharge());
            this.set("report_pending", 1);
          }
        });
        if (rows.length === 500) await this.setAlarmKeepingSockets(Date.now());
      } catch {
        await this.setAlarmKeepingSockets(Date.now() + 60_000);
        return false;
      }
    }
    if (this.get("report_pending")) {
      const t = this.totals();
      try {
        await account.noteTotal({ doc, head: t.head, total: t.total, total_rev: t.total_rev });
        // (only if nothing changed meanwhile: a newer change reports itself on the next run)
        this.ctx.storage.transactionSync(() => {
          if (this.totalRev() === t.total_rev) this.sql.exec("DELETE FROM meta WHERE k = 'report_pending'");
        });
        if (this.get("report_pending")) await this.setAlarmKeepingSockets(Date.now());
      } catch {
        await this.setAlarmKeepingSockets(Date.now() + 60_000);
        return false;
      }
    }
    return true;
  }
}
