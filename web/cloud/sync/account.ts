// SyncAccount: one account's sync state (web/cloud/design/sync-server.md §3).  Named
// idFromName("acct:" + account_hash).  Reached only from the Worker
// (server.ts), which has authenticated the session, and from the account's
// own document objects (doc.ts).
//
// This slice holds: the account socket (hibernation API, §5.1), its
// session rechecks and the allowlist (§2, §11); the index's ops, decided
// once each in dseq order (§3, §5.2); batches, whose blobs are pinned
// before the forward and settled after it (§4.3, §5.3); pulls and clears
// (§4.6); and revoke (§2).  Blob uploads, tickets and document sockets,
// grants and limits come in the next slices.

import { DurableObject } from "cloudflare:workers";
import {
  SyncError, LIMITS, RECHECK_MS, PIN_MS, VERSION, Bucket, checkBatch, checkHead, checkOp, checkSealedOp, isChainHead, isChainGeneration, accountHash, toB64, clientOf, type SealedOp, fields, has, isDevice, isDocId, isNat,
  parseMessage, PERSON_ONLY, attempt, attemptAsync, randomHex, same, TICKET_MS, LIMITS_TTL_MS, isSha, isKeyedAddress, isSealedSlice, checkRelease, NO_RELEASE, type Batch, type DocKind, type Head, type Result,
  type Release,
} from "../../sync-protocol/protocol.ts";
import { EMPTY_LOG, STEP, checkMarks, commonOf, nextDigest, type Mark } from "../../sync-protocol/marks.ts";
import { FloorCache, admitted, floorWire, floorResult, isStaleBuild, releaseOf } from "./floors.ts";
import { ackBatch, docCheck, patchRef, unwrap, type BatchOut, type ClaimOut, type FenceOut, type SessionIn, type SnapshotOut } from "./doc.ts";
import { MAX_CK_HOLDS, RESERVE_MS as CK_RESERVE_MS } from "./checkpoint.ts";
import { CLAIM_BOUNDS, DOC_CEILING, batchCharge, clientsCharge, docCaps, docCeiling, fieldsBytes, fixedCharge, snapshotCharge, snapshotsTableCharge, type DocCaps } from "./charge.ts";
import { PULL_FIELDS, checkDocClaim, checkDocFence, checkFgen, checkPullStart, checkSnapshot, checkUpto, type DocClaim, type DocFence, type Snapshot } from "../../sync-protocol/doc-protocol.ts";
import { agentOn, allowed, e2eOn, gate, gateOn, testMode, tieredOn, type Namespace, type SyncEnv } from "../../sync/env.ts";
import { NOT_YET, classStorage, emailListed, noPlanSource } from "./interim-plan.ts";
import { E2E, E2E_KEEP, E2EStore, e2eAccount, e2eAud, ended } from "../../sync/e2e-chain.ts";
import { sealedOpMessage } from "../../workspace/e2e/sealed-op.mjs";
import { e2eCore } from "../../workspace/e2e/core-ready.ts";
import { sha256b64, unb64, verifyStrict } from "../../workspace/e2e/core/sealed-prims.mjs";
import { AGENT, GRANT_ID, READS, SCOPED, VERBS, checkAgentName, checkScopes, inScope, makeToken, newGrantId, newSecret, secretHash, type Scope } from "../../sync/agent-token.ts";
import { TRASH, within } from "../../workspace/paths.ts";
import { reserved, scopeCheck } from "../../workspace/agent-scope.ts";
import { checkCall } from "../../workspace/agent-schema.ts";
import { IX, SCHEMA as IX_SCHEMA, IX_TABLES, Budget, BudgetStop, Entangled, applyOp, jobGet, jobNew, jobPut, jobStep } from "../../sync/entries.ts";
import { SyncIndex, reduce, type SyncEntry, type SyncOp } from "../../workspace/sync-reduce.ts";
import { TIERED, canonical, checkManifest, sha256Hex, type Manifest } from "./manifest.ts";
import { Sha256, type ShaState } from "../../sync/sha256.ts";
import { wire, wireRefuseStale, wireText } from "./wire.ts";
import { testPlan } from "./test-plan.ts";
import { MAX_PUT, sharingUsed, nowSeconds, seamPlan } from "../share/server.ts";
import { SESSION_CHECK_DUE, pastEnd, recheckMs, sessionEnd } from "./session-end.ts";

type Row = Record<string, ArrayBuffer | string | number | null>;

/** What a socket carries across hibernation (serializeAttachment). */
interface Attachment {
  account: string;
  session: string;
  /** the session's expiry, ms */
  expires: number;
  /** when the session was last checked against D1, ms */
  checked: number;
  device?: string;
  /** the release the page declared in hello (force-reload r7.2 §1), its exact pair; none: n 0 (census r3 §2) */
  release?: Release;
  /** this connection's handle (BH-0 r9 §5.3): random, made at hello, forwarded with its pulls, batches and checkpoints;
   * never a client field */
  conn?: string;
}
/** A checkpoint candidate's durable hold, the outbox of its settlement (BH-0 r9 §6.4): one a document */
const CK_HOLDS_DDL = "CREATE TABLE IF NOT EXISTS ck_holds (hold TEXT PRIMARY KEY, doc TEXT NOT NULL UNIQUE, epoch INTEGER NOT NULL, at_seq INTEGER NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, held INTEGER NOT NULL, cgen INTEGER, state TEXT NOT NULL, outcome TEXT, acked INTEGER NOT NULL DEFAULT 0, reserve_deadline INTEGER NOT NULL, expires INTEGER NOT NULL, due INTEGER NOT NULL, session TEXT NOT NULL, pin_gen INTEGER)";

/** The index's own references (e2e PR 5d): one row per address an accepted sealed op added, keyed by that op's seq, and
 * the seq of the op that released it once one has.  Apart from holdings.refs, which document pins and chunked files'
 * manifests raise too: a release must end a live add here, so no other kind of reference can be released as one. */
const INDEX_REFS = "CREATE TABLE IF NOT EXISTS index_refs (address TEXT NOT NULL, add_seq INTEGER NOT NULL, released_seq INTEGER, PRIMARY KEY (address, add_seq))";

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS devices (device TEXT PRIMARY KEY, name TEXT, created INTEGER, last_seen INTEGER, session_hash TEXT, next_dseq INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS ops (seq INTEGER PRIMARY KEY, device TEXT NOT NULL, dseq INTEGER NOT NULL, t INTEGER, by TEXT, op TEXT, path TEXT, \"to\" TEXT, kind TEXT, ref TEXT, fid TEXT, sha256 TEXT, size INTEGER, base TEXT, recv INTEGER, parent TEXT, env TEXT, head TEXT, adds TEXT, releases TEXT, chain_gen TEXT, signer TEXT, sig TEXT, env_sha256 TEXT, after_env TEXT, UNIQUE (device, dseq))",
  "CREATE TABLE IF NOT EXISTS refused (device TEXT NOT NULL, dseq INTEGER NOT NULL, code TEXT NOT NULL, PRIMARY KEY (device, dseq))",
  INDEX_REFS,
  "CREATE TABLE IF NOT EXISTS docs (doc TEXT PRIMARY KEY, kind TEXT NOT NULL, created INTEGER, bytes INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 1, head_seq INTEGER NOT NULL DEFAULT 0, deleted INTEGER, total_rev INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS holdings (sha256 TEXT PRIMARY KEY, key TEXT NOT NULL, size INTEGER NOT NULL, refs INTEGER NOT NULL DEFAULT 0, created INTEGER, ct_sha256 TEXT)",
  "CREATE INDEX IF NOT EXISTS holdings_key ON holdings (key)",
  "CREATE INDEX IF NOT EXISTS ops_fid ON ops (fid, seq)",
  // a pin (§4.3): its identity is the patch's own, (doc, epoch, client, cseq, id, sha256), so two
  // attempts at one cseq with different ids are two pins (CORR-321-1); `inflight` counts the forwards
  // that use it and haven't answered, and `lapse` is the latest pin_expires of any of them: after it,
  // none can commit, so the pin is decided by asking the document, never by one attempt's answer
  // (gen rises with every attempt, so an answer asked for before an attempt began never decides the pin, CORR-B8A-1)
  "CREATE TABLE IF NOT EXISTS pins (doc TEXT NOT NULL, epoch INTEGER NOT NULL, ref TEXT NOT NULL, sha256 TEXT NOT NULL, state TEXT NOT NULL, inflight INTEGER NOT NULL DEFAULT 0, lapse INTEGER, gen INTEGER NOT NULL DEFAULT 0, retry_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (doc, epoch, ref, sha256))",
  "CREATE INDEX IF NOT EXISTS pins_pending ON pins (lapse) WHERE state = 'pending'",
  "CREATE TABLE IF NOT EXISTS revoked_sessions (session_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
  // calls to a document that may still commit: until each answers or lapses, a purge waits (CORR-5E2-1)
  "CREATE TABLE IF NOT EXISTS forwards (id TEXT PRIMARY KEY, doc TEXT NOT NULL, expires INTEGER NOT NULL)",
  // document sockets (§2): a ticket is used once; ticket_docs says which documents a revoke must
  // fence; a socket's slot is a lease that ends by itself if its close is never reported
  "CREATE TABLE IF NOT EXISTS tickets (nonce TEXT PRIMARY KEY, session_hash TEXT NOT NULL, device TEXT NOT NULL, doc TEXT NOT NULL, expires INTEGER NOT NULL, release TEXT)",
  "CREATE TABLE IF NOT EXISTS ticket_docs (session_hash TEXT NOT NULL, doc TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (session_hash, doc))",
  "CREATE TABLE IF NOT EXISTS doc_sockets (socket TEXT PRIMARY KEY, doc TEXT NOT NULL, session_hash TEXT NOT NULL, expires INTEGER NOT NULL)",
  // (each retried item keeps its own retry time and tries, so an outage backs off per item, CORR-B8A-2)
  "CREATE TABLE IF NOT EXISTS fences_due (session_hash TEXT NOT NULL, doc TEXT NOT NULL, expires INTEGER NOT NULL, retry_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (session_hash, doc))",
  "CREATE TABLE IF NOT EXISTS outbox (key TEXT PRIMARY KEY, created INTEGER, retry_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, bytes INTEGER)",
  "CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, key TEXT NOT NULL, expires INTEGER NOT NULL, ct_sha256 TEXT)",
  "CREATE INDEX IF NOT EXISTS reservations_key ON reservations (key)",
  // (finalized uploads, a day: a finalize answered again gives the same answer, CORR-796-2)
  "CREATE TABLE IF NOT EXISTS finalized (id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS reads (day INTEGER NOT NULL, who TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (day, who))",
  // a batch's bytes, held against the claim from its admission until its document answers; a lost
  // answer's hold stays until its attempt can no longer commit, then the document's total replaces it (§6.1)
  "CREATE TABLE IF NOT EXISTS batch_holds (id TEXT PRIMARY KEY, doc TEXT NOT NULL, bytes INTEGER NOT NULL, due INTEGER NOT NULL)",
];

/** The index log's entries as a page gives them, but a sealed op's envelope */
const LOG_COLUMNS = 'seq, device, dseq, t, by, op, path, "to", kind, ref, fid, sha256, size, base, parent, head, adds, releases, chain_gen, signer, sig';
/** The log's digest after every STEP entries (marks.ts), computed from the log when a hello first needs it */
const LOG_DIGESTS = "CREATE TABLE IF NOT EXISTS log_digests (seq INTEGER PRIMARY KEY, digest TEXT NOT NULL)";
/** How many entries one hello may add to them: a log from before them is caught up over a few connections */
const DIGEST_CATCH_UP = 16_384;
/** An entry as a page gives it: its empty columns left out, a sealed op's references as the lists they were sent as */
function shownEntry(r: Row): Record<string, unknown> {
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));
  for (const k of ["adds", "releases"]) if (typeof o[k] === "string") o[k] = JSON.parse(o[k] as string);
  return o;
}

/** The least time between two purge steps of one account when a step stops at a full page (§6.2). */
const PURGE_PACE_MS = 250;
/** `versions`: at most this many listed, from at most this many of the file's newest ops. */
const VERSIONS_LIST = 100;
const VERSIONS_SCAN = 2000;

/** Open batch holds an account may have at once (LIMIT-97A-2): as many as the live batches a document keeps. */
const MAX_HOLDS = LIMITS.liveBatches;

/**
 * The interim plan for `account` (not DEV): on SYNC_EMAILS, DEV's fixed plan; on an active class's list
 * (sagebrush#4142), the same plan at the class's storage per student; on both, the larger storage.  Either source
 * listing the account grants it, even while the other can't say; "not" only when both say not; else "unknown" (D1
 * can't say), and the caller grants nothing new.  Registered or not, an account gets the same answer (emailLimits, planOf).
 */
async function interimPlan(env: SyncEnv, account: string): Promise<{ plan: Limits } | "not" | "unknown"> {
  const [r, cs] = await Promise.all([emailListed(env, account), classStorage(env, account)]);
  if (r === "listed" || typeof cs === "number") return { plan: { ...DEV_LIMITS, storage_bytes: Math.max(r === "listed" ? DEV_LIMITS.storage_bytes : 0, typeof cs === "number" ? cs : 0) } };
  return r === "not" && cs === null ? "not" : "unknown";
}

/** An account's limits, its plan (web/cloud/design/sync-server.md §6), as this service reads them. */
/** (one storage_bytes for sharing and sync together, §6.1: sync has no storage limit of its own) */
/** A held blob's identity: its address, its stored bytes' SHA-256 and its size (e2e PR 3a). */
/** A sealed op's answer: decided (accepted, with the hash of the envelope the log holds; or refused), or undecided. */
export type SealedAck = { dseq: number; seq: number; env_sha256?: string } | { dseq: number; code: string } | { dseq: number; undecided: true };
export type Held = { address: string; ct_sha256: string; size: number };
/** The membership limits a refusal can name, and for each, the least larger membership CoCalc offers (null: none). */
export type MembershipLimit = "storage_bytes" | "max_file_bytes";
export type Upgrade = Partial<Record<MembershipLimit, { tier: string; value: number } | null>>;
export interface Limits { storage_bytes: number; max_file_bytes: number; sync: { enabled: boolean; version_bytes: number; read_bytes_per_day: number; retention_days?: number; doc_fence_rows?: number; snapshots_kept?: number; claims_unused?: number; verify_bytes_per_day?: number }; issued?: number; tier?: string; upgrade?: Upgrade }
/** Dev deployments (SHARE_DEV=1): small, fixed limits (DEV_LIMITS, below). */
/** The plan sources this code stores (limits_source); a stored plan marked with any other is a retired source's. */
const LIVE_SOURCES = new Set(["test", "email", "local", "plan"]);
/** After no source could say an account's plan, how long before it's asked again (LIMIT-SYNC-STATUS-1). */
const PLAN_RETRY_MS = 5000;
/** the interim list's plan: asked again when older than this, and dropped when unconfirmed for longer than the TTL */
const EMAIL_RECHECK_MS = 60_000;
const EMAIL_PLAN_TTL_MS = 15 * 60_000;
// (4 GiB as 4 * 2 ** 30: `4 << 30` is a 32-bit shift, 0, which gave every read a zero budget; found by the DEV E2E's
// dry run)
const DEV_LIMITS: Limits = { tier: "Dev", upgrade: { storage_bytes: null, max_file_bytes: null }, storage_bytes: 1 << 30, max_file_bytes: MAX_PUT, sync: { enabled: true, version_bytes: 256 << 20, read_bytes_per_day: 4 * 2 ** 30 } };
/** How long an upload may take before its reservation is reaped (§5.4). */
const UPLOAD_RESERVE_MS = 3600_000;
/** Keys knownKeys checks in one statement (LIMIT-268-2). */
const KNOWN_CHUNK = 100;
/** Tickets issued a minute, per session and per account (LIMIT-6D6-3). */
const TICKETS_PER_MINUTE_SESSION = 60;
const TICKETS_PER_MINUTE_ACCOUNT = 240;
/** Fences a revoke sends before it answers; the rest go from the alarm, paged (LIMIT-6D6-4). */
const FENCES_AT_ONCE = 100;
/** A document socket's lease (§2, LIMIT-D817-4): renewed at each recheck while the socket is used. */
const LEASE_MS = 15 * 60_000;
/** An unused holding is dropped a day after its upload (§3). */
const IDLE_HOLDING_MS = 86400_000;
/** index_changed's window (§5.2, plan-sync-index-changed r1): at most one flush of notices per account object in it. */
const NOTIFY_MS = 250;

export { SESSION_CHECK_DUE } from "./session-end.ts";
/**
 * Every message to a socket goes by wire.ts (INV-A7), and only while the socket's session is, as far as this socket
 * knows, live: at or after its stored end nothing is sent, and the socket is closed (SESSION_CHECK_DUE) at once,
 * whatever sent it (its own request's answer, a notice another device caused, a broadcast).  The alarm only cleans up
 * sockets that go quiet; this is the boundary.
 */
const send = (ws: WebSocket, v: unknown) => {
  if (live(ws)) wire(ws, v);
};
/** Whether a socket's session is live as far as it knows; past its stored end, the socket is closed (SESSION_CHECK_DUE)
 * and false: every message to a socket asks this first, whichever wire.ts call sends it. */
const live = (ws: WebSocket): boolean => {
  const att = ws.deserializeAttachment() as Attachment | null;
  if (att && !pastEnd(att.expires)) return true;
  try {
    ws.close(SESSION_CHECK_DUE, "session check due");
  } catch {}
  return false;
};
const refusal = (e: unknown) =>
  e instanceof SyncError ? { code: e.code, detail: { message: e.message, ...e.detail } } : { code: "busy" as const, detail: { message: "try again" } };

/** A bound of the agents' index past (LIMITS ruling (2)): the index fails, with this reason. */
class IndexBound extends Error {
  constructor(readonly reason: "entries" | "gone" | "folder") {
    super(reason);
  }
}

export class SyncAccount extends DurableObject<SyncEnv> {
  private sql: SqlStorage;
  private batches = new Bucket(LIMITS.batchBurst, LIMITS.batchRate);
  /** claims, rate-limited like batches (r9 §5.8), beside the document's own 8 a minute per writer */
  private claims = new Bucket(LIMITS.batchBurst, LIMITS.batchRate);
  /** each (document, writer)'s last fence: at most CLAIM_BOUNDS.fencesPerSecond (r9 §5.8) */
  private fences = new Map<string, number>();
  private opsRate = new Bucket(LIMITS.opsPerMinute, LIMITS.opsPerMinute / 60);
  private urls = new Bucket(LIMITS.urlsPerMinute, LIMITS.urlsPerMinute / 60);
  private e2eAppends = new Bucket(E2E.appendsPerMinute, E2E.appendsPerMinute / 60);
  private e2eMail = new Bucket(E2E.mailPerMinute, E2E.mailPerMinute / 60);
  private e2eResets = new Bucket(E2E.resetsPerMinute, E2E.resetsPerMinute / 60);
  private e2eResetWork = new Bucket(E2E.resetWorkPerMinute, E2E.resetWorkPerMinute / 60);
  private e2eVolumeKeyPuts = new Bucket(E2E.volumeKeyPutsPerMinute, E2E.volumeKeyPutsPerMinute / 60);
  private e2eCloudProofs = new Bucket(E2E.cloudProofsPerMinute, E2E.cloudProofsPerMinute / 60);
  private e2eStore: E2EStore | null = null;
  /** tests only: the E2E clock (the rate buckets' and the mailbox's), shifted (ms) or frozen at a moment; and the next E2E
   * write's transaction made to fail after its writes */
  private e2eShift = 0;
  private e2eFrozen: number | null = null;
  private e2eFailCommit = false;
  private e2eHold = 0;
  private ticketsAll = new Bucket(TICKETS_PER_MINUTE_ACCOUNT, TICKETS_PER_MINUTE_ACCOUNT / 60);
  private ticketsBySession = new Map<string, Bucket>();
  private ticketBucket(session: string): Bucket {
    let b = this.ticketsBySession.get(session);
    if (!b) {
      if (this.ticketsBySession.size >= 1000) this.ticketsBySession.delete(this.ticketsBySession.keys().next().value!);
      b = new Bucket(TICKETS_PER_MINUTE_SESSION, TICKETS_PER_MINUTE_SESSION / 60);
      this.ticketsBySession.set(session, b);
    }
    return b;
  }
  private inflight = new WeakMap<WebSocket, number>();
  // (index_changed, plan-sync-index-changed r1: each socket's known head of the index log, in this instance's memory
  // only; an absent entry (a socket from before a hibernation, or one that has said nothing) knows nothing, so it is
  // told; at most LIMITS.accountSockets entries, each deleted when its socket closes.  The last flush's time, and at
  // most one timer, for the end of the window)
  private known = new Map<WebSocket, number>();
  private notifiedAt = 0;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  /** The alarm as last set (read at start): so it can be set earlier without an await (CORR-321-3). */
  private alarmAt: number | null = null;
  /** Alarms run since this object started (tests: an outage mustn't loop). */
  private alarms = 0;
  /** Have the alarm fire by `t`: never later than one already set, and without awaiting. */
  private wakeBy(t: number) {
    const now = Date.now();
    // (an alarm already due but not yet run stays due: setting a later one would replace it, and what it was for would
    // wait until then, as an agent's access-log row, due in 90 days, could once postpone a due step by that much)
    if (this.alarmAt !== null && this.alarmAt <= now) t = Math.min(t, this.alarmAt);
    if (this.alarmAt === null || this.alarmAt < now || t < this.alarmAt) {
      this.alarmAt = Math.max(now + 1, t);
      this.ctx.storage.setAlarm(this.alarmAt);
    }
  }

  constructor(ctx: DurableObjectState, env: SyncEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // (after a restart: whatever the stored state still needs, the alarm is armed for, CORR-321-3)
    ctx.blockConcurrencyWhile(async () => {
      // (an object made before an op column existed gains it: §3's `parent`, Oct 20)
      if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ops'") && !this.sql.exec("PRAGMA table_info(ops)").toArray().some((c) => (c as Row).name === "parent")) {
        this.sql.exec("ALTER TABLE ops ADD COLUMN parent TEXT");
      }
      // (an object made before a ticket carried its socket's release gains the column: NULL is no release, n 0)
      if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'tickets'") && !this.sql.exec("PRAGMA table_info(tickets)").toArray().some((c) => (c as Row).name === "release")) {
        this.sql.exec("ALTER TABLE tickets ADD COLUMN release TEXT");
      }
      // (an object made before sealed ops gains their columns, e2e PR 5b: the envelope (base64), the key chain's head and
      // generation it was sealed under, the blob references it adds and releases (JSON lists), the E2E device that signed
      // it and the signature (every signed value, as received, so a device that pulls can verify it again), and the
      // envelope's hash its ack names; a plaintext op has them NULL.  And the envelope it follows, "" for its device's first:
      // NULL in one of the first signed form)
      if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ops'")) {
        const have = new Set(this.sql.exec("PRAGMA table_info(ops)").toArray().map((c) => String((c as Row).name)));
        for (const c of ["env", "head", "adds", "releases", "chain_gen", "signer", "sig", "env_sha256", "after_env"]) if (!have.has(c)) this.sql.exec(`ALTER TABLE ops ADD COLUMN ${c} TEXT`);
        // (and the index's references, e2e PR 5d: no sealed op was accepted before it, so it starts empty)
        this.sql.exec(INDEX_REFS);
      }
      // (an object made before blobs had a ciphertext hash gains the column: e2e PR 3a; its old rows keep NULL, read as
      // ct = the address they were checked against, and every new row has one)
      for (const t of ["holdings", "reservations"]) {
        if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t) && !this.sql.exec(`PRAGMA table_info(${t})`).toArray().some((c) => (c as Row).name === "ct_sha256")) {
          this.sql.exec(`ALTER TABLE ${t} ADD COLUMN ct_sha256 TEXT`);
        }
      }
      this.alarmAt = await ctx.storage.getAlarm();
      if (testMode(env)) await this.testKept();
      // (a stored DEV test plan whose guard no longer holds, after a deploy changed the bindings: dropped, CORR-CLOUD26-1)
      if (this.exists()) this.revokeTestPlan();
      if (this.hasMeta()) this.arm();
    });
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
  /** Whether this object has a meta table at all: an account, or a purge's tombstone. */
  private hasMeta(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'meta'") !== undefined;
  }
  /** Whether sync was turned on here: a refused request never makes tables (§2). */
  private exists(): boolean {
    return this.hasMeta() && this.get("account_id") !== undefined;
  }
  /** Whether CoCalc deleted this account: for good, whatever is stored (CORR-B92-1). */
  private deleted(): boolean {
    return this.hasMeta() && this.get("deleted") !== undefined;
  }
  /** The highest generation this object has deleted (0: none). */
  private retired(): number {
    return this.hasMeta() ? Number(this.get("retired") ?? 0) : 0;
  }
  private state(): string {
    return this.get("state") ?? "active";
  }

  /**
   * Turn sync on for this account, from a session: the only way this object
   * gets storage.  This object alone decides the account's lifecycle (CORR-02C-1):
   * it holds the generation, the state and the highest generation it has
   * retired, and every enable and purge is one transaction here.  D1 is an
   * index, written afterwards and only as this object's answer says.
   *
   * From nothing (or a tombstone), the next generation is retired + 1, and the
   * account is `registering`: it takes no request until the Worker has
   * recorded that generation in D1 (the inventory finds an account's objects
   * by its row, CORR-00F-1) and confirmed it.  An account registering or on
   * answers its own generation; one being deleted refuses until it's done.
   *
   * The plan comes first: enable never answers for an account whose plan
   * can't be had (`busy`, "this account's plan can't be checked right now"), and never turns
   * sync on for a plan without it (`forbidden`, "sync isn't available for
   * this account").  An account already on answers with the state its plan
   * gives it: `readonly` once the plan has no sync (§6.2).
   */
  /** enable's refusal when no plan is known: the plan source unable to answer (busy, try again), or, with no plan source
   * but the interim list, plainly not available (never "can't be checked right now") */
  private noPlan(): SyncError {
    return noPlanSource(this.env) ? new SyncError("forbidden", NOT_YET) : new SyncError("busy", "this account's plan can't be checked right now; try again", { retry_after: PLAN_RETRY_MS });
  }
  async enable(a: { account: string; hash: string }): Promise<Result<{ state: string; generation: number }>> {
    // (before the transaction, which can't await: an account already here refreshes its own limits,
    // which also applies them; a new one only asks, storing nothing until it registers.  Everything is
    // checked again in the transaction, after the await)
    let plan: Limits | null = null;
    if (allowed(this.env, a.account) && !this.deleted()) {
      // (with no plan source but the interim list, an account here asks the list every time: enable and status are
      // where a removed or changed address must show at once; writes ask it at most every EMAIL_RECHECK_MS)
      const own = this.exists() && this.get("account_id") === a.account;
      const nps = noPlanSource(this.env);
      plan = own ? await (nps ? this.emailLimits(a.account, true) : this.limits()).catch(() => null) : await (nps ? this.planOf(a.account) : this.sharedPlan(a.account, false)).catch(() => null);
    }
    return attempt(() => this.ctx.storage.transactionSync(() => {
      if (!allowed(this.env, a.account)) throw new SyncError("forbidden", noPlanSource(this.env) ? NOT_YET : "sync isn't enabled for this account");
      this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
      if (this.deleted()) throw new SyncError("forbidden", "this account was deleted");
      const had = this.get("account_id");
      if (had !== undefined) {
        if (had !== a.account) throw new SyncError("forbidden", "not this account");
        if (this.state() === "deleting") throw new SyncError("deleting", "this account's synced data is still being deleted");
        if (!this.get("limits")) throw this.noPlan();
        return { state: this.state(), generation: Number(this.get("generation")) };
      }
      if (!plan) throw this.noPlan();
      if (!plan.sync.enabled) throw new SyncError("forbidden", "sync isn't available for this account");
      const generation = Number(this.get("retired") ?? 0) + 1;
      for (const s of SCHEMA) this.sql.exec(s);
      this.set("account_id", a.account);
      this.set("account_hash", a.hash);
      this.set("generation", generation);
      this.set("created", Date.now());
      this.set("state", "registering");
      // (the plan just checked is the one kept: a second enable meanwhile, and the confirm, find it)
      // (DEV's fixed plan is stored as from the test list, so it lasts only while that holds: revokeTestPlan)
      this.storeLimits(plan, plan.issued ?? Date.now(), Date.now(), testPlan(this.env, a.account) ? "test" : noPlanSource(this.env) ? "email" : "plan");
      this.set("limits_fetched", Date.now());
      return { state: "registering", generation };
    }));
  }

  /**
   * The page's question (GET /api/sync/v1/status): whether this account may
   * turn sync on, or how it is now.  It writes nothing, here or anywhere: an
   * account never synced is answered from its plan, asked and stored
   * nowhere (a plan given is kept in memory for a minute, so a page that
   * asks often doesn't ask the plan source as often); an account on answers its
   * state and generation.
   *   - `available: false`: `reason` is "plan_has_no_sync", "plan_unavailable"
   *     (the plan can't be checked now; MIT core's server says "cocalc_unreachable")
   *     or "deleted" (the account was deleted, by CoCalc's former signed purge);
   *   - `state`: "off" (never on, or its data deleted), "registering", "active",
   *     "readonly" or "deleting".
   * With every answer, for the page's storage line (the status-limit plan r2): `limit_bytes`, the plan's
   * storage_bytes (the one sharing + sync budget, §6.1), null when no plan is known; and `sync_settled`, sync's
   * settled bytes (files and their live upload reservations, and documents; never a batch in flight, the claim
   * or the caps), which the Worker adds to sharing's and never passes on.  Computing these two reads only what
   * is stored, or the plan this answer already asked for: no fetch or write of its own.
   */
  async status(a: { account: string }): Promise<{ available: boolean; reason?: string; message?: string; state: string; generation?: number; retry_after?: number; limit_bytes: number | null; sync_settled: number }> {
    const none = { limit_bytes: null, sync_settled: 0 };
    const nps = noPlanSource(this.env);
    if (!allowed(this.env, a.account)) return { available: false, reason: "not_allowlisted", state: "off", ...(nps ? { message: NOT_YET } : {}), ...none };
    if (this.deleted()) return { available: false, reason: "deleted", state: "off", ...none };
    if (this.exists() && this.get("account_id") === a.account) {
      // (no plan stored, as after a test plan's revocation: available only once the plan source gives one; normally a plan is kept.
      // With no plan source but the interim list, the list is asked every time (limits() rate-limits it): an address
      // gone from it, or no longer verified, ends the plan here as well as at the next write)
      // (a plan stored from a source that no longer exists is no plan: the current source's is read now, legacyPlan)
      const relegacy = this.dropLegacyPlan();
      if ((nps || relegacy || !this.get("limits")) && !(await (nps ? this.emailLimits(a.account, true) : this.limits()).catch(() => null)))
        return nps
          ? { available: false, reason: "plan_has_no_sync", message: NOT_YET, state: this.state(), generation: Number(this.get("generation")), ...none }
          : { available: false, reason: "plan_unavailable", state: this.state(), generation: Number(this.get("generation")), retry_after: PLAN_RETRY_MS, ...none };
      // (the plan as stored now: limitsNow, through the test plan's revocation, CORR-CLOUD26-1)
      const l = this.limitsNow();
      return { available: true, state: this.state(), generation: Number(this.get("generation")), limit_bytes: l ? l.storage_bytes : null, sync_settled: l ? this.used() + this.docsBytesRead() + this.outboxBytesRead() : 0 };
    }
    // (with no plan source but the interim list, neither the remembered plan nor the remembered failure: every status
    // asks the list again, so an address removed, no longer verified or newly listed shows at once, as for an account
    // already here)
    const plan = nps ? await this.planOf(a.account).catch(() => null) : await this.sharedPlan(a.account, true);
    if (!plan && nps) return { available: false, reason: "plan_has_no_sync", message: NOT_YET, state: "off", ...none };
    if (!plan) return { available: false, reason: "plan_unavailable", state: "off", retry_after: PLAN_RETRY_MS, ...none };
    if (!plan.sync.enabled) return { available: false, reason: "plan_has_no_sync", state: "off", limit_bytes: plan.storage_bytes, sync_settled: 0 };
    return { available: true, state: "off", limit_bytes: plan.storage_bytes, sync_settled: 0 };
  }

  // ---- the plan for an account not registered here (enable, status), stored nowhere: one lookup at
  // a time in this object, whoever asks, and none again for PLAN_RETRY_MS after none could be had;
  // a plan it gave is remembered a minute, for status only (LIMIT-SYNC-STATUS-1)
  private planSeen?: { account: string; at: number; plan: Limits };
  private planFetch?: { account: string; p: Promise<Limits | null> };
  private planFailed?: { account: string; until: number };
  private planAsks = 0;
  private planTime: number | null = null;
  private planLookups = 0;
  /** Tests only: set the shared lookup clock and return the number of requests to the plan source. */
  async testPlanClock(a: { now: number | null }): Promise<number> {
    if (!testMode(this.env)) return 0;
    this.planTime = a.now;
    return this.planLookups;
  }
  private sharedPlan(account: string, remembered: boolean): Promise<Limits | null> {
    const now = this.planTime ?? Date.now();
    const test = testMode(this.env);
    // (tests only: how many asks have arrived here, so a test can wait for them all rather than for a time)
    if (test) this.planAsks++;
    if (remembered && this.planSeen?.account === account && now - this.planSeen.at <= (test ? 1000 : 60_000)) return Promise.resolve(this.planSeen.plan);
    if (this.planFetch?.account === account) return this.planFetch.p;
    if (this.planFailed?.account === account && now < this.planFailed.until) return Promise.resolve(null);
    if (test) this.planLookups++;
    const p: Promise<Limits | null> = this.planOf(account)
      .then((plan) => {
        const at = this.planTime ?? Date.now();
        if (plan) this.planSeen = { account, at, plan };
        else this.planFailed = { account, until: at + (test ? 500 : PLAN_RETRY_MS) };
        return plan;
      })
      .finally(() => {
        if (this.planFetch?.p === p) this.planFetch = undefined;
      });
    this.planFetch = { account, p };
    return p;
  }

  /**
   * The Worker's word that D1 records `generation`, active: a registering
   * account of that generation is on.  Any other answer changes nothing; a
   * generation this object has retired says so (`retired`), and the Worker
   * then marks that generation's row purged, as no storage will hold it again.
   */
  async confirm(a: { account: string; generation: number }): Promise<Result<{ state: string; generation: number }>> {
    // the plan first, before any write is admitted: a plan without sync makes it read-only from the
    // start (CORR-445-2); no plan to be had, the plan is fetched again before the first write that needs it
    if (this.exists() && this.get("account_id") === a.account && allowed(this.env, a.account)) await this.limits().catch(() => null);
    return attempt(() => {
      if (!allowed(this.env, a.account)) throw new SyncError("forbidden", "sync isn't enabled for this account");
      if (!Number.isSafeInteger(a.generation) || a.generation < 1) throw new SyncError("invalid", "generation");
      if (a.generation <= this.retired() || (this.deleted() && !this.exists())) throw new SyncError("forbidden", "this registration's synced data was deleted; turn sync on again", { retired: this.retired() });
      if (!this.exists() || this.get("account_id") !== a.account || Number(this.get("generation")) !== a.generation) throw new SyncError("conflict", "another registration holds this account's storage; try again");
      if (this.state() === "deleting") throw new SyncError("deleting", "this account's synced data is still being deleted");
      if (this.state() === "registering") this.set("state", this.get("readonly_since") === undefined ? "active" : "readonly");
      return { state: this.state(), generation: a.generation };
    });
  }

  /** The checks every request makes first: this account, sync on, allowed (§2, §11). */
  private admit(account: string, write: boolean) {
    if (!this.exists() || this.get("account_id") !== account) throw new SyncError("forbidden", "turn on sync first");
    if (!allowed(this.env, account)) throw new SyncError("forbidden", "sync isn't enabled for this account");
    const st = this.state();
    // (not yet in D1: nothing is taken until the Worker confirms the registration, CORR-00F-1)
    if (st === "registering") throw new SyncError("forbidden", "turn on sync first");
    if (st === "deleting") throw new SyncError("deleting", "this account's synced data is being deleted");
    if (write && st === "readonly") throw new SyncError("readonly", "sync is read-only for this account");
  }

  // ---- the account socket (§5.1)

  /** The upgrade, from the Worker, which authenticated the session and checked Origin. */
  async fetch(req: Request): Promise<Response> {
    const account = req.headers.get("x-sync-account") ?? "";
    const session = req.headers.get("x-sync-session") ?? "";
    const expires = Number(req.headers.get("x-sync-expires"));
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("upgrade required", { status: 426 });
    try {
      this.admit(account, false);
      if (this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", session)) throw new SyncError("forbidden", "this session was ended");
    } catch (e) {
      return Response.json({ error: refusal(e).code }, { status: 403 });
    }
    // (at most accountSockets: the oldest is closed)
    const open = this.ctx.getWebSockets();
    if (open.length >= LIMITS.accountSockets) open[0].close(4408, "too many sockets for this account");
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [`s:${session}`]);
    server.serializeAttachment({ account, session, expires, checked: Date.now() } satisfies Attachment);
    // (the socket's end: the alarm cleans it up then if it has gone quiet)
    this.wakeBy(expires);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    let req: unknown;
    try {
      const m = parseMessage(raw);
      req = m.req;
      if (!(await this.sessionLive(ws, att))) return;
      const n = this.inflight.get(ws) ?? 0;
      if (n >= LIMITS.inflight) throw new SyncError("busy", "too many requests unanswered");
      this.inflight.set(ws, n + 1);
      try {
        // (the attachment as sessionLive left it: a D1 recheck may have moved the session's end)
        await this.handle(ws, ws.deserializeAttachment() as Attachment, m);
      } finally {
        this.inflight.set(ws, (this.inflight.get(ws) ?? 1) - 1);
      }
    } catch (e) {
      if (e instanceof SyncError && e.code === "limit" && e.detail?.limit === "message_bytes") return ws.close(1009, "message too large");
      // (a stale build's write, from any depth (a forward's answer included): pushed with no req, then 4426, never
      // answered on its request (D-1); a floor that couldn't be read or refreshed: a known transient busy)
      if (isStaleBuild(e)) return this.refuseStale(ws, e);
      const fw = floorWire(e);
      if (fw) return send(ws, { t: "error", ...(isNat(req) ? { req } : {}), code: fw.code, detail: fw.detail });
      send(ws, { t: "error", ...(isNat(req) ? { req } : {}), ...refusal(e) });
    }
  }

  // ---- tests only (force-reload cloud PR A2, design r2 §5, §6): off outside test mode
  private helloLog: { at: number; device: string; refused: boolean }[] = [];
  /** Every hello this object answered (or refused), with its time and device: T2's count, the server's */
  async testHellos(): Promise<{ at: number; device: string; refused: boolean }[]> {
    return testMode(this.env) ? this.helloLog.slice() : [];
  }
  /** Tests only: the op log, every row as stored (the floor rows' snapshot carries it, so core's P0-pos finds its op by
   * its path, as the reference server's snapshot shows it) */
  async testOps(): Promise<Record<string, unknown>[]> {
    if (!testMode(this.env) || !this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ops'")) return [];
    return this.sql.exec("SELECT * FROM ops ORDER BY seq").toArray() as Record<string, unknown>[];
  }
  /** The account's durable content (A2-DATA-1): ops, docs, holdings, devices (its last_seen excluded: each welcome
   * updates it) and outbox, every row, all columns in order, framed; bounded at 20,000 rows, or 64 MiB at ANY framed
   * value, so nothing over the cap is allocated or hashed (overflow: the caller STOPs; doc.ts testDigest's rule) */
  async testDigest(): Promise<{ digest: string; rows: number; bytes: number } | { overflow: true; rows: number; bytes: number } | null> {
    if (!testMode(this.env)) return null;
    const MAX_ROWS = 20_000, MAX_BYTES = 64 << 20;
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
    try {
      // (index_refs: the sealed ops' blob references, a derived ledger a stale commit must not move; refused: per-device refusals)
      for (const t of ["devices", "docs", "holdings", "ops", "outbox", "refused", "index_refs"]) {
        frame("table:" + t);
        if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t)) { frame("absent"); continue; }
        const cols = (this.sql.exec(`PRAGMA table_info("${t}")`).toArray() as Row[]).map((c) => String(c.name)).filter((c) => !(t === "devices" && c === "last_seen"));
        const q = `SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${t}" ORDER BY ${cols.map((_, i) => i + 1).join(", ")}`;
        for (const r of this.sql.exec(q) as Iterable<Row>) {
          if (++rows > MAX_ROWS) throw over;
          frame("row");
          for (const c of cols) frame(r[c] ?? null);
        }
      }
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

  // ---- the force-reload floors (plan r7.2 §2; cloud PR A census r3 §1-§3)
  /** this object's cache of the floors */
  private floors = new FloorCache();
  /** A stale build's refusal: told without a req, then the socket closed 4426, so no request of the page's is ever
   * answered with a code an older build doesn't know */
  private refuseStale(ws: WebSocket, e: SyncError) {
    if (live(ws)) wireRefuseStale(ws, { message: e.message, ...e.detail });
  }
  /** The receipt check of a write (the commit's own check is in its transaction) */
  /**
   * Before a write on a socket, with the interim plan (no plan source, SYNC_ADMIT "all" admitting everyone): a stored
   * interim plan not confirmed within EMAIL_RECHECK_MS is confirmed now, so a student who lost their last class has the
   * write refused as read-only (the lapse), not taken (Codex #4692 final round item 1).  At most one D1 read a minute
   * per writing account; the lists unable to say change nothing here (the TTL then lapses the plan).
   */
  private async interimFresh(): Promise<void> {
    if (!noPlanSource(this.env) || this.get("limits_source") !== "email") return;
    if (Date.now() - Number(this.get("limits_fetched") ?? 0) < (testMode(this.env) ? 0 : EMAIL_RECHECK_MS)) return;
    const own = this.get("account_id");
    if (own) await this.emailLimits(own, true).catch(() => null);
  }
  private admitAtReceipt(release: Release): Promise<void> {
    return admitted(this.floors, this.env.SHARE_DB, () => this.floors.check(release));
  }

  /**
   * The session behind a socket (§2), on every message it sends: revoked here; and D1 again after RECHECK_MS, or when
   * its stored end has come (another tab may have moved it, for a session with an idle limit).  A session that is gone
   * closes it as revoked; D1 unable to say at its end closes it to connect again (fail closed, never an open-ended
   * wait).  A message the client sent is its holder's activity: a session with an idle limit is touched here
   * (web/cloud/share/server.ts, touchIdle), and the socket keeps the end D1 stores.
   */
  private async sessionLive(ws: WebSocket, att: Attachment): Promise<boolean> {
    const now = Date.now();
    // (revoked: told so only while the socket's stored end is ahead; past it, closed with nothing sent)
    const end = (why: string) => {
      if (!pastEnd(att.expires, Date.now())) wire(ws, { t: "revoked" });
      ws.close(4401, why);
      return false;
    };
    if (!allowed(this.env, att.account)) return end("sync isn't enabled for this account");
    if (this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", att.session)) return end("session ended");
    // (tests only: "session-recheck" set makes the recheck due now, and holds it before its D1 read)
    if (pastEnd(att.expires, now) || now - att.checked >= recheckMs(this.env, RECHECK_MS) || gateOn(this.env, "session-recheck")) {
      await gate(this.env, "session-recheck");
      const r = await sessionEnd(this.env, att.session, att.account, true);
      // (decided on the clock after the await: a read or touch that took long never lets a message through past the end)
      const t = Date.now();
      if (r === "gone") return end("session ended");
      if (r === "unknown") {
        if (!pastEnd(att.expires, t)) return true;
        ws.close(SESSION_CHECK_DUE, "session check due");
        return false;
      }
      if (pastEnd(r, t)) {
        ws.close(SESSION_CHECK_DUE, "session check due");
        return false;
      }
      ws.serializeAttachment({ ...att, checked: t, expires: r } satisfies Attachment);
      this.wakeBy(r);
    }
    return true;
  }

  /**
   * The alarm's part for sockets: each one whose stored end has come is checked against D1 once (another socket's or
   * request's activity may have moved it); still live, it keeps the new end; gone, it closes as revoked; D1 unable to
   * say, it closes to connect again.  Never a touch: an alarm isn't anyone's activity.
   */
  private async sweepSockets(now: number): Promise<void> {
    // (tests only: the alarm held off sockets, to show the send and receive checks stand without it)
    if (testMode(this.env) && (this.env as { SYNC_TEST_NO_SWEEP?: string }).SYNC_TEST_NO_SWEEP === "1") return;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (!att || !pastEnd(att.expires, Date.now())) continue;
      const r = await sessionEnd(this.env, att.session, att.account, false);
      const t = Date.now();
      // (past its end, by the time it is swept: closed, revoked or to connect again, with nothing sent)
      if (r === "gone") ws.close(4401, "session ended");
      else if (r === "unknown" || pastEnd(r, t)) ws.close(SESSION_CHECK_DUE, "session check due");
      else ws.serializeAttachment({ ...att, checked: t, expires: r } satisfies Attachment);
    }
  }
  /** When the alarm should next look at sockets: the earliest stored end of any open socket, exactly; an end already
   * past, a second from now; null with none.  (Cleanup only: the send and receive checks are the boundary, and the
   * alarm may run later than this) */
  private socketsDue(): number | null {
    let t: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      // (open sockets only: one already closing waits for its client, and never keeps the alarm firing)
      if (ws.readyState !== 1) continue;
      const e = (ws.deserializeAttachment() as Attachment | null)?.expires;
      if (typeof e === "number" && (t === null || e < t)) t = e;
    }
    // (a future end exactly; an end already past or now (not yet swept, or D1 couldn't say) is looked at again a second
    // later, never at once in a loop)
    if (t === null) return null;
    const now = Date.now();
    return t <= now ? now + 1000 : t;
  }

  async webSocketClose(ws: WebSocket, code: number) {
    this.known.delete(ws);
    try {
      ws.close(code, "closed");
    } catch {}
    // (no socket left: no notice to send, and no timer kept)
    if (!this.ctx.getWebSockets().some((s) => s !== ws && s.readyState === 1)) this.clearNotify();
  }

  private async handle(ws: WebSocket, att: Attachment, m: Record<string, unknown>) {
    const t = m.t;
    if (t === "hello") {
      const h = fields(m, ["t", "v", "device", "name", "index_after", "docs", "account", "generation", "release", "marks"], "hello");
      const release = checkRelease(h.release);
      // (hello is checked against the floors before the device is registered: its check is hello's first statement)
      // (tests only: each hello's time, device and whether the floors refused it: T2's server-side count)
      const at = Date.now();
      try {
        const r = await admitted(this.floors, this.env.SHARE_DB, () => this.hello(ws, att, h, release));
        if (testMode(this.env)) this.helloLog.push({ at, device: String(h.device), refused: false });
        return r;
      } catch (e) {
        if (testMode(this.env)) this.helloLog.push({ at, device: String(h.device), refused: isStaleBuild(e) });
        throw e;
      }
    }
    const dev = (ws.deserializeAttachment() as Attachment).device;
    if (!dev) throw new SyncError("invalid", "say hello first");
    const req = m.req;
    if (!isNat(req)) throw new SyncError("invalid", "req");
    // (every write checked at its receipt; each commit checks again in its own transaction, census r3 §1)
    if (t === "ops" || t === "sops" || t === "doc_claim" || t === "doc_fence" || t === "batch" || t === "clear" || t === "snapshot") {
      await this.admitAtReceipt(releaseOf(att));
      await this.interimFresh();
    }
    if (t === "ops") {
      fields(m, ["t", "req", "ops"], "ops");
      const before = this.indexHead();
      // (a test seam: ops held between their receipt check and their commit, as a slow turn would; off outside test mode)
      await gate(this.env, "ops-commit");
      const ops = await this.ops(att, dev, m.ops);
      // (the agents' index follows the ops just accepted, in its own transaction: it can fail, never the ops, 1a2)
      this.indexLive();
      send(ws, { t: "ack", req, ops });
      // (the log grew: the sender knows its own head (its ack); the others are told, index_changed.  Resent ops and
      // refusals add nothing to the log, so they tell no one)
      const head = this.indexHead();
      if (head > before) {
        this.known.set(ws, head);
        this.notify();
      }
    } else if (t === "sops") {
      fields(m, ["t", "req", "ops"], "sops");
      const before = this.indexHead();
      const acked = await this.sealedOps(att, dev, m.ops);
      send(ws, { t: "ack", req, ops: acked });
      // (as for ops: sealed ops that grew the log tell the account's other sockets, index_changed)
      const head = this.indexHead();
      if (head > before) {
        this.known.set(ws, head);
        this.notify();
      }
    } else if (t === "pull_index") {
      fields(m, ["t", "req", "after"], "pull_index");
      if (!isNat(m.after)) throw new SyncError("invalid", "after");
      send(ws, { t: "index", req, ...this.index(m.after) });
    } else if (t === "doc_claim") {
      const out = await this.docClaim(att, dev, docCheck(() => checkDocClaim(m)));
      send(ws, { t: "ack", req, claim: out });
    } else if (t === "doc_fence") {
      const out = await this.docFence(att, dev, docCheck(() => checkDocFence(m)));
      send(ws, { t: "ack", req, fence: out });
    } else if (t === "batch") {
      fields(m, ["t", "req", "owner", "doc", "epoch", "kind", "expect_head", "patches", "body", "fgen"], "batch");
      const b = checkBatch(m);
      const out = await this.batch(att, dev, b, fgenOf(m.fgen, b));
      send(ws, { t: "ack", req, batch: ackBatch(out) });
      // (told for a resend with nothing new too: the first send may have been stored with its answer lost, and then
      // nobody was told of it.  One that was told costs the others one empty pull)
      this.changed(ws, m.doc as string, out.head, dev);
    } else if (t === "pull") {
      fields(m, PULL_FIELDS, "pull");
      if (!isDocId(m.doc) || !isNat(m.epoch) || !isNat(m.after) || (has(m, "limit") && !isNat(m.limit))) throw new SyncError("invalid", "pull");
      // (checkpoints, BH-0 r9 §5.3, §8: start and token only with this deployment's snapshots on)
      const ps = docCheck(() => checkPullStart(m, m.after as number));
      const ck = this.snapshotsOn();
      if ((ps.start !== undefined || ps.token !== undefined) && !ck) throw new SyncError("unavailable", "snapshots aren't taken on this deployment yet", { why: "snapshots_off" });
      // (r9 §5.5: batches up to `upto` only)
      let upto: number | undefined;
      try {
        upto = checkUpto(m, m.after);
      } catch {
        throw new SyncError("invalid", "pull: upto is at least `after`");
      }
      this.admit(att.account, false);
      this.notPlain(m.doc);
      const att2 = ws.deserializeAttachment() as Attachment;
      const out = unwrap(await this.docStub(m.doc).pull({ account: att.account, epoch: m.epoch, after: m.after, ...(upto === undefined ? {} : { upto }), limit: m.limit as number | undefined, ...(ck && att2.conn ? { conn: att2.conn, device: dev, rev: this.revGen() } : {}), ...ps }));
      send(ws, { t: "batches", req, owner: this.get("account_hash"), doc: m.doc, ...out });
    } else if (t === "snapshot") {
      const sn = docCheck(() => checkSnapshot(m));
      if (sn.cut_patch !== undefined) await this.checkpoint(ws.deserializeAttachment() as Attachment, sn);
      else await this.snapshot(att, sn);
      // (an accepted snapshot answers nothing more: the client knows its own cut; 2b-7's contract with sync-client)
      send(ws, { t: "ack", req, snapshot: {} });
    } else if (t === "ticket") {
      fields(m, ["t", "req", "owner", "doc"], "ticket");
      send(ws, { t: "ticket", req, ...this.ticket(att, dev, m.doc) });
    } else if (t === "clear") {
      fields(m, ["t", "req", "owner", "doc", "expect_head", "root", "fgen"], "clear");
      const out = await this.clear(att, dev, m);
      send(ws, { t: "ack", req, batch: ackBatch(out) });
      this.changed(ws, m.doc as string, out.head, dev);
    } else throw new SyncError("invalid", "unknown message");
  }

  private hello(ws: WebSocket, att: Attachment, m: Record<string, unknown>, release: Release) {
    this.floors.check(release);
    if (m.v !== VERSION) throw new SyncError("invalid", `protocol version ${VERSION} only`);
    if (!isDevice(m.device)) throw new SyncError("invalid", "device");
    if (typeof m.name !== "string" || m.name.length > 100) throw new SyncError("invalid", "name");
    if (!isNat(m.index_after)) throw new SyncError("invalid", "index_after");
    if (has(m, "docs") && (!Array.isArray(m.docs) || m.docs.length > LIMITS.helloDocs)) throw new SyncError("limit", "hello: too many docs", { limit: "hello_docs", max: LIMITS.helloDocs });
    const marks = has(m, "marks") ? checkMarks(m.marks) : null;
    this.admit(att.account, false);
    // (the client's binding: the account and generation whose outbox it sends.  A socket whose session is another
    // account's, or another generation, is refused before anything is sent on it (CORR-PR58-1))
    this.bound(m.account, m.generation);
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO devices (device, name, created, last_seen, session_hash, next_dseq) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(device) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen, session_hash = excluded.session_hash",
      m.device, m.name, now, now, att.session,
    );
    ws.serializeAttachment({ ...att, device: m.device, release, conn: att.conn ?? randomHex(16) } satisfies Attachment);
    const next = Number(this.one("SELECT next_dseq FROM devices WHERE device = ?", m.device)!.next_dseq);
    const head = this.indexHead();
    send(ws, { t: "welcome", v: VERSION, state: this.state(), generation: Number(this.get("generation")), index_head: head, next_dseq: next, server_time: now, ...(marks ? this.placeIn(marks, m.index_after, head) : {}) });
    send(ws, { t: "index", ...this.index(m.index_after) });
    // (welcome carried the head: this socket knows it)
    this.known.set(ws, head);
  }

  // ---- index_changed (§5.2, plan-sync-index-changed r1): the notice that the index log grew, to the account's other
  // sockets.  Advisory: it carries no ops (a client pulls through its own pacing), and a lost one costs nothing, as the
  // next notice, any pull or the next hello carries the log.

  /** The index log's head: its newest seq (0 when empty). */
  private indexHead(): number {
    return Number(this.one("SELECT COALESCE(MAX(seq), 0) AS n FROM ops")!.n);
  }
  /** After a commit that moved the head: a flush now, if none was sent in the last NOTIFY_MS; else one timer, for the
   * end of that window (one at most: a commit while it is set adds nothing, the flush reads the head then). */
  private notify() {
    if (this.notifyTimer) return;
    const wait = this.notifiedAt + (this.testNotify || NOTIFY_MS) - Date.now();
    if (wait <= 0) return this.flushNotice();
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.flushNotice();
    }, wait);
  }
  /** The notices: the head now, to each live socket past hello that doesn't know it; each marked known only once its
   * send succeeds, and a socket whose send throws skipped, never stopping the others. */
  private flushNotice() {
    this.clearNotify();
    this.notifiedAt = Date.now();
    // (a purge closes every socket; none is told of a log that is going)
    if (!this.exists() || this.state() === "deleting") return;
    const head = this.indexHead();
    const msg = JSON.stringify({ t: "index_changed", head });
    // (the sockets as they are now, never a list kept from when the timer was set: one closed or revoked meanwhile
    // is not open, and is skipped)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== 1) continue;
      if (!(ws.deserializeAttachment() as Attachment | null)?.device) continue;
      if ((this.known.get(ws) ?? -1) >= head) continue;
      try {
        if (live(ws)) wireText(ws, msg);
        this.known.set(ws, head);
      } catch {}
    }
  }
  private clearNotify() {
    if (this.notifyTimer) clearTimeout(this.notifyTimer);
    this.notifyTimer = null;
  }

  /** A cloud volume of this account's moved its HEAD (web/cloud/sync/volume.ts, DEV): its open sockets are told, so a
   * tab on the volume pulls.  Called only by the volume's own object; nothing a client sends reaches it. */
  async volumeHead(a: { vid: string; generation: number; snapshot: string; device: string }): Promise<void> {
    if (!this.exists() || this.state() === "deleting") return;
    const msg = JSON.stringify({ t: "volume_head", vid: a.vid, generation: a.generation, snapshot: a.snapshot, device: a.device });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== 1) continue;
      if (!(ws.deserializeAttachment() as Attachment | null)?.device) continue;
      try {
        if (live(ws)) wireText(ws, msg);
      } catch {}
    }
  }

  /** A client's binding (§5.2 hello, §5.4's headers): the account's hash and its generation, each if given,
   * must be this object's; else `forbidden`, reason "account", or `conflict`, reason "generation". */
  /**
   * A session's write, at its own decision (§2, S07): the session not revoked and not past its end, checked inside the
   * write's transaction, after every await, so a revoke recorded meanwhile refuses it.
   */
  private sessionHeld(att: Attachment): void {
    if (pastEnd(att.expires, Date.now()) || this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", att.session)) throw new SyncError("forbidden", "this session was ended");
  }

  private bound(account: unknown, generation: unknown) {
    // (sync never on here: there is no generation a client could name)
    const none = !this.hasMeta();
    if (account !== undefined && account !== null && (none || account !== this.get("account_hash"))) throw new SyncError("forbidden", "this session is another account's than the one the client syncs", { reason: "account" });
    if (generation !== undefined && generation !== null && (none || generation !== Number(this.get("generation")))) throw new SyncError("conflict", "this account's sync is another generation than the one the client syncs", { reason: "generation" });
  }

  // ---- the index's ops (§3, §5.2)

  /**
   * Ops from one device, decided in dseq order with no gaps, once each: an
   * op below next_dseq gets its stored answer; one above is a gap, refused
   * with the rest of the message; the next one is checked and accepted
   * (a seq) or refused (a code, kept).
   */
  private async ops(att: Attachment, device: string, list: unknown): Promise<({ dseq: number; seq: number } | { dseq: number; code: string })[]> {
    this.admit(att.account, true);
    if (!Array.isArray(list) || list.length === 0) throw new SyncError("invalid", "ops");
    if (list.length > LIMITS.opsPerMessage) throw new SyncError("limit", "too many ops", { limit: "ops_per_message", max: LIMITS.opsPerMessage });
    // (every op counts, resent or new: LIMIT-321-2)
    const wait = this.opsRate.take(list.length);
    if (wait) throw new SyncError("rate", "too many ops", { retry_after: wait });
    // (the floors' commit check: the transaction's FIRST statement, before the per-record loop, so a floor refusal is
    // never a per-record ACK row (census r3 §1 W1); a stale entry retries the transaction alone, at most RETRIES times)
    const release = releaseOf(att);
    return admitted(this.floors, this.env.SHARE_DB, () => this.ctx.storage.transactionSync(() => {
      this.floors.check(release);
      this.sessionHeld(att);
      // (an account's index log is either plaintext or sealed, never both: once it has a key chain (which a sync-data
      // purge keeps), no plaintext op is taken, decided in this transaction, as genesis decides the converse in the chain's)
      if (this.sealedHere()) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: changes in the clear aren't taken", { reason: "sealed_account" });
      let next = Number(this.one("SELECT next_dseq FROM devices WHERE device = ?", device)!.next_dseq);
      const out: ({ dseq: number; seq: number } | { dseq: number; code: string })[] = [];
      const refusedCount = () => Number(this.one("SELECT COUNT(*) AS n FROM refused WHERE device = ?", device)!.n);
      for (const raw of list) {
        const dseq = (raw as { dseq?: unknown })?.dseq;
        if (!isNat(dseq) || dseq < 1) throw new SyncError("invalid", "op: dseq");
        if (dseq < next) {
          const r = this.one("SELECT seq FROM ops WHERE device = ? AND dseq = ?", device, dseq);
          const f = r ? undefined : this.one("SELECT code FROM refused WHERE device = ? AND dseq = ?", device, dseq);
          out.push(r ? { dseq, seq: Number(r.seq) } : { dseq, code: String(f?.code ?? "invalid") });
          continue;
        }
        if (dseq > next) throw new SyncError("order", "a gap in this device's ops", { next_dseq: next });
        try {
          const op = checkOp(raw);
          // (a session acts for the person; "agent:<name>" from a session is an agent in the person's page, web/cloud/design/agent-endpoint.md §9.2)
          if (PERSON_ONLY.has(op.op) && op.by !== "person") throw new SyncError("forbidden", "only a person may " + op.op);
          // (a data file's bytes are uploaded before the op that names them, and the entry holds them, §3)
          // (or, with chunked files on, a manifest the server has verified: a row still verifying is `missing`, so no op
          // makes an unverified file an entry's bytes, design/tiered-files.md §4.1 step 6)
          let chunked = false;
          if (op.kind === "file" && op.sha256 !== undefined) {
            if (!this.one("SELECT 1 AS x FROM holdings WHERE sha256 = ?", op.sha256)) {
              chunked = tieredOn(this.env) && this.hasFiles() && this.one("SELECT 1 AS x FROM files WHERE sha256 = ? AND state IN ('verified', 'live')", op.sha256) !== undefined;
              if (!chunked) throw new SyncError("missing", "upload the file's bytes before the op");
            }
          }
          this.sql.exec(
            'INSERT INTO ops (device, dseq, t, by, op, path, "to", kind, ref, fid, sha256, size, base, recv, parent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            device, dseq, op.t, op.by, op.op, op.path, op.to ?? null, op.kind, op.ref ?? null, op.fid ?? null, op.sha256 ?? null, op.size ?? null, op.base ?? null, Date.now(), op.parent ?? null,
          );
          out.push({ dseq, seq: Number(this.one("SELECT last_insert_rowid() AS n")!.n) });
          // (the reference an entry holds; it is given back when the reducer replaces the entry's bytes)
          if (chunked) this.sql.exec("UPDATE files SET refs = refs + 1, state = 'live' WHERE sha256 = ?", op.sha256);
          else if (op.kind === "file" && op.sha256 !== undefined) this.sql.exec("UPDATE holdings SET refs = refs + 1 WHERE sha256 = ?", op.sha256);
        } catch (e) {
          if (!(e instanceof SyncError)) throw e;
          if (refusedCount() >= LIMITS.refusalsPerDevice) throw new SyncError("invalid", "too many refused ops: rebuild from the server's log");
          this.sql.exec("INSERT INTO refused (device, dseq, code) VALUES (?, ?, ?)", device, dseq, e.code);
          out.push({ dseq, code: e.code });
        }
        next++;
        this.sql.exec("UPDATE devices SET next_dseq = ? WHERE device = ?", next, device);
      }
      return out;
    }));
  }

  /** The sealed log's cap (LIMITS.sealedLog; lowered by a test). */
  private sealedCap: number = LIMITS.sealedLog;
  /** Tests only: a hold between a sealed message's checks and its commit (ms). */
  private sealedHold = 0;
  /** Tests only: ops of the first signed form are taken, as they were before each named the one it follows. */
  private sealedFirst = false;
  /**
   * Sealed ops from one device (design/e2e-encryption.md §4, §4.1; e2e PR 5b), decided as ops() decides plaintext ones:
   * in dseq order with no gaps, once each, a refusal kept with its code.  The server reads only each op's form, the key
   * chain's head it was sealed under, the signature over it, and its blob references.
   *
   * Before anything is decided, for the whole message (so none of these spends a dseq):
   * - the head must be the chain's current one: a device that sealed under an older head re-seals and sends the same
   *   dseqs again;
   * - every new op must be signed by a device current in that chain, over its place, envelope and references
   *   (web/workspace/e2e/sealed-op.mjs): the head is public, so the signature is what keeps a removed device, or a
   *   session that is no E2E device, from appending or moving a reference;
   * - the new ops must fit the log's cap (resends don't count).
   * The signatures are checked before the transaction, and the transaction checks that the head and the device's next
   * dseq are still the ones they were checked against.  Then each op: every address it adds must be held, and gains a
   * reference, an index add keyed by this op's seq; every release must end a live index add, the one its `add` names
   * (an earlier accepted sealed op whose adds named this address, not released yet), and gives back that reference.
   * Never the blob's shared count alone: a document's pin or a manifest raises that too, and is no index add.
   *
   * An accepted op is answered with its seq and its envelope's hash (env_sha256), the first time and on every resend, so
   * a device whose answer was lost learns which bytes the log holds for that dseq.  The first refusal of an op ends the
   * message: each new op after it is answered `undecided`, which decides nothing (no dseq spent, no refusal kept, no
   * reference moved), because its envelope names the refused one as the op before it, and must be sealed again.
   */
  private async sealedOps(att: Attachment, device: string, list: unknown): Promise<SealedAck[]> {
    this.admit(att.account, true);
    const store = this.e2e(att.account);
    const head = store.current();
    if (!head) throw new SyncError("conflict", "this account has no key chain yet", { reason: "no_chain" });
    if (!Array.isArray(list) || list.length === 0) throw new SyncError("invalid", "ops");
    if (list.length > LIMITS.opsPerMessage) throw new SyncError("limit", "too many ops", { limit: "ops_per_message", max: LIMITS.opsPerMessage });
    const wait = this.opsRate.take(list.length);
    if (wait) throw new SyncError("rate", "too many ops", { retry_after: wait });
    const next0 = Number(this.one("SELECT next_dseq FROM devices WHERE device = ?", device)!.next_dseq);
    // (this sync incarnation: "Delete my synced data" ends it while the key chain stays, so it is signed, and the
    // commit requires it unchanged)
    const gen = Number(this.get("generation"));
    const fresh = (raw: unknown, next: number) => {
      const d = (raw as { dseq?: unknown })?.dseq;
      return isNat(d) && d >= next;
    };
    // (every stale_head answer says up to where this device's ops are decided (next_dseq), as the order error does: those
    // before it were accepted or refused earlier, their answers perhaps lost, and are sent again as they were)
    const stale = (next: number, now: { hash: string; generation: string }) => {
      for (const raw of list) {
        const { head: h, chain_gen: g } = (raw ?? {}) as { head?: unknown; chain_gen?: unknown };
        if (fresh(raw, next) && ((isChainHead(h) && h !== now.hash) || (isChainGeneration(g) && g !== now.generation))) {
          throw new SyncError("conflict", "sealed under another key chain head: seal again under the current one", { reason: "stale_head", head: now, next_dseq: next });
        }
      }
    };
    stale(next0, head);
    // (each new op's signature, by a device current in the chain at this head: a well-formed op that isn't is refused
    // for the whole message; a malformed one is left to its own refusal below.  And each one's envelope hash, for its ack,
    // kept by its place in the message, not its dseq: two ops naming one dseq are two envelopes)
    const envHash = new Map<number, string>();
    e2eCore(); // (the fleet core's backend installed, once, before any signature is checked or hash taken)
    for (const [at, raw] of list.entries()) {
      if (!fresh(raw, next0)) continue;
      let op: SealedOp;
      try {
        op = checkSealedOp(raw);
      } catch {
        continue;
      }
      // (the first form, from before each op named the one it follows: sealed again, as under a moved head; nothing decided)
      if (op.after === undefined && !(testMode(this.env) && this.sealedFirst)) throw new SyncError("conflict", "sealed in a form no longer taken: seal again", { reason: "stale_head", head, next_dseq: next0 });
      const key = await store.currentSigner(op.signer);
      const msg = await sealedOpMessage({ after: op.after, account: store.account, syncGeneration: gen, chainGeneration: op.chainGen, head: op.head, device, dseq: op.dseq, env: op.env, adds: op.adds, releases: op.releases, signer: op.signer });
      if (!key || !(await verifyStrict(key, msg, unb64(op.sig, 64)))) {
        throw new SyncError("forbidden", "a sealed op not signed by a current device of this account's key chain", { dseq: op.dseq, signer: op.signer });
      }
      envHash.set(at, await sha256b64(op.env));
    }
    // (tests only: held between the checks and the commit, as a slow verification would be)
    if (testMode(this.env) && this.sealedHold > 0) await new Promise((r) => setTimeout(r, this.sealedHold));
    // (the floors' commit check, as ops has it: the transaction's FIRST statement, before the account, head and order
    // checks, so a release whose floor rose during the checks above (the signer, signature and hash work) appends
    // nothing; a stale entry retries the transaction alone)
    const release = releaseOf(att);
    return admitted(this.floors, this.env.SHARE_DB, () => this.ctx.storage.transactionSync(() => {
      this.floors.check(release);
      // (what was checked is still so: this account takes writes, in the same sync generation (a deletion, or one that
      // finished and was followed by turning sync on again, ends what the checks were for), the head (a removal during
      // the checks would change it), and this device's order)
      this.admit(att.account, true);
      // (and the session the checks were for: a sign-out during them refuses the ops, S07)
      this.sessionHeld(att);
      if (Number(this.get("generation")) !== gen) throw new SyncError("conflict", "this account's sync changed meanwhile", { reason: "generation" });
      let next = Number(this.one("SELECT next_dseq FROM devices WHERE device = ?", device)!.next_dseq);
      const now = store.current();
      if (!now || now.hash !== head.hash || now.generation !== head.generation) {
        throw new SyncError("conflict", "the key chain moved; seal again under its current head", { reason: "stale_head", head: now, next_dseq: next });
      }
      if (next !== next0) throw new SyncError("busy", "this device's ops moved meanwhile; send again", { retry_after: 0 });
      // (the log's cap, for the new ops only: a resend at a full log is still answered with its seq)
      // (counted once per new dseq: a second envelope of a new dseq is answered as its resend, adding no row)
      const added = new Set(list.filter((raw) => fresh(raw, next)).map((raw) => (raw as { dseq: number }).dseq)).size;
      const kept = Number(this.get("sealed_ops") ?? 0);
      if (added > 0 && kept + added > this.sealedCap) throw new SyncError("limit", "this account's sealed log is full", { limit: "sealed_log", max: this.sealedCap });
      const out: SealedAck[] = [];
      const refusedCount = () => Number(this.one("SELECT COUNT(*) AS n FROM refused WHERE device = ?", device)!.n);
      // (this device's newest accepted envelope, "" if it has none: what its next op must name as the one it follows)
      let last = String(this.one("SELECT env_sha256 FROM ops WHERE device = ? ORDER BY dseq DESC LIMIT 1", device)?.env_sha256 ?? "");
      let ended = false;
      for (const [at, raw] of list.entries()) {
        const dseq = (raw as { dseq?: unknown })?.dseq;
        if (!isNat(dseq) || dseq < 1) throw new SyncError("invalid", "op: dseq");
        if (dseq < next) {
          const r = this.one("SELECT seq, env_sha256 FROM ops WHERE device = ? AND dseq = ?", device, dseq);
          const f = r ? undefined : this.one("SELECT code FROM refused WHERE device = ? AND dseq = ?", device, dseq);
          out.push(r ? { dseq, seq: Number(r.seq), ...(r.env_sha256 === null ? {} : { env_sha256: String(r.env_sha256) }) } : { dseq, code: String(f?.code ?? "invalid") });
          continue;
        }
        // (after this message's first refusal: decides nothing; the device seals it again after the refused one)
        if (ended) {
          out.push({ dseq, undecided: true });
          continue;
        }
        if (dseq > next) throw new SyncError("order", "a gap in this device's ops", { next_dseq: next });
        try {
          const op = checkSealedOp(raw);
          // (sealed as following another envelope than this device's newest accepted one, as when one before it was refused:
          // it decides nothing, nor does what comes after it; the device seals it again.  Every device that reads the log
          // checks the same)
          if (op.after !== undefined && op.after !== last) {
            out.push({ dseq, undecided: true });
            ended = true;
            continue;
          }
          for (const a of op.adds) if (!this.held(a)) throw new SyncError("missing", "upload the blob before the op that names it", { address: a });
          for (const r of op.releases) {
            if (!this.one("SELECT 1 AS x FROM index_refs WHERE address = ? AND add_seq = ? AND released_seq IS NULL", r.address, r.add)) {
              throw new SyncError("invalid", "a release of an index reference that isn't live: no accepted op added it there, or it was released", { address: r.address, add: r.add });
            }
          }
          // (its hash was taken with its signature, before the transaction: every op that gets here was checked there)
          const h = envHash.get(at);
          if (h === undefined) throw new SyncError("invalid", "op: not checked before its decision");
          this.sql.exec(
            "INSERT INTO ops (device, dseq, recv, size, env, head, adds, releases, chain_gen, signer, sig, env_sha256, after_env) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            device, dseq, Date.now(), op.env.length, toB64(op.env), op.head, JSON.stringify(op.adds), JSON.stringify(op.releases), op.chainGen, op.signer, op.sig, h, op.after ?? null,
          );
          const seq = Number(this.one("SELECT last_insert_rowid() AS n")!.n);
          out.push({ dseq, seq, env_sha256: h });
          last = h;
          this.set("sealed_ops", Number(this.get("sealed_ops") ?? 0) + 1);
          for (const a of op.adds) {
            this.sql.exec("UPDATE holdings SET refs = refs + 1 WHERE sha256 = ?", a);
            this.sql.exec("INSERT INTO index_refs (address, add_seq) VALUES (?, ?)", a, seq);
          }
          for (const r of op.releases) {
            // (the index's ledger only: every blob an op names is held until the account is purged
            // (design/e2e-encryption.md, version retention), so a release never gives its shared reference back, and
            // the day-old sweep never takes a blob an index op named, nor a reference a document's pin holds)
            this.sql.exec("UPDATE index_refs SET released_seq = ? WHERE address = ? AND add_seq = ? AND released_seq IS NULL", seq, r.address, r.add);
          }
        } catch (e) {
          if (!(e instanceof SyncError)) throw e;
          if (refusedCount() >= LIMITS.refusalsPerDevice) throw new SyncError("invalid", "too many refused ops: rebuild from the server's log");
          this.sql.exec("INSERT INTO refused (device, dseq, code) VALUES (?, ?, ?)", device, dseq, e.code);
          out.push({ dseq, code: e.code });
          ended = true;
        }
        next++;
        this.sql.exec("UPDATE devices SET next_dseq = ? WHERE device = ?", next, device);
      }
      return out;
    }));
  }

  /** The log after `after`, a page at a time (§5.2, §8). */
  private index(after: number): { ops: Row[]; more: boolean } {
    // (`after` isn't in the log's digest: its signature is, which covers it)
    const rows = this.sql.exec(`SELECT ${LOG_COLUMNS}, env, after_env AS "after" FROM ops WHERE seq > ? ORDER BY seq LIMIT ?`, Math.max(after, this.plainSeq()), LIMITS.indexPage + 1).toArray() as Row[];
    const ops: Row[] = [];
    let bytes = 0;
    for (const r of rows.slice(0, LIMITS.indexPage)) {
      const o = shownEntry(r);
      const n = JSON.stringify(o).length;
      if (ops.length > 0 && bytes + n > LIMITS.indexPageBytes) return { ops, more: true };
      bytes += n;
      ops.push(o);
    }
    return { ops, more: rows.length > LIMITS.indexPage };
  }

  /** What welcome says of a device's marks and of its place (marks.ts): nothing while the digests are being caught up. */
  private placeIn(marks: readonly Mark[], after: number, head: number): { common?: number; place?: string } {
    this.sql.exec(LOG_DIGESTS);
    for (let left = DIGEST_CATCH_UP; ; left -= STEP) {
      const last = this.digestUpTo(head, STEP);
      if (last.seq === head) break;
      if (left <= 0) return {};
      this.sql.exec("INSERT INTO log_digests (seq, digest) VALUES (?, ?)", last.seq, last.digest);
    }
    const known = new Map<number, string | undefined>();
    const at = (seq: number) => {
      if (!known.has(seq)) {
        const d = this.digestUpTo(seq);
        known.set(seq, d.seq === seq && seq > 0 ? d.digest : undefined);
      }
      return known.get(seq);
    };
    const place = at(after);
    return { common: commonOf(marks, at), ...(place ? { place } : {}) };
  }
  /** The log's digest at its newest entry up to `seq`, from the newest one kept and at most `most` entries after it. */
  private digestUpTo(seq: number, most = -1): { seq: number; digest: string } {
    const plain = this.plainSeq(), kept = this.one("SELECT seq, digest FROM log_digests WHERE seq <= ? AND seq > ? ORDER BY seq DESC LIMIT 1", seq, plain);
    let at = kept ? Number(kept.seq) : plain, digest = kept ? String(kept.digest) : EMPTY_LOG;
    for (const r of this.sql.exec(`SELECT ${LOG_COLUMNS} FROM ops WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?`, at, seq, most).toArray() as Row[]) {
      digest = nextDigest(digest, shownEntry(r));
      at = Number(r.seq);
    }
    return { seq: at, digest };
  }

  // ---- batches (§4.3, §5.3)

  private docStub(doc: string) {
    const ns = this.env.SYNC_DOC!;
    return ns.get(ns.idFromName(`doc:${this.get("account_hash")}:${doc}`));
  }

  /**
   * A document of this account's: made by the first claim of a client in it (r9 §5.8), with no kind yet, which its
   * first batch naming one gives (2b-3).
   */
  private async ensureDoc(doc: string, kind: DocKind | "", release: Release = NO_RELEASE): Promise<void> {
    if (this.one("SELECT 1 AS x FROM docs WHERE doc = ? AND deleted IS NULL", doc)) return;
    if (this.one("SELECT 1 AS x FROM docs WHERE doc = ?", doc)) throw new SyncError("unknown_doc", "this document was deleted");
    if (Number(this.one("SELECT COUNT(*) AS n FROM docs")!.n) >= LIMITS.docsPerAccount) throw new SyncError("limit", "too many documents", { limit: "docs", max: LIMITS.docsPerAccount });
    // (a new document's fixed charge, its meta's 4 KiB and its fence reserve (r9 §5.7, LIMIT-PR13-1), is HELD before
    // it is made, as a batch's charge is: the hold's transaction re-checks the room and the open holds, so of two
    // creations with room for one, one is refused (CORR-SYNC13-3, LIMIT-PR13-3; auth's shape))
    // (docs.total_rev first: every path below may name it, the refusal's cleanup included, and on an account made
    // before it a missing column inside that cleanup's transaction would roll its unhold back too: CORR-SYNC13-4)
    this.ensureDocsRev();
    const rows = docCaps(this.limitsNow()?.sync).fence_rows;
    const charge = fixedCharge(rows);
    await this.room(charge, "document");
    // (after its await, before anything is held or made: still this account, still writable, CORR-445-2)
    this.admit(this.get("account_id")!, true);
    const expires = Date.now() + this.pinMs();
    const held = this.hold(doc, charge, expires);
    // (the row next, so a purge that starts while the document is being made still deletes it, CORR-5E2-1)
    this.sql.exec("INSERT OR IGNORE INTO docs (doc, kind, created) VALUES (?, ?, ?)", doc, kind, Date.now());
    let r: Awaited<ReturnType<ReturnType<SyncAccount["docStub"]>["init"]>>;
    try {
      r = await this.forwarding(doc, expires, (stub, exp) => stub.init({ owner_account: this.get("account_id")!, owner_hash: this.get("account_hash")!, doc, kind, expires: exp, fence_rows: rows, release }));
    } catch (e) {
      // (the answer was lost: the hold stays until settleHolds asks the document, as for a lost batch answer)
      this.wakeBy(expires + this.settleMs() + 1);
      throw e;
    }
    if ("error" in r) {
      // (refused: nothing was made, so nothing is held, and the row goes, so a later batch makes it again; if that
      // cleanup fails, the hold is still settled: settleHolds asks the document, which says it doesn't exist)
      try {
        this.ctx.storage.transactionSync(() => {
          this.unhold(held);
          this.sql.exec("DELETE FROM docs WHERE doc = ? AND bytes = 0 AND head_seq = 0 AND total_rev = 0", doc);
        });
      } catch (e) {
        this.wakeBy(expires + this.settleMs() + 1);
        throw e;
      }
      throw new SyncError(r.error.code, r.error.message, r.error.detail);
    }
    // (answered: its total replaces the hold, in one step; deleting the hold row is the exactly-once token)
    this.ctx.storage.transactionSync(() => {
      this.noteHead(doc, r.ok);
      this.unhold(held);
    });
  }
  /**
   * A call to a document that may commit something: recorded in `forwards`
   * until it answers, and given `expires`, after which the document refuses
   * it, so a purge can wait for every one to end (CORR-5E2-1).
   */
  private async forwarding<T>(doc: string, expires: number, call: (stub: ReturnType<SyncAccount["docStub"]>, expires: number) => Promise<T>): Promise<T> {
    const id = randomHex(8);
    this.sql.exec("INSERT INTO forwards (id, doc, expires) VALUES (?, ?, ?)", id, doc, expires);
    try {
      return await call(this.docStub(doc), expires);
    } finally {
      this.sql.exec("DELETE FROM forwards WHERE id = ?", id);
    }
  }

  /**
   * Pin a batch's blobs (§4.3), in one transaction: each must be held; a
   * pin new to this patch takes a reference; every pin of the batch counts
   * this attempt as in flight until `expires`.  The alarm is armed in the
   * same step, before anything awaits (CORR-321-3).  Returns the pins.
   */
  private pin(doc: string, epoch: number, b: Batch, expires: number): PinKey[] {
    return this.pinRefs(doc, epoch, b.patches.flatMap((e) => (e.blobs ?? []).map((sha) => ({ ref: patchRef(e), sha256: sha }))), expires);
  }
  /** pin, for any refs: a patch's blobs, or a snapshot's (`snapshot:<at_seq>`, 2b-7). */
  private pinRefs(doc: string, epoch: number, refs: { ref: string; sha256: string }[], expires: number): PinKey[] {
    const keys = this.ctx.storage.transactionSync(() => this.pinRefsIn(doc, epoch, refs, expires));
    if (keys.length) this.wakeBy(expires + this.settleMs() + 1);
    return keys;
  }
  /** pinRefs' rows, in the caller's transaction (a checkpoint's pin is made in its hold's compare-and-set, BH-0 r9 §6.4) */
  private pinRefsIn(doc: string, epoch: number, refs: { ref: string; sha256: string }[], expires: number): PinKey[] {
    {
      const keys: PinKey[] = [];
      for (const { ref, sha256: sha } of refs) {
          if (!this.one("SELECT 1 AS x FROM holdings WHERE sha256 = ?", sha)) throw new SyncError("missing", "upload this blob first", { address: sha });
          const k = { doc, epoch, ref, sha256: sha };
          const had = this.one("SELECT state FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", doc, epoch, k.ref, sha);
          if (!had) {
            this.sql.exec("INSERT INTO pins (doc, epoch, ref, sha256, state, inflight, lapse, gen) VALUES (?, ?, ?, ?, 'pending', 1, ?, ?)", doc, epoch, k.ref, sha, expires, this.nextGen());
            this.sql.exec("UPDATE holdings SET refs = refs + 1 WHERE sha256 = ?", sha);
          } else if (had.state === "pending") {
            this.sql.exec("UPDATE pins SET inflight = inflight + 1, lapse = max(lapse, ?), gen = ? WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", expires, this.nextGen(), doc, epoch, k.ref, sha);
          } else continue; // held: nothing this attempt does can change it
          keys.push(k);
        }
      return keys;
    }
  }
  /**
   * The next pin generation: one counter for the whole account, never
   * reused, so a pin dropped and made again can't take an old generation
   * that a stale answer still names (CORR-6D6-1).
   */
  private nextGen(): number {
    const g = Number(this.get("pin_gen") ?? 0) + 1;
    this.set("pin_gen", g);
    return g;
  }
  /** How long after a pin's forward lapses its answer is asked for: then the forward can't commit any more (§4.3). */
  private settleMs(): number {
    return testMode(this.env) ? 10 : 60_000;
  }
  private pinMs(): number {
    const t = testMode(this.env) ? this.testPin || Number(this.env.SYNC_TEST_PIN_MS) : 0;
    return Number.isSafeInteger(t) && t > 0 ? t : PIN_MS;
  }
  /** Take back a pin, by its whole identity, idempotently: its reference goes too. */
  private drop(k: PinKey) {
    if (!this.one("SELECT 1 AS x FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256)) return;
    this.sql.exec("DELETE FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256);
    this.sql.exec("UPDATE holdings SET refs = refs - 1 WHERE sha256 = ?", k.sha256);
  }
  /**
   * Decide pending pins (§4.3) from what the document accepted, never from
   * one attempt's answer: a pin is decided once no attempt is in flight (or
   * all have lapsed); then it is held if the document holds its patch, and
   * dropped if not.  Its state is read again after the call, so an attempt
   * that started meanwhile keeps it pending.
   */
  private async decidePins(doc: string, keys: PinKey[]): Promise<void> {
    const now = Date.now();
    const settle = this.settleMs();
    const state = (k: PinKey) => this.one("SELECT state, inflight, lapse, gen FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256);
    const ready = (r: Row | undefined) => !!r && r.state === "pending" && (Number(r.inflight) <= 0 || Number(r.lapse) + settle < now);
    // (each pin's generation as the question is asked: an answer applies only if it is still that)
    const todo = keys.map((k) => ({ k, r: state(k) })).filter((x) => ready(x.r)).map((x) => ({ k: x.k, gen: Number(x.r!.gen) }));
    if (todo.length === 0) return;
    // (a patch's pin is held if the document accepted the patch; any other ref's, a snapshot's (2b-7), if the document
    // holds that exact identity now: `pinned`, 2b r4 §3.1)
    const patches = todo.filter((x) => x.k.ref.startsWith("patch:")), others = todo.filter((x) => !x.k.ref.startsWith("patch:"));
    let r: Result<string[]>;
    try {
      const held: string[] = [];
      if (patches.length) held.push(...unwrap(await this.docStub(doc).accepted({ ids: patches.map((x) => ({ epoch: x.k.epoch, id: idOfRef(x.k.ref) })) })));
      if (others.length) {
        if (this.failPinned > 0 && testMode(this.env)) {
          this.failPinned--;
          throw new Error("the document didn't answer (test seam)");
        }
        const p = unwrap(await this.docStub(doc).pinned({ items: others.map((x) => ({ epoch: x.k.epoch, ref: x.k.ref, sha256: x.k.sha256 })) }));
        others.forEach((x, i) => p[i] && held.push(`${x.k.epoch}:${x.k.ref}:${x.k.sha256}`));
      }
      r = { ok: held };
    } catch (e) {
      r = { error: { code: "busy", message: String(e) } };
    }
    this.ctx.storage.transactionSync(() => {
      for (const { k, gen } of todo) {
        const cur = state(k);
        if (!ready(cur) || Number(cur!.gen) !== gen) continue;
        if ("error" in r) {
          // (the document didn't answer: this pin tries again after its own backoff, CORR-B8A-2)
          this.sql.exec("UPDATE pins SET retry_at = ?, tries = tries + 1 WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", Date.now() + this.backoff(Number(this.one("SELECT tries FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256)!.tries)), k.doc, k.epoch, k.ref, k.sha256);
          continue;
        }
        const yes = k.ref.startsWith("patch:") ? new Set(r.ok).has(`${k.epoch}:${idOfRef(k.ref)}`) : new Set(r.ok).has(`${k.epoch}:${k.ref}:${k.sha256}`);
        if (yes) this.sql.exec("UPDATE pins SET state = 'held', inflight = 0, lapse = NULL, retry_at = NULL WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256);
        else this.drop(k);
      }
    });
  }
  /** A retried item's wait after `tries` failures: doubling from a minute to ten (a second to four, in tests). */
  private backoff(tries: number): number {
    const [base, cap] = testMode(this.env) ? [200, 4000] : [60_000, 600_000];
    return Math.min(cap, base * 2 ** Math.min(tries, 20));
  }

  /** An end-to-end account's notebooks take sealed patches only, as its index takes sealed ops only: every patch
   * inline, of a sealed slice's form. A plain one is refused whole, before anything is held or forwarded. This is for
   * every patch a notebook takes: a batch's, and a clear's root. */
  private sealedOnly(b: Batch): void {
    if (!this.sealedHere()) return;
    let at = 0;
    for (const p of b.patches) {
      const slice = b.body.subarray(at, at + p.size);
      at += p.size;
      if (p.blobs !== undefined || !isSealedSlice(slice)) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: notebook changes in the clear aren't taken", { reason: "sealed_account" });
    }
  }

  private async batch(att: Attachment, device: string, b: Batch, fgen: Record<string, number>, via: "account" | "doc" = "account"): Promise<BatchOut> {
    this.admit(att.account, true);
    if (b.owner !== undefined && b.owner !== this.get("account_hash")) throw new SyncError("unknown_doc", "documents shared with you come in phase 3");
    this.notPlain(b.doc);
    this.sealedOnly(b);
    const wait = this.batches.take();
    if (wait) throw new SyncError("rate", "too many batches", { retry_after: wait });
    // (the batch's whole charge, the most its document's total can grow by, held against the budget: r9 §5.7 and
    // sync-server §6.1. From the envelopes as the document stores them; malformed ones are refused, holding nothing.
    // It still holds a clients row per client, though their claims charged them (2b-3): at most a little more, for
    // the call only, since the document's answered total replaces the hold)
    const charge = batchCharge(JSON.stringify(b.patches), b.body.length, fieldsBytes({ author: "person", writer: `session:${device}`, device }), `session:${device}`);
    // (a batch makes no document and no client: a claim made both (r9 §5.8), so a document with no row has no
    // client yet; a deleted one is gone)
    const row = this.one("SELECT kind, deleted FROM docs WHERE doc = ?", b.doc);
    if (!row) throw new SyncError("unknown_client", "claim the client first", { client: clientOf(b.patches[0].id) });
    if (row.deleted !== null && row.deleted !== undefined) throw new SyncError("unknown_doc", "this document was deleted");
    // (a document its first claim made has no kind: the first batch that names one gives it)
    if (b.kind && !row.kind) this.sql.exec("UPDATE docs SET kind = ? WHERE doc = ? AND kind = ''", b.kind, b.doc);
    return this.heldForward(att, b.doc, charge, b.epoch, b, (doc, expires, session) => doc.batch({ account: att.account, writer: `session:${device}`, author: "person", device, batch: b, fgen, pin_expires: expires, session, release: releaseOf(att), via, ...(this.snapshotsOn() && att.conn ? { conn: att.conn } : {}) }));
  }

  /**
   * A claim (r9 §5.8): admitted as a batch is (the session, writability, a rate), refused as stale_epoch before any
   * state or hold if it names an epoch the document is past (a document not made yet is in epoch 1), so a stale claim
   * holds no bytes; then the claim makes the document if it is the first (its whole fixed charge held, as ensureDoc
   * does), and its row's charge is held until the document answers.
   */
  private async docClaim(att: Attachment, device: string, c: DocClaim): Promise<{ client: string; fgen: number; next_cseq: number }> {
    this.admit(att.account, true);
    if (c.owner !== undefined && c.owner !== this.get("account_hash")) throw new SyncError("unknown_doc", "documents shared with you come in phase 3");
    this.notPlain(c.doc);
    this.epochFirst(c.doc, c.epoch);
    const wait = this.claims.take();
    if (wait) throw new SyncError("rate", "too many claims", { retry_after: wait });
    const writer = `session:${device}`;
    await this.ensureDoc(c.doc, "", releaseOf(att));
    const caps = docCaps(this.limitsNow()?.sync);
    // (the row's charge, as its first batch will leave it; as a legacy document's, the larger, since the account
    // doesn't know the schema, as batchCharge does)
    const out = await this.heldCall<ClaimOut>(att.account, c.doc, clientsCharge(c.client, writer, "", true), (doc, expires) =>
      doc.claim({ account: att.account, writer, epoch: c.epoch, client: c.client, claims_unused: caps.claims_unused, expires, release: releaseOf(att) }));
    return { client: out.client, fgen: out.fgen, next_cseq: out.next_cseq };
  }
  /**
   * A fence (r9 §5.8): admitted as a claim is, and at most one a second per document per writer; a document with no
   * row has no client, so every one named is absent (terminal).  It changes no charge: fgen is in the client's row.
   */
  private async docFence(att: Attachment, device: string, f: DocFence): Promise<FenceOut> {
    this.admit(att.account, true);
    if (f.owner !== undefined && f.owner !== this.get("account_hash")) throw new SyncError("unknown_doc", "documents shared with you come in phase 3");
    this.notPlain(f.doc);
    this.epochFirst(f.doc, f.epoch);
    const writer = `session:${device}`;
    const key = `${f.doc}:${writer}`, now = Date.now(), gap = 1000 / CLAIM_BOUNDS.fencesPerSecond;
    for (const [k, t] of this.fences) if (now - t >= gap) this.fences.delete(k);
    const last = this.fences.get(key);
    if (last !== undefined) throw new SyncError("rate", "too many fences", { retry_after: Math.max(1, Math.ceil(gap - (now - last))) });
    this.fences.set(key, now);
    const row = this.one("SELECT deleted FROM docs WHERE doc = ?", f.doc);
    if (!row) return { clients: f.clients.map((x) => ({ client: x.client, absent: true as const })) };
    if (row.deleted !== null && row.deleted !== undefined) throw new SyncError("unknown_doc", "this document was deleted");
    const expires = Date.now() + this.pinMs();
    return unwrap(await this.forwarding(f.doc, expires, (stub, exp) => stub.docFence({ account: att.account, writer, epoch: f.epoch, clients: f.clients, expires: exp, release: releaseOf(att) })));
  }
  /**
   * A snapshot (design §4.7; 2b r4 §3.3, r1 §3.1): from the owner's own session (never a grant), on a deployment whose
   * switch is on (SYNC_SNAPSHOTS = "on": off by default, and to stay off until core.lock includes the client's 2d,
   * which reads them: a deploy-time check, the coordinator's).  Its row and the table's first pages are held (both always,
   * as the account can't know whether the table exists, 2b r4 §5.1), its blob pinned as `snapshot:<at_seq>` in the
   * document's epoch as recorded here, then forwarded; the document decides, and prunes to the effective K.
   */
  private async snapshot(att: Attachment, s: Snapshot): Promise<SnapshotOut> {
    this.admit(att.account, true);
    if (s.owner !== undefined && s.owner !== this.get("account_hash")) throw new SyncError("unknown_doc", "documents shared with you come in phase 3");
    this.notPlain(s.doc);
    if (!this.snapshotsOn()) throw new SyncError("unavailable", "snapshots aren't taken on this deployment yet", { why: "snapshots_off" });
    const row = this.one("SELECT epoch, deleted FROM docs WHERE doc = ?", s.doc);
    if (!row || (row.deleted !== null && row.deleted !== undefined)) throw new SyncError("unknown_doc", "no such document");
    const epoch = Number(row.epoch);
    const kept = docCaps(this.limitsNow()?.sync).snapshots_kept;
    const bytes = snapshotCharge(true) + snapshotsTableCharge(true);
    await this.room(bytes, "document");
    this.admit(att.account, true);
    const expires = Date.now() + this.pinMs();
    const held = this.hold(s.doc, bytes, expires);
    let keys: PinKey[];
    try {
      this.heldSize(s.sha256, s.bytes);
      keys = this.pinRefs(s.doc, epoch, [{ ref: `snapshot:${s.at_seq}`, sha256: s.sha256 }], expires);
    } catch (e) {
      this.unhold(held);
      throw e;
    }
    try {
      return this.answered(held, s.doc, await this.forward<SnapshotOut>(s.doc, keys, expires, (d) => d.snapshot({ account: att.account, release: releaseOf(att), epoch, at_seq: s.at_seq, sha256: s.sha256, bytes: s.bytes, kept, pin_expires: expires }), () => this.unhold(held)));
    } catch (e) {
      if (this.one("SELECT 1 AS x FROM batch_holds WHERE id = ?", held)) this.wakeBy(expires + this.settleMs() + 1);
      throw e;
    }
  }
  /** Whether this deployment takes snapshots (its SYNC_SNAPSHOTS switch; tests may set it per instance). */
  private snapshotsOverride: boolean | null = null;
  private snapshotsOn(): boolean {
    return this.snapshotsOverride ?? (this.env as { SYNC_SNAPSHOTS?: string }).SYNC_SNAPSHOTS === "on";
  }
  /** Tests only: the snapshots switch for this instance (null: the deployment's). */
  async testSnapshots(a: { on: boolean | null }): Promise<void> {
    if (testMode(this.env)) this.snapshotsOverride = a.on;
  }
  /**
   * A claim or fence for an epoch the document is past, or for any but epoch 1 of a document not made yet: refused
   * as stale_epoch here, before any state or hold (2b r4 §2.4), from docs.epoch, which only rises.  A later epoch
   * than the one recorded goes on to the document, the authority, since a lost clear answer can leave this behind.
   */
  private epochFirst(doc: string, epoch: number) {
    const row = this.one("SELECT epoch, head_seq FROM docs WHERE doc = ? AND deleted IS NULL", doc);
    const cur = row ? Number(row.epoch) : 1, seq = row ? Number(row.head_seq) : 0;
    if (row ? epoch < cur : epoch !== 1) throw new SyncError("stale_epoch", "this claim or fence is for another epoch of the document", { epoch: cur, head: { epoch: cur, seq } });
  }
  /**
   * Hold `bytes` and call the document (a claim): the hold goes when it answers (its total replaces it) or refuses;
   * a lost answer keeps it until settleHolds asks the document, as for a batch.  No blobs, so no pins.
   */
  private async heldCall<T extends { head: Head; total: number; total_rev: number }>(account: string, doc: string, bytes: number, call: (d: ReturnType<SyncAccount["docStub"]>, expires: number) => Promise<Result<T>>): Promise<T> {
    await this.room(bytes, "document");
    this.admit(account, true);
    const expires = Date.now() + this.pinMs();
    const held = this.hold(doc, bytes, expires);
    let r: Result<T>;
    try {
      r = await this.forwarding(doc, expires, (stub, exp) => call(stub, exp));
    } catch (e) {
      this.wakeBy(expires + this.settleMs() + 1);
      throw new SyncError("busy", "the document didn't answer; send again");
    }
    if ("error" in r) {
      this.unhold(held);
      return unwrap(r);
    }
    this.ctx.storage.transactionSync(() => {
      this.noteHead(doc, r.ok);
      this.unhold(held);
    });
    return r.ok;
  }
  /**
   * Hold `bytes` against the budget, pin the batch's blobs, and forward it
   * (§6.1).  A refusal before the forward (pinning) gives the hold back at
   * once: nothing can commit (CORR-97A-3).  Any failure after the forward
   * began, with the hold still open, wakes the alarm for its due time, when
   * the document's total replaces it.
   */
  private async heldForward(att: Attachment, doc: string, bytes: number, epoch: number, pinned: Batch, call: (d: ReturnType<SyncAccount["docStub"]>, expires: number, session: SessionIn) => Promise<Result<BatchOut>>): Promise<BatchOut> {
    await this.room(bytes, "document");
    // (tests only: held after the last await, before the checks below)
    await gate(this.env, "forward-checks");
    // (after every await, before anything is held or sent: still this account, still writable; a plan
    // fetched just now may have made it read-only, CORR-445-2)
    this.admit(att.account, true);
    // (and still this session (S07): checked here, and the document recorded as one this session wrote to, in the same
    // synchronous step that sends the forward, with no await between. A revoke then either comes first (refused here)
    // or finds this document and fences it, and the document refuses the forward if the fence arrives first)
    this.sessionHeld(att);
    this.sql.exec("INSERT INTO ticket_docs (session_hash, doc, expires) VALUES (?, ?, ?) ON CONFLICT(session_hash, doc) DO UPDATE SET expires = max(expires, excluded.expires)", att.session, doc, att.expires);
    const session: SessionIn = { hash: att.session, expires: att.expires };
    const expires = Date.now() + this.pinMs();
    const held = this.hold(doc, bytes, expires);
    let keys: PinKey[];
    try {
      keys = this.pin(doc, epoch, pinned, expires);
    } catch (e) {
      this.unhold(held);
      throw e;
    }
    try {
      return this.answered(held, doc, await this.forward(doc, keys, expires, (d) => call(d, expires, session), () => this.unhold(held)));
    } catch (e) {
      if (this.one("SELECT 1 AS x FROM batch_holds WHERE id = ?", held)) this.wakeBy(expires + this.settleMs() + 1);
      throw e;
    }
  }
  /** The document answered: its total replaces the hold, in one step (no moment counts neither). */
  private answered<T extends { head: Head; total: number; total_rev?: number }>(held: string, doc: string, out: T): T {
    this.noteHead(doc, out);
    this.unhold(held);
    return out;
  }
  /**
   * Send a pinned batch to its document.  An answer (accepted or refused)
   * ends this attempt on its pins, which are then decided from the
   * document; a thrown error is a lost answer, which leaves the attempt in
   * flight until its pins lapse, when the alarm decides them (§4.3).
   */
  private async forward<T>(doc: string, keys: PinKey[], expires: number, call: (d: ReturnType<SyncAccount["docStub"]>) => Promise<Result<T>>, refused?: () => void): Promise<T> {
    let r: Result<T>;
    try {
      r = await this.forwarding(doc, expires, (stub) => call(stub));
    } catch (e) {
      // (a lost answer: a hold stays until the attempt can't commit, then the alarm asks the document;
      // nothing else would wake it then)
      const h = this.one("SELECT MIN(due) AS t FROM batch_holds WHERE doc = ?", doc)?.t;
      if (h !== null && h !== undefined) this.wakeBy(Number(h));
      throw new SyncError("busy", "the document didn't answer; send again");
    }
    // (refused: nothing was stored, so a hold goes at once)
    if ("error" in r) refused?.();
    this.ctx.storage.transactionSync(() => {
      for (const k of keys) this.sql.exec("UPDATE pins SET inflight = max(0, inflight - 1) WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k.doc, k.epoch, k.ref, k.sha256);
    });
    await this.decidePins(doc, keys);
    return unwrap(r);
  }
  /**
   * The document's head and bytes, as it said them: only ever forward,
   * (epoch, seq), and the bytes are the document's own total, so a reply
   * that arrives late, or a resend's, can't move them back (CORR-321-2).
   */
  /**
   * A document's answer (or its info, or its own report): the head moves only
   * forward (CORR-321-2), and the total is installed only if its revision is
   * newer than the one recorded (CORR-SYNC13-2), so an equal-head change (a
   * release drain, a recount, a fresh document) lands, and a late answer never
   * overwrites a newer total.  In the caller's transaction, if it has one.
   */
  private noteHead(doc: string, out: { head: Head; total: number; total_rev?: number }) {
    this.ensureDocsRev();
    this.sql.exec(
      "UPDATE docs SET head_seq = ?, epoch = ? WHERE doc = ? AND (epoch < ? OR (epoch = ? AND head_seq < ?))",
      out.head.seq, out.head.epoch, doc, out.head.epoch, out.head.epoch, out.head.seq,
    );
    if (out.total_rev === undefined) return;
    const before = this.one("SELECT bytes, total_rev FROM docs WHERE doc = ? AND deleted IS NULL", doc);
    if (!before || Number(before.total_rev) >= out.total_rev) return;
    this.sql.exec("UPDATE docs SET bytes = ?, total_rev = ? WHERE doc = ?", out.total, out.total_rev, doc);
    // (the documents' bytes as one number, §6.1: changed with the row)
    this.set("docs_bytes", Math.max(0, this.docsBytes() + out.total - Number(before.bytes)));
  }
  /** The plan as last fetched, if any. */
  private limitsNow(): Limits | null {
    this.revokeTestPlan();
    const v = this.get("limits");
    return v ? (JSON.parse(v) as Limits) : null;
  }
  /** docs.total_rev, added to an account made before it (lazily, once per instance). */
  private docsRev = false;
  private ensureDocsRev() {
    if (this.docsRev) return;
    try {
      this.sql.exec("SELECT total_rev FROM docs LIMIT 0");
    } catch {
      this.sql.exec("ALTER TABLE docs ADD COLUMN total_rev INTEGER NOT NULL DEFAULT 0");
    }
    this.docsRev = true;
  }
  /**
   * A document's report of a total no answer carried (its release drain, or the end of its recount): installed
   * by revision, exactly as an answer's (CORR-SYNC13-2).  Idempotent; a stale one changes nothing.
   */
  async noteTotal(a: { doc: string; head: Head; total: number; total_rev: number }): Promise<{ ok: true }> {
    if (!this.exists()) return { ok: true };
    this.ctx.storage.transactionSync(() => this.noteHead(a.doc, a));
    return { ok: true };
  }


  private async clear(att: Attachment, device: string, m: Record<string, unknown>): Promise<BatchOut> {
    this.admit(att.account, true);
    if (!isDocId(m.doc)) throw new SyncError("invalid", "doc");
    const expect = checkHead(m.expect_head, "clear: expect_head");
    const rf = fields(m.root, ["patches", "body"], "clear: root");
    const root = checkBatch({ doc: m.doc, epoch: expect.epoch + 1, patches: rf.patches, body: rf.body });
    this.notPlain(m.doc);
    // (a clear's root is a notebook's patch too: an end-to-end account's is sealed, as a batch's are)
    this.sealedOnly(root);
    const fgen = fgenOf(m.fgen, root);
    const writer = `session:${device}`;
    // (the root's whole charge held, as a batch's, with its client's new-epoch row (batchCharge holds one clients row
    // a client: 2b r4 §2.4 step 3): the old epoch's go only once the document says so, §6.1, r9 §5.7)
    const charge = batchCharge(JSON.stringify(root.patches), root.body.length, fieldsBytes({ author: "person", writer, device }), writer);
    const row = this.one("SELECT deleted FROM docs WHERE doc = ?", m.doc);
    if (!row || (row.deleted !== null && row.deleted !== undefined)) throw new SyncError("unknown_doc", "no such document");
    return this.heldForward(att, m.doc, charge, expect.epoch + 1, root, (doc, expires, session) => doc.clear({ account: att.account, writer, author: "person", device, expect_head: expect, root, fgen, session, release: releaseOf(att), pin_expires: expires }));
  }

  // ---- document sockets (§2)

  /**
   * A batch from one of this account's document sockets: decided exactly
   * as one from the account socket (the session not revoked, the rates,
   * blobs pinned, the head recorded here), so a document socket is no way
   * around any of them (LIMIT-6D6-1, CORR-6D6-2, CORR-6D6-3).
   */
  async socketBatch(a: { account: string; session: string; expires: number; device: string; batch: Record<string, unknown>; release?: unknown }): Promise<Result<BatchOut>> {
    // (the document socket's release: its ticket's, from the account socket that minted it (census r3 §2))
    const release = releaseOf(a);
    return attemptAsync(async () => {
      if (!isNat(a.expires)) throw new SyncError("invalid", "expires");
      if (this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", a.session)) throw new SyncError("forbidden", "this session was ended");
      await this.admitAtReceipt(release);
      const b = checkBatch(a.batch);
      // (the document socket's session and its end, as that socket last checked them: the forward is fenced and ends
      // with it, as an account socket's is, S07)
      const out = await this.batch({ account: a.account, session: a.session, expires: a.expires, checked: Date.now(), release }, a.device, b, fgenOf(a.batch.fgen, b), "doc");
      // (for a resend with nothing new too, as an account socket's batch)
      this.changed(null, b.doc, out.head, a.device);
      return out;
    }).catch((e) => { const r = floorResult(e); if (r) return r; throw e; });
  }

  /**
   * A claim or fence from one of this account's document sockets (r9 §5.8: an `rw` document socket, never `ro`, never
   * a grant): decided exactly as one from the account socket, so a document socket is no way around its checks.
   */
  async socketDocCall(a: { account: string; session: string; device: string; message: Record<string, unknown>; release?: unknown }): Promise<Result<{ claim: { client: string; fgen: number; next_cseq: number } } | { fence: FenceOut }>> {
    const release = releaseOf(a);
    return attemptAsync(async () => {
      if (this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", a.session)) throw new SyncError("forbidden", "this session was ended");
      await this.admitAtReceipt(release);
      const att = { account: a.account, session: a.session, expires: Infinity, checked: Date.now(), release };
      if (a.message.t === "doc_claim") return { claim: await this.docClaim(att, a.device, docCheck(() => checkDocClaim(a.message))) };
      return { fence: await this.docFence(att, a.device, docCheck(() => checkDocFence(a.message))) };
    }).catch((e) => { const r = floorResult(e); if (r) return r; throw e; });
  }

  private leaseMs(): number {
    // (tests: 1 s, or SYNC_TEST_LEASE_MS for a row that waits past a socket's stored end with no recheck between)
    return testMode(this.env) ? Number((this.env as { SYNC_TEST_LEASE_MS?: string }).SYNC_TEST_LEASE_MS) || 1000 : LEASE_MS;
  }
  /** A ticket for a document socket: used once, within TICKET_MS, by this session only. */
  private ticket(att: Attachment, device: string, doc: unknown): { ticket: string; expires: number } {
    this.admit(att.account, false);
    // (issued at a rate, per session and per account, whether or not they are used: LIMIT-6D6-3)
    const wait = Math.max(this.ticketsAll.take(), this.ticketBucket(att.session).take());
    if (wait) throw new SyncError("rate", "too many tickets", { retry_after: wait });
    this.notPlain(doc);
    if (!isDocId(doc) || !this.one("SELECT 1 AS x FROM docs WHERE doc = ? AND deleted IS NULL", doc)) throw new SyncError("unknown_doc", "no such document");
    const now = Date.now();
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM tickets WHERE expires < ?", now);
      if (Number(this.one("SELECT COUNT(*) AS n FROM tickets WHERE session_hash = ?", att.session)!.n) >= LIMITS.ticketsPerSession) throw new SyncError("busy", "too many tickets unused");
      const nonce = randomHex(16);
      const expires = now + TICKET_MS;
      // (the ticket carries its account socket's release, the exact pair hello gave it (none: NULL, n 0); a document
      // socket made from it has no other, and every write on it is checked at its own commit: a ticket never admits)
      const rel = releaseOf(att);
      this.sql.exec("INSERT INTO tickets (nonce, session_hash, device, doc, expires, release) VALUES (?, ?, ?, ?, ?, ?)", nonce, att.session, device, doc, expires, rel.n > 0 ? JSON.stringify(rel) : null);
      // (where a revoke of this session must reach, until the session itself would have ended)
      this.sql.exec("INSERT INTO ticket_docs (session_hash, doc, expires) VALUES (?, ?, ?) ON CONFLICT(session_hash, doc) DO UPDATE SET expires = max(expires, excluded.expires)", att.session, doc, att.expires);
      return { ticket: nonce, expires };
    });
  }

  /**
   * Redeem a ticket (from the document object, at its socket's upgrade), in
   * one transaction: it exists, is for this document, account and session,
   * hasn't expired, and its session isn't revoked; it is used up; and the
   * socket takes a lease within the account's and the session's limits.
   */
  async redeem(a: { nonce: string; doc: string; account: string; session: string }): Promise<Result<{ socket: string; device: string; session_expires: number; minted_at: number; release: Release }>> {
    const r = this.redeemNow(a);
    // (the test seam: an answer held after the redemption commits, for a reviewer's revoke race)
    if (this.redeemGate) {
      const g = this.redeemGate;
      this.redeemGate = null;
      this.redeemWaiting = true;
      await g.wait;
      this.redeemWaiting = false;
    }
    return r;
  }
  private redeemGate: { wait: Promise<void>; open: () => void } | null = null;
  /** Tests only: hold the next redemption's answer until released. */
  async holdRedeem(a: { release?: boolean }): Promise<void> {
    if (!testMode(this.env)) return;
    if (a.release) return void this.heldRedeem?.open();
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    this.redeemGate = { wait, open };
    this.heldRedeem = this.redeemGate;
  }
  private heldRedeem: { wait: Promise<void>; open: () => void } | null = null;
  /** Tests only: whether a redemption's answer is waiting at the held gate now (the arrival witness, not a sleep). */
  private redeemWaiting = false;
  async redeemHeld(): Promise<boolean> {
    return testMode(this.env) && this.redeemWaiting;
  }
  private redeemNow(a: { nonce: string; doc: string; account: string; session: string }): Result<{ socket: string; device: string; session_expires: number; minted_at: number; release: Release }> {
    return attempt(() => this.ctx.storage.transactionSync(() => {
      const now = Date.now();
      this.admit(a.account, false);
      const t = typeof a.nonce === "string" && /^[0-9a-f]{32}$/.test(a.nonce) ? this.one("SELECT session_hash, device, doc, expires, release FROM tickets WHERE nonce = ?", a.nonce) : undefined;
      if (!t || t.doc !== a.doc || t.session_hash !== a.session || Number(t.expires) < now) throw new SyncError("forbidden", "not a valid ticket");
      this.notPlain(a.doc);
      this.sql.exec("DELETE FROM tickets WHERE nonce = ?", a.nonce);
      if (this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", a.session)) throw new SyncError("forbidden", "this session was ended");
      if (Number(this.one("SELECT COUNT(*) AS n FROM doc_sockets WHERE expires > ?", now)!.n) >= LIMITS.docSocketsPerAccount) throw new SyncError("busy", "too many document sockets for this account");
      if (Number(this.one("SELECT COUNT(*) AS n FROM doc_sockets WHERE session_hash = ? AND expires > ?", a.session, now)!.n) >= LIMITS.docSocketsPerSession) throw new SyncError("busy", "too many document sockets for this session");
      const socket = randomHex(16);
      this.sql.exec("INSERT INTO doc_sockets (socket, doc, session_hash, expires) VALUES (?, ?, ?, ?)", socket, a.doc, a.session, now + this.leaseMs());
      const te = this.one("SELECT expires FROM ticket_docs WHERE session_hash = ? AND doc = ?", a.session, a.doc);
      // (minted_at: when this account issued the ticket, by its own clock, for a document's fence overflow check)
      // (the ticket's release, validated again: a NULL (a legacy ticket) or a malformed one is no release, n 0)
      let release: Release = NO_RELEASE;
      try { release = typeof t.release === "string" ? releaseOf({ release: JSON.parse(t.release) }) : NO_RELEASE; } catch {}
      return { socket, device: String(t.device), session_expires: Number(te?.expires ?? now), minted_at: Number(t.expires) - TICKET_MS, release };
    }));
  }

  /** Renew a document socket's lease, or release it (LIMIT-D817-4); a lease that has ended can't be renewed. */
  async lease(a: { socket: string; session?: string; release?: boolean }): Promise<Result<null>> {
    return attempt(() => {
      if (!this.exists()) throw new SyncError("forbidden", "no account");
      if (a.release) {
        this.sql.exec("DELETE FROM doc_sockets WHERE socket = ?", a.socket);
        return null;
      }
      const now = Date.now();
      const r = this.one("SELECT session_hash, doc FROM doc_sockets WHERE socket = ? AND expires > ?", a.socket, now);
      if (r) this.notPlain(r.doc);
      // (the socket's own session, when the document names it: a revoke deletes the lease's row, and with it whose it was)
      const session = r?.session_hash ?? a.session;
      const revoked = session !== undefined && this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", session);
      // (`lapsed`: nothing was revoked, the socket was only quiet for longer than its lease; it may connect again)
      if (!r || revoked) throw new SyncError("forbidden", "this socket's lease ended", { lapsed: !revoked && a.session !== undefined });
      this.sql.exec("UPDATE doc_sockets SET expires = ? WHERE socket = ?", now + this.leaseMs(), a.socket);
      return null;
    });
  }

  /** Tell the account's other sockets that a document changed (§5.2). */
  private changed(from: WebSocket | null, doc: string, head: Head, device: string) {
    for (const ws of this.ctx.getWebSockets()) if (ws !== from) send(ws, { t: "changed", owner: this.get("account_hash"), doc, head, by_device: device });
  }

  // ---- limits (§6)

  /**
   * The account's limits, from the sources this deployment has: a DEV test account's fixed plan, the interim plan
   * (or a "local" deployment's own), and on DEV (SHARE_DEV "1") its fixed plan, a stored one counting for
   * LIMITS_TTL_MS after it was stored; null if nothing is known.
   */
  private async limits(): Promise<Limits | null> {
    // (a plan stored from a source that no longer exists is no plan: the current source decides, dropLegacyPlan)
    this.dropLegacyPlan();
    // (a DEV test account: the fixed plan, stored as any plan is and marked as the test list's, so every reader sees it
    // and it lasts only while the test list's guard holds.  Stored as any plan is: storeLimits, then the alarm armed,
    // which gives back what a lower limit leaves the claim holding, CORR-BDA-1)
    this.revokeTestPlan(noPlanSource(this.env));
    const own = this.get("account_id");
    // (no plan source but the interim list: DEV's fixed plan while the account is listed, asked again at most every
    // EMAIL_RECHECK_MS; listed no longer, any stored plan goes; D1 unable to say, only an email plan still fresh stands)
    if (own && !testPlan(this.env, own) && noPlanSource(this.env)) return this.emailLimits(own);
    if (own && testPlan(this.env, own)) {
      if (this.get("limits") !== JSON.stringify(DEV_LIMITS) || this.get("limits_source") !== "test") {
        this.storeLimits(DEV_LIMITS, Date.now(), Date.now(), "test");
        this.arm();
      }
      this.set("limits_fetched", Date.now());
      return DEV_LIMITS;
    }
    const cached = this.get("limits");
    const fetched = Number(this.get("limits_fetched") ?? 0);
    if (cached && Date.now() - fetched < (testMode(this.env) ? 1000 : LIMITS_TTL_MS)) return JSON.parse(cached);
    // (tests only: the plan a test entry's seam gives, share/server.ts seamPlan, applied as a plan source's is; never in
    // production, where no seam is installed)
    const t = await seamPlan(this.env, this.get("account_id")!);
    // (no plan source to ask: DEV's fixed plan where SHARE_DEV is "1", stored as the account's plan, so every reader
    // (status, the caps, retention) sees the plan DEV gives, never an older one; else what is stored, else none)
    if (t === undefined) {
      if (this.env.SHARE_DEV !== "1") return cached ? JSON.parse(cached) : null;
      if (this.exists()) {
        if (cached !== JSON.stringify(DEV_LIMITS) || this.get("limits_source") !== "plan") {
          this.storeLimits(DEV_LIMITS, Date.now(), Date.now(), "plan");
          this.arm();
        }
        this.set("limits_fetched", Date.now());
      }
      return DEV_LIMITS;
    }
    try {
      if (t === null) throw new Error("no plan");
      const l = checkLimits(t);
      // (the plan as the source gives it now stands: with CoCalc's signed plan notice removed, nothing else stores one
      // meanwhile that a newer `issued` would have to protect, so the old newer-notice rule, CORR-5E2-3, is gone)
      this.storeLimits(l, l.issued ?? Date.now());
      this.set("limits_fetched", Date.now());
      // (a lower limit can leave the claim holding more than fits: the alarm gives it back, CORR-BDA-1)
      this.arm();
      return l;
    } catch {
      // (the plan stored now, not the one read before the await)
      const now = this.get("limits");
      return now ? JSON.parse(now) : null;
    }
  }
  /**
   * The interim plan (not DEV): DEV's fixed plan, stored as from the list (limits_source "email"), while
   * emailListed says the account is listed; asked again once the stored one is older than EMAIL_RECHECK_MS, or always
   * with `recheck` (status and enable).  Listed no
   * longer (removed from SYNC_EMAILS, its address changed or no longer verified): whatever plan is stored goes, as a
   * test plan's does, so a stale id still in SYNC_ACCOUNTS keeps nothing.  D1 unable to say: nothing new is granted,
   * and a stored email plan stands only until EMAIL_PLAN_TTL_MS after it was last confirmed (revokeEmailPlan).
   */
  private async emailLimits(own: string, recheck = false): Promise<Limits | null> {
    // (a plan from a source that no longer exists counts as the lists' own, unconfirmed: dropLegacyPlan)
    this.dropLegacyPlan();
    // (a deployment whose sign-in is its own: its configured plan, the same for every account, never an email list)
    if (localMode(this.env)) return this.localLimits(own);
    const fresh = !recheck && this.get("limits_source") === "email" && Date.now() - Number(this.get("limits_fetched") ?? 0) < (testMode(this.env) ? 0 : EMAIL_RECHECK_MS);
    if (fresh) return this.limitsNow();
    const r = await interimPlan(this.env, own);
    if (typeof r === "object") {
      const plan = r.plan;
      if (this.get("limits") !== JSON.stringify(plan) || this.get("limits_source") !== "email") {
        this.storeLimits(plan, Date.now(), Date.now(), "email");
        this.arm();
      }
      this.set("limits_fetched", Date.now());
      return plan;
    }
    if (r === "not") {
      // (listed no longer, by either source: a registered account that held an interim plan keeps it with sync off, as
      // a lapsed membership does (§6.2): read-only, its downloads still served, the retention clock started; listed
      // again before the deadline, writes return.  With SYNC_ADMIT "all" admission never closes, so this is what ends
      // writes (Codex #4692 r1 item 1).  Any other plan stored goes, as before.)
      const lapsed = this.lapseEmailPlan();
      if (lapsed) {
        this.set("limits_fetched", Date.now());
        return lapsed;
      }
      if (this.get("limits")) this.dropPlan();
      return null;
    }
    // (the lists unable to say: a stored interim plan stands until EMAIL_PLAN_TTL_MS after it was last confirmed, then
    // lapses to read-only (revokeEmailPlan); nothing new is granted)
    this.revokeEmailPlan();
    return this.get("limits_source") === "email" ? this.get("limits") ? (JSON.parse(this.get("limits")!) as Limits) : null : null;
  }
  /** With AUTH_PROVIDER "local": the configured plan (localPlan), stored as this account's while it is valid; invalid or
   * missing, any stored plan goes and none is granted (fail closed). */
  private async localLimits(own: string): Promise<Limits | null> {
    const o = await accountOverride(this.env, own);
    // (D1 unable to say: the plan stored from the last answer stands; none stored, none granted)
    if (o === "unknown") return this.get("limits_source") === "local" ? this.limitsNow() : null;
    const l = localPlan(this.env, o);
    if (!l) {
      if (this.get("limits")) this.dropPlan();
      return null;
    }
    if (this.get("limits") !== JSON.stringify(l) || this.get("limits_source") !== "local") {
      this.storeLimits(l, Date.now(), Date.now(), "local");
      this.arm();
    }
    return l;
  }
  /** The plan of an account not registered here, stored nowhere: null if no source gives one (§6). */
  private async planOf(account: string): Promise<Limits | null> {
    const env = this.env;
    if (localMode(env)) return localPlan(env, await accountOverride(env, account));
    if (testPlan(env, account)) return DEV_LIMITS;
    if (noPlanSource(env)) {
      const r = await interimPlan(env, account);
      return typeof r === "object" ? r.plan : null;
    }
    // (tests only: the plan a test entry's seam gives, share/server.ts seamPlan)
    const t = await seamPlan(env, account);
    if (t !== undefined) {
      try {
        return t === null ? null : checkLimits(t);
      } catch {
        return null;
      }
    }
    return env.SHARE_DEV === "1" ? DEV_LIMITS : null;
  }
  private used(): number {
    return Number(this.get("used_bytes") ?? 0);
  }
  private addUsed(n: number) {
    this.set("used_bytes", Math.max(0, this.used() + n));
  }

  // ---- the one storage budget (§6.1)
  //
  // Sharing and sync share the account's storage_bytes, L.  D1's sync_accounts.claim_bytes is the most
  // sync may use, raised only here, in chunks, by one conditional statement that counts sharing's bytes
  // too; sharing's own check counts the whole claim.  So sharing + sync <= sharing + claim, and:
  //   - files (uploads) stop at L: they must fit under blob_cap, the claim as of the last time D1 found
  //     sharing + claim <= L (every release lowers it too);
  //   - document batches may take the claim past L, into a named ceiling, max(L / 10, 50 MB), and no
  //     further, so an edit never fails abruptly at the edge;
  //   - sharing never uses the ceiling: once sync is in it, sharing's check is already over L.
  // Every raise or release goes through one chain, so this object's claim is never above D1's: a raise
  // writes D1 first, a release lowers this object's claim first.

  /** Documents' bytes: their totals as they last said them, kept as one number (§6.1). */
  private docsBytes(): number {
    const v = this.get("docs_bytes");
    if (v !== undefined) return Number(v);
    const n = Number(this.one("SELECT COALESCE(SUM(bytes), 0) AS n FROM docs")!.n);
    this.set("docs_bytes", n);
    return n;
  }
  /** docsBytes, read only: the same number, without caching it (for status, which writes nothing). */
  private docsBytesRead(): number {
    const v = this.get("docs_bytes");
    return v !== undefined ? Number(v) : Number(this.one("SELECT COALESCE(SUM(bytes), 0) AS n FROM docs")!.n);
  }
  private heldBytes(): number {
    return Number(this.get("held_bytes") ?? 0);
  }
  /** All sync holds against the budget: files and reservations, documents, batches in flight, and the outbox. */
  private syncUsed(): number {
    return this.used() + this.docsBytes() + this.heldBytes() + this.outboxBytes();
  }

  // ---- the outbox is charged (2b r4 §4.4, LIMIT-SS2B-R2-1, LIMIT-SS2B-R2-LEGACY-1): a key's bytes move from `used`
  // into its outbox row in the transaction that moves the key, and leave the budget only in the transaction that
  // deletes the row, after R2 has deleted the object.  A row of unknown size (NULL: written before this stage) counts
  // MAX_PUT, the largest object any key can hold, until the alarm's HEAD learns its size.

  /** outbox.bytes, added to an account made before it (NULL in every existing row), once per instance, outside any transaction. */
  private outboxCol = false;
  private ensureOutboxBytes() {
    if (this.outboxCol || !this.exists()) return;
    try {
      this.sql.exec("SELECT bytes FROM outbox LIMIT 0");
    } catch {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE outbox ADD COLUMN bytes INTEGER");
        this.sql.exec("DELETE FROM meta WHERE k = 'outbox_bytes'");
      });
    }
    this.outboxCol = true;
  }
  /** The outbox's charge, kept as one number (counted from the rows when it isn't kept yet). */
  private outboxBytes(): number {
    const v = this.get("outbox_bytes");
    if (v !== undefined) return Number(v);
    if (!this.outboxCol) return this.outboxBytesRead();
    const n = Number(this.one("SELECT COALESCE(SUM(COALESCE(bytes, ?)), 0) AS n FROM outbox", MAX_PUT)!.n);
    this.set("outbox_bytes", n);
    return n;
  }
  /** outboxBytes, read only (for status, which writes nothing, and before the column is added: every row unknown). */
  private outboxBytesRead(): number {
    const v = this.get("outbox_bytes");
    if (v !== undefined) return Number(v);
    try {
      return Number(this.one("SELECT COALESCE(SUM(COALESCE(bytes, ?)), 0) AS n FROM outbox", MAX_PUT)!.n);
    } catch {
      return Number(this.one("SELECT COUNT(*) AS n FROM outbox")!.n) * MAX_PUT;
    }
  }
  /**
   * A key into the outbox with its bytes, in the caller's transaction: `bytes` is what the key held, already taken
   * out of `used` (or never in it) by the caller.  A key already there keeps the larger of its known bytes and these;
   * an unknown row (NULL) becomes known.
   */
  private toOutbox(key: string, bytes: number, now: number) {
    if (!this.outboxCol) throw new Error("the outbox's bytes column isn't made yet");
    const before = this.outboxBytes();
    const had = this.one("SELECT bytes FROM outbox WHERE key = ?", key);
    if (!had) {
      this.sql.exec("INSERT INTO outbox (key, created, bytes) VALUES (?, ?, ?)", key, now, bytes);
      this.set("outbox_bytes", before + bytes);
      return;
    }
    const was = had.bytes === null || had.bytes === undefined ? null : Number(had.bytes);
    const next = Math.max(was ?? 0, bytes);
    this.sql.exec("UPDATE outbox SET bytes = ? WHERE key = ?", next, key);
    this.set("outbox_bytes", before - (was ?? MAX_PUT) + next);
  }
  /** Tests only: the outbox's rows, their keys and bytes (NULL: unknown). */
  private outboxRows(): { key: string; bytes: number | null }[] {
    if (!this.outboxCol) return [];
    return (this.sql.exec("SELECT key, bytes FROM outbox ORDER BY key LIMIT 50").toArray() as Row[]).map((r) => ({ key: String(r.key), bytes: r.bytes === null ? null : Number(r.bytes) }));
  }
  /** A key's row deleted, after R2 has deleted its object (in the caller's transaction): its charge leaves with it. */
  private outboxDone(key: string) {
    const before = this.outboxBytes();
    const had = this.one("SELECT bytes FROM outbox WHERE key = ?", key);
    if (!had) return;
    this.sql.exec("DELETE FROM outbox WHERE key = ?", key);
    this.set("outbox_bytes", before - (had.bytes === null || had.bytes === undefined ? MAX_PUT : Number(had.bytes)));
  }
  /**
   * The legacy backfill (2b r4 §4.4): up to 500 rows of unknown size HEADed a step; one found gets its exact size, one
   * absent is deleted (its object is gone).  The charge only falls.  A HEAD that fails leaves its row, and the step,
   * for the next alarm.
   */
  private async backfillOutbox(bucket: R2Bucket): Promise<void> {
    for (const o of this.sql.exec("SELECT key FROM outbox WHERE bytes IS NULL LIMIT 500").toArray() as Row[]) {
      let h: R2Object | null;
      try {
        h = await bucket.head(String(o.key));
      } catch {
        return;
      }
      this.ctx.storage.transactionSync(() => {
        const before = this.outboxBytes();
        const row = this.one("SELECT bytes FROM outbox WHERE key = ?", o.key);
        // (still unknown: a move into the outbox meanwhile made it known, and that stands)
        if (!row || (row.bytes !== null && row.bytes !== undefined)) return;
        if (h) {
          const size = Math.min(h.size, MAX_PUT);
          this.sql.exec("UPDATE outbox SET bytes = ? WHERE key = ?", size, o.key);
          this.set("outbox_bytes", before - MAX_PUT + size);
        } else {
          this.sql.exec("DELETE FROM outbox WHERE key = ?", o.key);
          this.set("outbox_bytes", before - MAX_PUT);
        }
      });
    }
  }
  private claim(): number {
    return Number(this.get("claim") ?? 0);
  }
  private blobCap(): number {
    return Math.min(this.claim(), Number(this.get("blob_cap") ?? 0));
  }
  /** The claim as of the last time D1 found sharing + claim within L plus the ceiling: what documents may use. */
  private docCap(): number {
    return Math.min(this.claim(), Number(this.get("doc_cap") ?? 0));
  }
  /**
   * Store limits.  A new storage_bytes takes effect at once: both caps go to
   * zero, so the next write has D1 check the claim against it again, and the
   * alarm gives back what no longer fits.
   */
  /**
   * A stored plan from a source that no longer exists (limits_source "cocalc", as CoCalc's limits fetch and plan notice
   * stored it, or none at all) is treated as absent, and the current source decides (never purged on its word).  With no
   * plan source but the interim lists (production), it is marked as the lists' plan, unconfirmed, so the lists are asked
   * at once: listed, it renews as an email plan does; listed no longer, it lapses as one does.  Elsewhere (DEV), the
   * plan and any read-only clock it started go, and the next read stores the current source's plan (DEV's fixed one).
   * Answers whether it found one.  No migration: an old value is rewritten here, when the account is next read.
   */
  private dropLegacyPlan(): boolean {
    if (!this.exists() || !this.get("limits") || LIVE_SOURCES.has(this.get("limits_source") ?? "")) return false;
    if (noPlanSource(this.env)) {
      this.set("limits_source", "email");
      this.set("limits_fetched", 0);
      return true;
    }
    if (this.state() !== "deleting") {
      this.sql.exec("DELETE FROM meta WHERE k IN ('readonly_since', 'readonly_received', 'purge_after')");
      if (this.state() === "readonly") this.set("state", "active");
    }
    this.set("limits_source", "plan");
    this.set("limits_fetched", 0);
    return true;
  }
  private storeLimits(l: Limits, at: number, now = Date.now(), source: "test" | "plan" | "email" | "local" = "plan") {
    const before = this.get("limits");
    if (!before || (JSON.parse(before) as Limits).storage_bytes !== l.storage_bytes) {
      this.set("blob_cap", 0);
      this.set("doc_cap", 0);
      this.set("full_until_file", 0);
      this.set("full_until_document", 0);
      this.set("limits_rev", Number(this.get("limits_rev") ?? 0) + 1);
    }
    this.set("limits", JSON.stringify(l));
    // (where the plan came from: DEV's fixed plan for a test account or for one on the interim list, a local
    // deployment's, or a plan source's ("plan"); any other stored value is a source that no longer exists:
    // dropLegacyPlan)
    this.set("limits_source", source);
    this.applyPlan(l, at, now);
  }
  /**
   * DEV's fixed plan, stored for a test account (limits_source "test"), is kept only while testPlan holds for it.
   * Once it doesn't (SHARE_DEV no longer "1", the id gone from the test list, or now in SYNC_ACCOUNTS), the plan is
   * dropped, as if none had been stored: no outage fallback, enable and status find no plan, and limits() asks CoCalc,
   * whose plan (for a real account) replaces it.  The plan's authority is what goes, not the account: what needs room
   * in the budget (an upload, a new document, a batch) is refused, a blob read of any size above zero finds a zero
   * budget, while what doesn't consult the plan (metadata and index operations, document pulls) runs as before.  The
   * caps go to zero, as for a new storage_bytes, so a raise in flight installs nothing; the claim stays held, and a
   * release D1 missed is still written by the alarm (tendClaim) (CORR-CLOUD26-1, CORR-CLOUD26-2).
   */
  private revokeTestPlan(skipEmail = false) {
    // (skipEmail: the caller asks the lists right after (limits(), the interim plan), so a stale interim plan is decided
    // by their answer, not lapsed first and restored a moment later)
    if (!skipEmail) this.revokeEmailPlan();
    if (this.get("limits_source") !== "test") return;
    const own = this.get("account_id");
    if (own && testPlan(this.env, own)) return;
    this.dropPlan();
  }
  /**
   * The interim list's plan (limits_source "email") is kept only while it was confirmed within EMAIL_PLAN_TTL_MS and
   * the deployment still has no other plan source; otherwise it is dropped exactly as a test plan is.  Synchronous, so
   * every reader of the stored plan (limitsNow, and through revokeTestPlan every place that revokes a test plan) sees
   * an unconfirmed one gone, even while D1 can't be asked.
   */
  private revokeEmailPlan() {
    if (this.get("limits_source") !== "email") return;
    // (a deployment that has a plan source now: the interim plan goes, and that source's plan replaces it)
    if (!noPlanSource(this.env)) return this.dropPlan();
    if (Date.now() - Number(this.get("limits_fetched") ?? 0) <= (testMode(this.env) ? 2000 : EMAIL_PLAN_TTL_MS)) return;
    // (unconfirmed past the TTL: never dropped, which would leave a registered account active with no plan, taking
    // writes and refusing downloads (Codex #4692 final round item 1); it lapses to read-only, and a lapsed plan stays,
    // so its downloads go on.  The next answer of the lists decides: listed again, writes return)
    if (!this.lapseEmailPlan()) this.dropPlan();
  }
  /**
   * The stored interim plan with sync off, as a lapsed membership (§6.2): read-only, downloads still served, the
   * retention clock started once.  Stored only if it changes something (a lapsed plan is kept as it is).  Returns the
   * lapsed plan, or null when there is nothing to lapse (no account, or no interim plan stored).
   */
  private lapseEmailPlan(): Limits | null {
    const prev = this.get("limits");
    if (!prev || this.get("limits_source") !== "email" || !this.exists()) return null;
    const p = JSON.parse(prev) as Limits;
    const lapsed: Limits = { ...p, sync: { ...p.sync, enabled: false, retention_days: p.sync.retention_days ?? 90 } };
    if (prev !== JSON.stringify(lapsed)) {
      this.storeLimits(lapsed, Date.now(), Date.now(), "email");
      this.arm();
    }
    return lapsed;
  }
  /** No plan stored, as if none had been: the caps to zero, so a raise in flight installs nothing (CORR-CLOUD26-1) */
  private dropPlan() {
    // (synchronous, no await: one atomic write, inside a caller's transaction or not; limits_issued, no longer written,
    // still goes from an account that has it)
    for (const k of ["limits", "limits_source", "limits_issued", "limits_fetched"]) this.sql.exec("DELETE FROM meta WHERE k = ?", k);
    this.set("blob_cap", 0);
    this.set("doc_cap", 0);
    this.set("full_until_file", 0);
    this.set("full_until_document", 0);
    this.set("limits_rev", Number(this.get("limits_rev") ?? 0) + 1);
  }

  // ---- after a membership ends (§6.2)
  //
  // A plan without sync makes the account read-only and starts a clock, once: readonly_since, the time
  // the plan says it changed (`issued`, never later than now).  A plan with sync again, before the deadline,
  // ends it.  At readonly_since + sync.retention_days (90 if the plan says nothing), the alarm runs the
  // same purge as "Delete my synced data".

  private dayMs(): number {
    return testMode(this.env) ? 1000 : 86_400_000;
  }
  /** The least notice a person gets before deletion, from when sync learns of the lapse: 14 days (1 in tests). */
  private floorDays(): number {
    return testMode(this.env) ? 1 : 14;
  }
  /**
   * When a read-only account's data is deleted, or null if it isn't
   * read-only: fixed when the lapse is recorded, never moved by later limits
   * (CORR-445-1).  It is max(issued + retention_days, received + 14 days):
   * the plan's time is authoritative, but a late plan never deletes without
   * 14 days' warning (§6.2).
   */
  private deadline(): number | null {
    const d = this.get("purge_after");
    return d === undefined ? null : Number(d);
  }
  /** `now` is the time the plan arrives (the clock, but for tests). */
  private applyPlan(l: Limits, at: number, now = Date.now()) {
    if (!this.exists()) return;
    const st = this.state();
    if (st === "deleting") return;
    const since = this.get("readonly_since");
    if (!l.sync.enabled) {
      if (since === undefined) {
        const issued = Math.min(at, now);
        const days = l.sync.retention_days ?? 90;
        this.set("readonly_since", issued);
        this.set("readonly_received", now);
        this.set("purge_after", Math.max(issued + days * this.dayMs(), now + this.floorDays() * this.dayMs()));
      }
      if (st === "active") this.set("state", "readonly");
      for (const ws of this.ctx.getWebSockets()) send(ws, { t: "error", code: "readonly", detail: { message: "this account's plan doesn't include sync: read-only", purge_after: this.deadline() } });
      this.wakeBy(this.purgeAt()!);
    } else if (since !== undefined && now < this.deadline()!) {
      // (renewed in time: the clock ends, and the account takes writes again; past the deadline, the purge stands)
      this.sql.exec("DELETE FROM meta WHERE k IN ('readonly_since', 'readonly_received', 'purge_after')");
      if (st === "readonly") this.set("state", "active");
    }
  }
  /**
   * When the purge runs: the deadline plus a delay from 0 to an hour (a
   * twenty-fourth of a day), fixed per account by its hash, never before it.
   * So a mass lapse doesn't purge everyone at once; purge_after stays the
   * deadline the person is told.
   */
  private purgeAt(): number | null {
    const d = this.deadline();
    if (d === null) return null;
    const h = parseInt(String(this.get("account_hash") ?? "0").slice(0, 8), 16) || 0;
    return d + Math.floor(((h % 1_000_000) / 1_000_000) * (this.dayMs() / 24));
  }
  /** The alarm's part: past the deadline, the account's data is deleted, as by "Delete my synced data". */
  private retain(now: number): "keep" | "purge" | "none" {
    const d = this.purgeAt();
    if (d === null || this.state() !== "readonly") return "none";
    if (now < d) return "keep";
    this.set("purge_reason", "retention");
    const rid = crypto.randomUUID();
    const generation = Number(this.get("generation"));
    this.ctx.waitUntil(this.purge({ request_id: rid, kind: "self", generation }).then((r) =>
      this.env.SHARE_DB?.prepare("UPDATE sync_accounts SET state = 'deleting', request_id = ?2, kind = 'self' WHERE account_hash = ?1 AND generation = ?3 AND state <> 'purged'")
        .bind(this.get("account_hash"), r.request_id, generation).run(),
    ).catch(() => {}));
    return "purge";
  }
  /** Where the account stands after a membership ended (§6.2): for /me. */
  private retention(): { state: string; readonly_since: number | null; purge_after: number | null } {
    const since = this.get("readonly_since");
    return { state: this.state(), readonly_since: since === undefined ? null : Number(since), purge_after: this.deadline() };
  }
  /** Tests only: a plan arriving as if the clock said `now` (CORR-445-1's boundaries, with the alarm far off). */
  async planAt(a: { limits: unknown; issued: number; now: number }): Promise<{ state: string; readonly_since: number | null; purge_after: number | null } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    this.storeLimits(checkLimits({ ...(a.limits as object), issued: a.issued }), a.issued, a.now);
    return this.retention();
  }
  /** Tests only: when the purge runs (the deadline plus this account's delay). */
  async retentionPurgeAt(): Promise<number | null> {
    return testMode(this.env) ? this.purgeAt() : null;
  }
  /** Tests only: expired reservations, as if their uploads had died and no alarm had tidied them. */
  async seedReservations(a: { n: number }): Promise<number> {
    if (!testMode(this.env) || !this.exists()) return 0;
    for (let i = 0; i < a.n; i++) this.sql.exec("INSERT INTO reservations (id, sha256, bytes, key, expires) VALUES (?, ?, 0, ?, ?)", randomHex(16), "0".repeat(64), `s/${String(this.get("account_hash")).slice(0, 32)}/seed${i}`, Date.now() - 1000);
    return Number(this.one("SELECT COUNT(*) AS n FROM reservations")!.n);
  }
  /** Tests only: one purge step, with what is left of the reservations after it. */
  async purgeStepOnce(): Promise<{ done: boolean; reservations: number } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    this.ensureOutboxBytes();
    const done = await this.purgeStep();
    return { done, reservations: this.exists() ? Number(this.one("SELECT COUNT(*) AS n FROM reservations")!.n) : 0 };
  }
  /** Tests only: the plan as a reader that consults no source sees it (limitsNow: the TTL applied), or null. */
  /**
   * Tests only: the stored plan's meta rows (limits, limits_source, limits_fetched, readonly_since, purge_after, state),
   * read; with `set`, first written as given (null deletes the row), as an older version left them (a plan from a source
   * that no longer exists, a read-only clock it started).
   */
  async testPlanMeta(a: { set?: Record<string, string | number | null> } = {}): Promise<Record<string, string | null> | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    const keys = ["limits", "limits_source", "limits_fetched", "readonly_since", "readonly_received", "purge_after", "state"];
    for (const [k, v] of Object.entries(a.set ?? {})) {
      if (!keys.includes(k)) throw new Error("not a plan meta row: " + k);
      if (v === null) this.sql.exec("DELETE FROM meta WHERE k = ?", k);
      else this.set(k, v);
    }
    return Object.fromEntries(keys.map((k) => [k, this.get(k) ?? null]));
  }
  async testLimitsNow(): Promise<Limits | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return this.limitsNow();
  }
  /** Tests only: the plan asked again now, as limits() asks it once its TTL has passed (a test's setPlan then applies
   * at once, as CoCalc's removed plan notice did); the plan now, or null. */
  async testReplan(): Promise<Limits | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    this.set("limits_fetched", 0);
    return this.limits();
  }
  /** Tests only: the alarm's retention decision, as if now were `at` (the interim plan's re-check included). */
  async retainAt(a: { at: number }): Promise<string | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    const r = await this.retainChecked(a.at);
    return r === "keep-going" ? this.retainLast : r;
  }
  private retainLast: string = "none";
  /**
   * The alarm's retention step at `now`.  An interim plan's lapse, at its deadline: the lists are asked again first.
   * Listed now, the lapse ends and nothing is deleted, however long it went unasked ("renewed"); the lists unable to
   * say, the purge waits an hour ("wait"); only "not" from both lets retain() run (Codex #4692 final round item 2: a
   * student relisted but idle was purged).  "purge" when a purge started (the alarm stops there), else "keep-going".
   */
  private async retainChecked(now: number): Promise<"renewed" | "wait" | "purge" | "keep-going"> {
    // (a lapse a source that no longer exists started is no lapse of the current plan's: dropLegacyPlan; on DEV it ends
    // here, on PROD the interim lists decide below, as for an email plan)
    if (this.dropLegacyPlan() && !noPlanSource(this.env)) {
      await this.limits().catch(() => null);
      if (this.state() !== "readonly") return "renewed";
    }
    if (this.state() === "readonly" && this.get("limits_source") === "email" && noPlanSource(this.env)) {
      const d = this.purgeAt(), own = this.get("account_id");
      if (d !== null && now >= d) {
        const r = own ? await interimPlan(this.env, own).catch(() => "unknown" as const) : "unknown";
        if (typeof r === "object") {
          this.storeLimits(r.plan, now, now, "email");
          if (this.state() === "readonly") {
            this.sql.exec("DELETE FROM meta WHERE k IN ('readonly_since', 'readonly_received', 'purge_after')");
            this.set("state", "active");
          }
          this.set("limits_fetched", now);
          this.arm();
          return "renewed";
        }
        if (r === "unknown") {
          this.wakeBy(now + (testMode(this.env) ? 1000 : 3_600_000));
          return "wait";
        }
      }
    }
    this.retainLast = this.retain(now);
    return this.retainLast === "purge" ? "purge" : "keep-going";
  }
  /** What sync claims at a time: L / 64, between 4 and 64 MiB, never more than L (in tests, at least 64 bytes, or a seam's). */
  private chunk(L: number): number {
    // (never below a byte: a limit of 0 has nothing to divide by)
    if (testMode(this.env) && this.chunkOverride) return Math.max(1, Math.min(this.chunkOverride, L));
    return Math.max(1, Math.min(L, testMode(this.env) ? Math.max(64, Math.floor(L / 64)) : Math.min(64 << 20, Math.max(4 << 20, Math.floor(L / 64)))));
  }
  private chunkOverride = 0;
  /** How far document batches may take the claim past L: C(L), charge.ts's docCeiling (2b r4 §5.2; in tests, a 256-byte floor). */
  private ceiling(L: number): number {
    return docCeiling(L, testMode(this.env) ? 256 : DOC_CEILING.floor);
  }
  private fits(need: number, kind: "file" | "document"): boolean {
    return this.syncUsed() + need <= (kind === "file" ? this.blobCap() : this.docCap());
  }
  private claimChain: Promise<unknown> = Promise.resolve();
  private serially<T>(f: () => Promise<T>): Promise<T> {
    const p = this.claimChain.then(f, f);
    this.claimChain = p.catch(() => {});
    return p;
  }

  /**
   * Room for `need` more bytes of `kind`, raising the claim if it must (at
   * most twice).  storage_full if the budget can't give it; busy if the
   * limits or D1 can't be read now (never read as room).
   */
  private async room(need: number, kind: "file" | "document"): Promise<void> {
    for (let i = 0; i < 2; i++) {
      if (this.fits(need, kind)) return;
      // (found full a moment ago: refused again without asking D1, so a full budget costs at most one
      // D1 call a minute, never one an edit, LIMIT-97A-1; a new limit ends the wait)
      // (temporary: a client tells "full, try again shortly" from "full" by its retry_after)
      const until = Number(this.get(`full_until_${kind}`) ?? 0);
      if (Date.now() < until) {
        // (the membership too, from the stored record, which checkLimits accepted: no call to CoCalc for it)
        const stored = this.get("limits");
        throw new SyncError("storage_full", "this account's storage was full a moment ago; try again shortly", { used: this.syncUsed(), retry_after: until - Date.now(), ...(stored ? membershipOf(JSON.parse(stored) as Limits, "storage_bytes") : {}) });
      }
      const l = await this.limits();
      if (!l) throw new SyncError("busy", "this account's limits aren't known yet; try again", { retry_after: 1000 });
      const r = await this.raise(need, kind, l.storage_bytes);
      if (r === "full") {
        this.set(`full_until_${kind}`, Date.now() + (testMode(this.env) ? 500 : 60_000));
        throw new SyncError("storage_full", "this account's storage is full", { limit: l.storage_bytes, used: this.syncUsed(), ...membershipOf(l, "storage_bytes") });
      }
      if (r === "busy") throw new SyncError("busy", "the storage budget can't be checked now; try again", { retry_after: 1000 });
    }
    if (!this.fits(need, kind)) throw new SyncError("busy", "try again", { retry_after: 200 });
  }

  /** One raise of the claim in D1, by whole chunks if they fit, else by exactly what is short. */
  private raise(need: number, kind: "file" | "document", L0: number): Promise<"ok" | "full" | "busy"> {
    return this.serially(async () => {
      if (this.fits(need, kind)) return "ok";
      const db = this.env.SHARE_DB;
      if (!db) return "busy";
      // (what this raise is for: this generation, these limits; a queued raise reads them when it runs,
      // and nothing is installed after the await unless they are still so, CORR-97A-1/2)
      const gen = Number(this.get("generation"));
      const rev = Number(this.get("limits_rev") ?? 0);
      const stored = this.get("limits");
      const L = stored ? (JSON.parse(stored) as Limits).storage_bytes : L0;
      const same = () => this.exists() && this.state() !== "deleting" && Number(this.get("generation")) === gen;
      // (short of the claim itself; nothing short, the claim is checked against the limit again)
      const short = Math.max(0, this.syncUsed() + need - this.claim());
      const C = this.chunk(L);
      const whole = short === 0 ? 0 : Math.ceil(short / C) * C;
      // One statement a cap: the claim grows by whole chunks, or by all the room left below the cap if
      // that is less, as long as it covers what is short (LIMIT-97A-1): so the last part below a cap is
      // taken in one write, never one an edit.  Nothing short, it checks the claim against the cap.
      // (files: within L only; documents: within L first, then the ceiling)
      const caps = kind === "document" ? [L, L + this.ceiling(L)] : [L];
      // (one expression, captured once, in both places of each statement: the table's probe can't answer one way for
      // SET and another for WHERE)
      const sharing = await sharingUsed(this.env);
      for (const cap of caps) {
        let r: { claim_bytes: number } | null;
        try {
          if (testMode(this.env) && this.failClaim) throw new Error("D1 unavailable (test seam)");
          r = await db.prepare(`UPDATE sync_accounts SET claim_bytes = claim_bytes + MIN(?3, ?6 - claim_bytes - (${sharing})) WHERE account_hash = ?4 AND generation = ?5 AND state = 'active' AND MIN(?3, ?6 - claim_bytes - (${sharing})) >= ?7 RETURNING claim_bytes`)
            .bind(this.get("account_id"), nowSeconds(), whole, this.get("account_hash"), Number(this.get("generation")), cap, short).first<{ claim_bytes: number }>();
        } catch {
          return "busy";
        }
        if (testMode(this.env)) {
          this.claimCalls++;
          if (r) this.claimWrites++;
          await gate(this.env, "claim-raise-answer");
        }
        // (a purge, or a new generation, since the statement: this answer is not this account's any more)
        if (!same()) return "busy";
        if (!r) continue;
        this.set("claim", r.claim_bytes);
        this.set("claim_dirty", 0);
        // (whatever happens to this write now, a refusal after this await included, the alarm will give
        // back what it doesn't use: armed on every grant installed, CORR-AB4-1)
        this.arm();
        // (new limits since the statement: the caps stay as they set them, and the next write asks again;
        // what it was granted, unusable now, is given back by the alarm, armed here, CORR-BDA-1)
        if (Number(this.get("limits_rev") ?? 0) !== rev) {
          this.arm();
          return "busy";
        }
        if (cap === L) this.set("blob_cap", r.claim_bytes);
        this.set("doc_cap", r.claim_bytes);
        if (this.fits(need, kind)) return "ok";
      }
      return "full";
    });
  }

  /**
   * Give back what the claim holds beyond what sync uses, plus `keep`: this
   * object's claim first, then D1's (a failure there only leaves D1 higher,
   * room unused, until the alarm writes it).  Returns the bytes given back.
   */
  private releaseSlack(keep: number): Promise<number> {
    return this.serially(async () => {
      const target = this.syncUsed() + keep;
      const cur = this.claim();
      if (cur <= target && !Number(this.get("claim_dirty") ?? 0)) return 0;
      const to = Math.min(cur, target);
      this.set("claim", to);
      this.set("blob_cap", Math.min(Number(this.get("blob_cap") ?? 0), to));
      this.set("doc_cap", Math.min(Number(this.get("doc_cap") ?? 0), to));
      this.set("claim_dirty", 1);
      const gen = Number(this.get("generation"));
      try {
        if (testMode(this.env) && this.failClaim) throw new Error("D1 unavailable (test seam)");
        await this.env.SHARE_DB?.prepare("UPDATE sync_accounts SET claim_bytes = ?3 WHERE account_hash = ?1 AND generation = ?2 AND claim_bytes > ?3")
          .bind(this.get("account_hash"), gen, to).run();
        if (testMode(this.env)) this.claimCalls++;
        // (only for the generation it was for)
        if (this.exists() && Number(this.get("generation")) === gen) this.set("claim_dirty", 0);
      } catch {}
      return cur - to;
    });
  }

  /** Sharing, refused for space: give back every byte of the claim sync doesn't use (§6.1). */
  async releaseClaim(a: { account: string }): Promise<{ released: number }> {
    if (!this.exists() || this.get("account_id") !== a.account) return { released: 0 };
    const released = await this.releaseSlack(0);
    // (D1 missed it: the alarm writes it, armed here, as nothing else may be pending; the alarm's own give-back
    // re-arms when it ends, after its backoff is set)
    if (Number(this.get("claim_dirty") ?? 0) === 1) this.arm();
    return { released };
  }
  /** What sync holds, for the account's usage breakdown (display only). */
  async usage(a: { account: string }): Promise<{ files: number; documents: number; claim: number; retention: { state: string; readonly_since: number | null; purge_after: number | null } } | null> {
    if (!this.exists() || this.get("account_id") !== a.account) return null;
    return { files: this.used(), documents: this.docsBytes() + this.heldBytes(), claim: this.claim(), retention: this.retention() };
  }

  /** Hold a batch's bytes against the claim, until its document answers (or can't commit any more). */
  private hold(doc: string, bytes: number, expires: number): string {
    const due = expires + this.settleMs() + 1;
    const id = this.ctx.storage.transactionSync(() => {
      if (!this.fits(bytes, "document")) throw new SyncError("busy", "try again", { retry_after: 200 });
      // (at most MAX_HOLDS open, answered or not yet settled: a stream of lost answers can't grow the
      // table, LIMIT-97A-2; a zero-byte batch takes a row too)
      if (Number(this.one("SELECT COUNT(*) AS n FROM batch_holds")!.n) >= MAX_HOLDS) throw new SyncError("busy", "too many batches waiting on their documents; try again", { retry_after: 1000 });
      const id = randomHex(16);
      this.sql.exec("INSERT INTO batch_holds (id, doc, bytes, due) VALUES (?, ?, ?, ?)", id, doc, bytes, due);
      this.set("held_bytes", this.heldBytes() + bytes);
      return id;
    });
    return id;
  }

  // ---- checkpoints (BH-0 r9 §6.4, the implementation map de912fd1): the candidate's durable hold (the outbox), its
  // reservation, the pin's compare-and-set, the commit's forward, and settlement through to the document's
  // acknowledgment and the fixed window's final reconcile.  No new unpin: the pin is decided by decidePins (which asks
  // the document first) or released by the document's acknowledged debt.

  private ensureCkHolds() {
    this.sql.exec(CK_HOLDS_DDL);
  }
  /** Tests only: the reserve window (ms) for this object (the deployment's CK_RESERVE_MS otherwise) */
  private testReserve = 0;
  async testReserveMs(a: { ms: number }): Promise<void> {
    if (testMode(this.env)) this.testReserve = a.ms;
  }
  private reserveMs(): number {
    return testMode(this.env) && this.testReserve > 0 ? this.testReserve : CK_RESERVE_MS;
  }
  /** Tests only: a document's snapshot pins, and the account's held bytes (BH-0 r9 §6.4's physical liability) */
  async testCkPins(a: { doc: string }): Promise<{ pins: Row[]; held: number } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return { pins: this.sql.exec("SELECT epoch, ref, sha256, state, inflight FROM pins WHERE doc = ? AND ref LIKE 'snapshot:%' ORDER BY epoch, ref", a.doc).toArray() as Row[], held: this.heldBytes() };
  }
  /** Tests only: decidePins' next `n` snapshot lookups fail, as a document that doesn't answer (CK-1's trace) */
  private failPinned = 0;
  async testFailPinned(a: { n: number }): Promise<void> {
    if (testMode(this.env)) this.failPinned = a.n;
  }
  /** Tests only: the outbox's rows (null outside test mode) */
  async testCkHolds(): Promise<Row[] | null> {
    if (!testMode(this.env)) return null;
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ck_holds'")) return [];
    return this.sql.exec("SELECT * FROM ck_holds ORDER BY doc").toArray() as Row[];
  }
  /** Tests only: settle one document's hold now, whether or not it is due (a settlement inside its window) */
  async testSettleCkNow(a: { doc: string }): Promise<string | null> {
    if (!testMode(this.env)) return null;
    const h = this.one("SELECT hold FROM ck_holds WHERE doc = ?", a.doc);
    if (h) await this.settleCk(String(h.hold));
    return (this.one("SELECT state FROM ck_holds WHERE doc = ?", a.doc)?.state as string | undefined) ?? "gone";
  }
  /** Tests only: run one settlement pass now, as the alarm would (`at`: as if it were then) */
  async testSettleCks(a?: { at: number }): Promise<void> {
    if (testMode(this.env)) await this.settleCks(a?.at);
  }
  /** Tests only: a candidate's steps held at a gate, for the races (reserve, pin, forward) */
  private ckGates = new Map<string, { wait: Promise<void>; open: () => void }>();
  async testCkHold(a: { name: string }): Promise<void> {
    if (!testMode(this.env)) return;
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    this.ckGates.set(a.name, { wait, open });
  }
  async testCkOpen(a: { name: string }): Promise<void> {
    const g = this.ckGates.get(a.name) ?? this.ckOpened.get(a.name);
    this.ckGates.delete(a.name);
    this.ckOpened.delete(a.name);
    g?.open();
  }
  /** Tests only: whether a candidate's step is waiting at the gate `name` now */
  async testCkWaiting(a: { name: string }): Promise<boolean> {
    return testMode(this.env) && this.ckOpened.has(a.name);
  }
  /** Tests only: a holding's recorded size changed, as the pin's compare-and-set re-reads it (CK-3) */
  async testHoldingSize(a: { sha256: string; size: number }): Promise<void> {
    if (testMode(this.env)) this.sql.exec("UPDATE holdings SET size = ? WHERE sha256 = ?", a.size, a.sha256);
  }
  private ckOpened = new Map<string, { wait: Promise<void>; open: () => void }>();
  /** Tests only (SYNC_TEST_PIN_MS bound): the clock a checkpoint's session is judged live by (ckLive) runs `ms` ahead of
   * the real one, so a test can end a session at the step it chooses instead of waiting the real time out.  Nothing
   * else this object times is affected; 0 restores the real clock. */
  private ckSessionSkew = 0;
  async testCkSessionSkew(a: { ms: number }): Promise<void> {
    if (!testMode(this.env)) return;
    // (refused, never taken as 0: a test would then run on the real clock without knowing it)
    if (!Number.isSafeInteger(a.ms)) throw new Error(`testCkSessionSkew: ms is ${a.ms}, not an integer`);
    this.ckSessionSkew = a.ms;
  }
  private async ckGate(name: string): Promise<void> {
    const g = this.ckGates.get(name);
    if (g) {
      // (each gate holds the first to reach it; it stays openable while held)
      this.ckGates.delete(name);
      this.ckOpened.set(name, g);
      await g.wait;
      this.ckOpened.delete(name);
    }
  }

  /** A snapshot's declared bytes are its upload's (CK-3): the digest held, at exactly the size stored for it */
  private heldSize(sha256: string, bytes: number): void {
    const h = this.one("SELECT size FROM holdings WHERE sha256 = ?", sha256);
    if (!h) throw new SyncError("missing", "upload this blob first", { sha256 });
    if (Number(h.size) !== bytes) throw new SyncError("invalid", "a snapshot's bytes are its blob's size", { why: "bytes", sha256, bytes: Number(h.size) });
  }
  /** The session a checkpoint came from is live (CK-4): not expired, not revoked; checked after every wait */
  private ckLive(att: Attachment): void {
    if (Date.now() + this.ckSessionSkew >= att.expires || this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", att.session)) throw new SyncError("forbidden", "this session was ended");
  }
  /** The owner sessions revoked so far (r9 §5.3): sent with each pull and commit, so a document that hasn't seen the
   * count yet ends its coverage and tokens (doc.ts noteRev) */
  private revGen(): number {
    return Number(this.get("rev_gen") ?? 0);
  }

  /** A checkpoint registration (a snapshot with cut_patch), from the owner's own session */
  private async checkpoint(att: Attachment, s: Snapshot): Promise<SnapshotOut> {
    this.admit(att.account, true);
    if (s.owner !== undefined && s.owner !== this.get("account_hash")) throw new SyncError("unknown_doc", "documents shared with you come in phase 3");
    this.notPlain(s.doc);
    if (!this.snapshotsOn()) throw new SyncError("unavailable", "snapshots aren't taken on this deployment yet", { why: "snapshots_off" });
    const row = this.one("SELECT epoch, deleted FROM docs WHERE doc = ?", s.doc);
    if (!row || (row.deleted !== null && row.deleted !== undefined)) throw new SyncError("unknown_doc", "no such document");
    const epoch = Number(row.epoch);
    const kept = docCaps(this.limitsNow()?.sync).snapshots_kept;
    const charge = snapshotCharge(true) + snapshotsTableCharge(true);
    await this.room(charge, "document");
    this.admit(att.account, true);
    await this.ckGate(`live:${s.doc}`);
    this.ckLive(att);
    // ---- step 0: the hold first, durable intent, no pin yet; its window fixed now
    const hold = randomHex(16), now = Date.now();
    const reserve_deadline = now + this.reserveMs(), expires = reserve_deadline + this.pinMs();
    const id = { epoch, at_seq: s.at_seq, sha256: s.sha256, bytes: s.bytes };
    this.ctx.storage.transactionSync(() => {
      this.ensureCkHolds();
      if (this.one("SELECT 1 AS x FROM ck_holds WHERE doc = ?", s.doc)) throw new SyncError("busy", "another checkpoint of this document is being registered", { why: "checkpoint_staging", retry_after: 1000 });
      if (Number(this.one("SELECT COUNT(*) AS n FROM ck_holds")!.n) >= MAX_CK_HOLDS) throw new SyncError("busy", "too many checkpoints in flight; try again", { why: "checkpoint_staging", retry_after: 1000 });
      if (!this.fits(charge, "document")) throw new SyncError("busy", "try again", { retry_after: 200 });
      this.heldSize(s.sha256, s.bytes);
      this.sql.exec("INSERT INTO ck_holds (hold, doc, epoch, at_seq, sha256, bytes, held, cgen, state, outcome, acked, reserve_deadline, expires, due, session) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'intent', NULL, 0, ?, ?, ?, ?)",
        hold, s.doc, epoch, s.at_seq, s.sha256, s.bytes, charge, reserve_deadline, expires, expires + this.settleMs() + 1, att.session);
      this.set("held_bytes", this.heldBytes() + charge);
    });
    this.wakeBy(expires + this.settleMs() + 1);
    // ---- step 1: the reservation
    await this.ckGate(`reserve:${s.doc}`);
    let cgen: number;
    try {
      const r = await this.docStub(s.doc).reserveCheckpoint({ account: att.account, hold, reserve_deadline, expires, id, kept });
      if ("error" in r) {
        // (refused: known, so settled now; the row stays, fenced, for the window's final reconcile)
        await this.settleCk(hold).catch(() => {});
        throw new SyncError(r.error.code, r.error.message, r.error.detail);
      }
      cgen = r.ok.cgen;
    } catch (e) {
      if (e instanceof SyncError) throw e;
      // (a lost answer: the row stays as intent; the alarm settles it after its expiry)
      throw new SyncError("busy", "the document didn't answer; send again");
    }
    await this.ckGate(`pin:${s.doc}`);
    // ---- step 2: the pin, by compare-and-set on the hold: live, intent, unexpired; the forward only after it commits
    let keys: PinKey[];
    try {
      keys = this.ctx.storage.transactionSync(() => {
        const h = this.one("SELECT state, expires FROM ck_holds WHERE hold = ?", hold);
        if (!h || h.state !== "intent" || Date.now() >= Number(h.expires)) throw new SyncError("busy", "this checkpoint's reservation has lapsed", { why: "checkpoint_staging", retry_after: 1000 });
        this.ckLive(att);
        this.heldSize(s.sha256, s.bytes);
        const k = this.pinRefsIn(s.doc, epoch, [{ ref: `snapshot:${s.at_seq}`, sha256: s.sha256 }], expires);
        // (the pin's generation as this hold took it: settlement decides that pin, and only while it is still this one, CK-1)
        const g = k.length ? this.one("SELECT gen FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", k[0].doc, k[0].epoch, k[0].ref, k[0].sha256)?.gen : null;
        this.sql.exec("UPDATE ck_holds SET cgen = ?, state = 'pinned', pin_gen = ? WHERE hold = ?", cgen, g ?? null, hold);
        return k;
      });
    } catch (e) {
      // (the session ended, or the blob isn't the one declared: the reservation is released now)
      if (e instanceof SyncError && e.code !== "busy") await this.settleCk(hold).catch(() => {});
      throw e;
    }
    if (keys.length) this.wakeBy(expires + this.settleMs() + 1);
    await this.ckGate(`forward:${s.doc}`);
    // (the hold still pinned and the session still live as the forward goes, with nothing awaited between: a revoke
    // fences the hold first (revoke()), and the document refuses a fenced session at the commit itself, CK-4)
    const live = this.one("SELECT state FROM ck_holds WHERE hold = ?", hold)?.state === "pinned" && !("error" in attempt(() => this.ckLive(att)));
    if (!live) {
      await this.settleCk(hold).catch(() => {});
      throw new SyncError("forbidden", "this session was ended");
    }
    // (when that check passed: the document refuses it while a fence overflow at or after it stands, CK-4)
    const sent = Date.now();
    try {
      const out = await this.forward<SnapshotOut>(s.doc, keys, expires, (d) => d.snapshot({ account: att.account, release: releaseOf(att), epoch, at_seq: s.at_seq, sha256: s.sha256, bytes: s.bytes, kept, pin_expires: expires, cut_patch: s.cut_patch!, ...(s.chain ? { chain: s.chain } : {}), hold, cgen, conn: att.conn, device: att.device, session: att.session, session_expires: att.expires, sent, rev: this.revGen() }));
      await this.settleCk(hold).catch(() => {});
      return out;
    } catch (e) {
      // (refused: known, settled now; lost: the alarm settles it after its expiry)
      if (e instanceof SyncError && e.message !== "the document didn't answer; send again") await this.settleCk(hold).catch(() => {});
      throw e;
    }
  }

  /** The alarm's settlement pass: rows due now, a few a run */
  private async settleCks(at?: number): Promise<void> {
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ck_holds'")) return;
    for (const r of this.sql.exec("SELECT hold FROM ck_holds WHERE due <= ? LIMIT 20", at ?? Date.now()).toArray() as Row[]) {
      try {
        await this.settleCk(String(r.hold), at);
      } catch {
        this.sql.exec("UPDATE ck_holds SET due = ? WHERE hold = ?", Date.now() + this.backoff(1), r.hold);
      }
    }
  }
  /**
   * One hold's settlement (r9 §6.4 step 3), idempotent at every step and resumable from the row alone:
   * 1. fence: intent/pinned → settling (the pin's compare-and-set refuses from now on);
   * 2. ask the document what became of the candidate;
   * 3. act, in one transaction with the outcome: the held bytes given back, and this hold's own pin decided (CK-1): held
   *    if the document holds that exact identity now (pinned(), which follows the marker), dropped if not, so nothing
   *    is acknowledged while the pin is undecided; a pin another attempt took since stays pending, its to decide;
   * 4. acknowledge to the document;
   * 5. after the fixed window (the hold's expiry): a final reconcile (a late reservation's candidate, if any, released),
   *    then the row goes.
   */
  private async settleCk(hold: string, at?: number): Promise<void> {
    const get = () => this.one("SELECT * FROM ck_holds WHERE hold = ?", hold);
    let h = get();
    if (!h) return;
    const doc = String(h.doc);
    if (h.state === "intent" || h.state === "pinned") {
      this.sql.exec("UPDATE ck_holds SET state = 'settling' WHERE hold = ? AND state IN ('intent', 'pinned')", hold);
      h = get()!;
    }
    if (h.state === "settling") {
      const r = unwrap(await this.docStub(doc).settleCheckpoint({ hold }));
      const key: PinKey | null = h.pin_gen === null || h.pin_gen === undefined ? null : { doc, epoch: Number(h.epoch), ref: `snapshot:${Number(h.at_seq)}`, sha256: String(h.sha256) };
      // (asked after the fence: the candidate can't commit any more, so the answer stands; a failure throws, and the row
      // stays settling, to be settled again)
      const kept = key ? unwrap(await this.docStub(doc).pinned({ items: [{ epoch: key.epoch, ref: key.ref, sha256: key.sha256 }] }))[0] === true : false;
      this.ctx.storage.transactionSync(() => {
        const cur = get();
        if (!cur || cur.state !== "settling") return;
        if (key) {
          const p = this.one("SELECT state, gen FROM pins WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", key.doc, key.epoch, key.ref, key.sha256);
          if (p && p.state === "pending") {
            if (kept) this.sql.exec("UPDATE pins SET state = 'held', inflight = 0, lapse = NULL, retry_at = NULL WHERE doc = ? AND epoch = ? AND ref = ? AND sha256 = ?", key.doc, key.epoch, key.ref, key.sha256);
            else if (Number(p.gen) === Number(cur.pin_gen)) this.drop(key);
          }
        }
        this.sql.exec("UPDATE ck_holds SET state = 'settled', outcome = ?, cgen = COALESCE(?, cgen), due = ?, pin_gen = NULL WHERE hold = ?", r.outcome, r.cgen ?? null, Date.now(), hold);
        this.set("held_bytes", Math.max(0, this.heldBytes() - Number(cur.held)));
      });
      h = get()!;
    }
    if (h.state === "settled" && !Number(h.acked)) {
      unwrap(await this.docStub(doc).releaseCheckpoint({ hold, ...(h.cgen !== null ? { cgen: Number(h.cgen) } : {}), outcome: String(h.outcome) as "committed" | "releasing" | "none" }));
      this.sql.exec("UPDATE ck_holds SET acked = 1, due = ? WHERE hold = ?", Number(h.expires) + this.settleMs() + 1, hold);
      h = get()!;
    }
    if (h.state === "settled" && Number(h.acked) && (at ?? Date.now()) > Number(h.expires)) {
      // (the final reconcile: a reservation delivered late, but before its deadline, made a candidate after the first
      // answer; it can't have been pinned (the row is settled), and is released here)
      const r = unwrap(await this.docStub(doc).settleCheckpoint({ hold }));
      if (r.outcome !== "none") unwrap(await this.docStub(doc).releaseCheckpoint({ hold, ...(r.cgen !== undefined ? { cgen: r.cgen } : {}), outcome: r.outcome }));
      this.sql.exec("DELETE FROM ck_holds WHERE hold = ?", hold);
    } else if (h.state === "settled") this.wakeBy(Number(h.due));
  }

  /**
   * Holds whose answers were lost, once their attempts can no longer commit:
   * the document's total replaces them (§6.1).  A few documents a run; one
   * that can't be asked waits a backoff.
   */
  private async settleHolds(): Promise<void> {
    const now = Date.now();
    for (const d of this.sql.exec("SELECT DISTINCT doc FROM batch_holds WHERE due <= ? LIMIT 20", now).toArray() as Row[]) {
      const doc = String(d.doc);
      try {
        // (bounded: a document that doesn't answer never holds up the alarm's other work)
        const info = await Promise.race([
          this.docStub(doc).info(),
          new Promise<never>((_, no) => setTimeout(() => no(new Error("the document didn't answer")), testMode(this.env) ? 300 : 2000)),
        ]);
        this.ctx.storage.transactionSync(() => {
          this.noteHead(doc, info);
          for (const h of this.sql.exec("SELECT id FROM batch_holds WHERE doc = ? AND due <= ?", doc, now).toArray() as Row[]) this.unhold(String(h.id));
          // (a creation whose answer was lost, and that never made the document: its row goes, so a later batch makes it)
          if (info.exists === false) this.sql.exec("DELETE FROM docs WHERE doc = ? AND bytes = 0 AND head_seq = 0 AND total_rev = 0", doc);
        });
        // (a write whose answer was lost, and that its device may never send again, may be in this head: nobody was told)
        if (info.exists !== false && info.head.seq > 0) this.changed(null, doc, info.head, "");
      } catch {
        this.sql.exec("UPDATE batch_holds SET due = ? WHERE doc = ? AND due <= ?", Date.now() + this.backoff(1), doc, now);
      }
    }
  }
  /** Tests only: R2's delete or HEAD fails, for the alarm's outbox drain and backfill (r2()), as an outage would.  Kept through
   * a restart (testKept), whose first alarm may come before the next call here. */
  private failR2 = { delete: false, head: false };
  async testFailR2(a: { delete?: boolean; head?: boolean }): Promise<void> {
    if (!testMode(this.env)) return;
    this.failR2 = { delete: !!a.delete, head: !!a.head };
    await this.ctx.storage.put("test:failR2", this.failR2);
  }
  /** The bucket the alarm's outbox work uses: SHARE_BUCKET, behind testFailR2's failures in test mode. */
  private r2(): R2Bucket | undefined {
    const b = this.env.SHARE_BUCKET;
    if (!b || !testMode(this.env) || !(this.failR2.delete || this.failR2.head)) return b;
    const fail = this.failR2;
    return new Proxy(b, {
      get(t, k) {
        if ((k === "delete" && fail.delete) || (k === "head" && fail.head)) return async () => { throw new Error("R2 unavailable (test seam)"); };
        const v = Reflect.get(t, k);
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
  }
  /** Tests only: a key put into the outbox with `bytes`, as a move into it does (toOutbox: a repeat keeps the larger). */
  async testOutboxPut(a: { key: string; bytes: number }): Promise<number> {
    if (!testMode(this.env) || !this.exists()) return -1;
    this.ensureOutboxBytes();
    this.ctx.storage.transactionSync(() => this.toOutbox(a.key, a.bytes, Date.now()));
    return this.outboxBytes();
  }
  /** Tests only: the alarm gives back no slack while held (this instance only), so a test can hold a claim's slack across an alarm. */
  private slackHeld = false;
  async testHoldSlack(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.slackHeld = a.on;
  }
  /** The alarm's part of the budget: give back slack beyond 2 chunks, or write a release D1 missed. */
  private async tendClaim(): Promise<void> {
    if (this.slackHeld) return;
    const cached = this.get("limits");
    const dirty = Number(this.get("claim_dirty") ?? 0) === 1;
    if (dirty && Number(this.get("claim_retry_at") ?? 0) > Date.now()) return;
    // (no plan, as after a test plan's revocation: slack can't be sized, but a release D1 missed is still written, the
    // claim kept as this object holds it, with the same backoff; never left due, which would wake the alarm at once,
    // again and again, CORR-CLOUD26-2)
    const C = cached ? this.chunk((JSON.parse(cached) as Limits).storage_bytes) : null;
    if (C === null && !dirty) return;
    if (C !== null && !dirty && this.claim() - this.syncUsed() <= 2 * C) return;
    await this.releaseSlack(C ?? Math.max(0, this.claim() - this.syncUsed()));
    if (Number(this.get("claim_dirty") ?? 0) === 1) {
      const tries = Number(this.get("claim_tries") ?? 0) + 1;
      this.set("claim_tries", tries);
      this.set("claim_retry_at", Date.now() + this.backoff(tries));
    } else this.set("claim_tries", 0);
  }
  /** When the alarm next has budget work: a hold due, a release to write, or slack to give back. */
  private claimDue(now: number): number | null {
    const t: number[] = [];
    const h = this.one("SELECT MIN(due) AS t FROM batch_holds")?.t;
    if (h !== null && h !== undefined) t.push(Number(h));
    if (Number(this.get("claim_dirty") ?? 0) === 1) t.push(Math.max(now, Number(this.get("claim_retry_at") ?? 0)));
    const cached = this.get("limits");
    if (cached && this.claim() - this.syncUsed() > 2 * this.chunk((JSON.parse(cached) as Limits).storage_bytes)) t.push(now + (testMode(this.env) ? 300 : 60_000));
    return t.length ? Math.min(...t) : null;
  }
  private unhold(id: string) {
    const h = this.one("SELECT bytes FROM batch_holds WHERE id = ?", id);
    if (!h) return;
    this.sql.exec("DELETE FROM batch_holds WHERE id = ?", id);
    this.set("held_bytes", Math.max(0, this.heldBytes() - Number(h.bytes)));
  }

  // ---- deleting (§7)

  /**
   * Start deleting everything this account synced: "Delete my synced data"
   * (kind self; also the retention purge).  Kind admin was CoCalc's signed purge of
   * the account, removed: nothing calls it with that kind now, but its handling stays,
   * as the object's own record of one already started (purge_kind, `deleted`) is
   * still read and finished by purgeStep and recordPurged.  In one
   * transaction the account becomes `deleting`, so every request is refused
   * from then on; its sockets close; the alarm does the rest (purgeStep).
   * Idempotent by request id; a different id while one runs joins it.
   *
   * `generation` is the one to delete: the user's own deletion names the one
   * their device was given (CORR-3ED-1), and a late request for an older one
   * leaves a newer alone (`stale`).  A purge naming none (kind admin did)
   * deletes whatever is here.  With no storage, nothing is held, and
   * nothing can be until an enable makes the next generation (`none`, with the
   * highest retired, every one of which the Worker may mark purged in D1).
   *
   * Kind admin also left this object deleted for good, storage or none
   * (CORR-B92-1): an enable or a request already past its session check when
   * the account was deleted, arriving after, is refused, as is every one
   * after it.  An object already deleted that way stays so (deleted()).
   */
  async purge(a: { request_id: string; kind: "self" | "admin"; generation?: number }): Promise<{ state: string; request_id: string; kind?: string; generation?: number; retired?: number }> {
    if (a.kind === "admin")
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
        this.set("deleted", 1);
        // (sync off here: no purge step runs, so its key chain, and all kept under it, goes now)
        if (!this.exists()) E2EStore.drop(this.sql);
      });
    if (!this.exists()) return { state: "none", request_id: a.request_id, retired: this.retired() };
    const generation = Number(this.get("generation"));
    if (a.generation !== undefined && a.generation !== generation) return { state: "stale", request_id: a.request_id, generation };
    const st = this.ctx.storage.transactionSync(() => {
      if (this.state() !== "deleting") {
        this.set("state", "deleting");
        this.set("purge_id", a.request_id);
        this.set("purge_kind", a.kind);
        this.set("purge_docs", Number(this.one("SELECT COUNT(*) AS n FROM docs")!.n));
        this.set("purge_bytes", this.used());
      } else if (a.kind === "admin") {
        // (CoCalc's purge joins the user's own: it then names it, as CoCalc asks after its own id)
        this.set("purge_kind", "admin");
        this.set("purge_id", a.request_id);
      }
      return { state: "deleting", request_id: this.get("purge_id")!, kind: this.get("purge_kind")!, generation };
    });
    for (const ws of this.ctx.getWebSockets()) {
      send(ws, { t: "error", code: "deleting", detail: { message: "this account's synced data is being deleted" } });
      ws.close(4410, "deleting");
    }
    // (no notice after a purge: the window's timer cleared, and every socket's knowledge with its socket)
    this.clearNotify();
    this.known.clear();
    this.wakeBy(Date.now());
    return st;
  }

  /**
   * One step of a purge, from the alarm: each document deletes itself; every
   * holding, reservation and export goes to the outbox; the outbox empties;
   * the whole s/<hash>/ prefix is listed and deleted (whatever the tables
   * missed).  When all of that is done, the D1 record keeps counts and no
   * id, and this object's storage is wiped.  Returns true when done.
   */
  private async purgeStep(): Promise<boolean> {
    const now = Date.now();
    // first, nothing may still commit: every call to a document has answered or lapsed (CORR-5E2-1),
    // and every upload has finalized, been abandoned, or ended (CORR-5E2-2)
    this.sql.exec("DELETE FROM forwards WHERE expires < ?", now - this.settleMs());
    if (this.one("SELECT 1 AS x FROM forwards LIMIT 1")) return false;
    // (each step's work is bounded, a page at a time: a full page has the alarm run again at once,
    // LIMIT-445-1; expired reservations don't count against the uploads at once, so many can wait here)
    this.purgeAgain = false;
    const expired = this.sql.exec("SELECT id, key, bytes FROM reservations WHERE expires < ? LIMIT 200", now).toArray() as Row[];
    this.ctx.storage.transactionSync(() => {
      for (const r of expired) {
        this.sql.exec("DELETE FROM reservations WHERE id = ?", r.id);
        this.addUsed(-Number(r.bytes));
        this.toOutbox(String(r.key), Number(r.bytes), now);
      }
    });
    if (expired.length === 200) this.purgeAgain = true;
    if (this.one("SELECT 1 AS x FROM reservations LIMIT 1")) return false;
    // (each document in two phases, 2b r4 §2.5: its row is marked deleting (`deleted`, which every forward to it
    // refuses) in a transaction of its own before its first purge call; the document answers `deleting` while its
    // alarm deletes it in pages, then `done` once its storage is gone, every time; only the transaction that records
    // that `done` deletes the row, so the row is either deleting (ask again) or gone (done), through any lost answer or
    // restart.  Its pins are then released in pages, below)
    for (const d of this.sql.exec("SELECT doc, deleted FROM docs LIMIT 50").toArray() as Row[]) {
      const doc = String(d.doc);
      if (d.deleted === null || d.deleted === undefined) this.ctx.storage.transactionSync(() => this.sql.exec("UPDATE docs SET deleted = ? WHERE doc = ? AND deleted IS NULL", now, doc));
      let r: Awaited<ReturnType<ReturnType<SyncAccount["docStub"]>["purge"]>>;
      try {
        r = await this.docStub(doc).purge({ expires: Date.now() + this.pinMs() });
      } catch {
        return false;
      }
      if ("ok" in r && r.ok.state === "done") this.ctx.storage.transactionSync(() => this.sql.exec("DELETE FROM docs WHERE doc = ?", doc));
    }
    if (this.one("SELECT 1 AS x FROM docs LIMIT 1")) return false;
    this.ctx.storage.transactionSync(() => {
      // (the documents' pins, released by their whole identity, a reference each, 1,000 a step: 2b r4 §2.5)
      for (const p of this.sql.exec("SELECT doc, epoch, ref, sha256 FROM pins LIMIT 1000").toArray() as Row[]) this.drop({ doc: String(p.doc), epoch: Number(p.epoch), ref: String(p.ref), sha256: String(p.sha256) });
      for (const h of this.sql.exec("SELECT sha256, key, size FROM holdings LIMIT 500").toArray() as Row[]) {
        this.sql.exec("DELETE FROM holdings WHERE sha256 = ?", h.sha256);
        this.addUsed(-Number(h.size));
        this.toOutbox(String(h.key), Number(h.size), now);
      }
    });
    if (this.one("SELECT 1 AS x FROM holdings LIMIT 1") || this.one("SELECT 1 AS x FROM pins LIMIT 1")) {
      this.purgeAgain = true;
      return false;
    }
    const bucket = this.env.SHARE_BUCKET;
    if (!bucket) return false;
    for (const o of this.sql.exec("SELECT key FROM outbox LIMIT 500").toArray() as Row[]) {
      await bucket.delete(String(o.key));
      this.ctx.storage.transactionSync(() => this.outboxDone(String(o.key)));
    }
    if (this.one("SELECT 1 AS x FROM outbox LIMIT 1")) return false;
    const prefix = `s/${this.get("account_hash")!.slice(0, 32)}/`;
    const l = await bucket.list({ prefix, limit: 1000 });
    if (l.objects.length) {
      await bucket.delete(l.objects.map((o) => o.key));
      return false;
    }
    // done: this object holds nothing but a tombstone naming the generation it deleted, written in the
    // same synchronous step that drops everything else, so no enable can come between (CORR-A9B-1).
    // The D1 record (counts, no id) is written after, from the tombstone, until it is (CORR-02C-1):
    // every D1 write about a generation then follows this object's decision about it.
    const generation = Number(this.get("generation") ?? 0);
    const record = JSON.stringify({ hash: this.get("account_hash"), generation, finished: Math.floor(now / 1000), request_id: this.get("purge_id"), kind: this.get("purge_kind"), docs: Number(this.get("purge_docs") ?? 0), bytes: Number(this.get("purge_bytes") ?? 0) });
    await this.ctx.storage.deleteAlarm();
    this.ctx.storage.transactionSync(() => {
      // (the high-water mark only rises: a purge of an older generation can't lower it)
      const retired = Math.max(this.retired(), generation);
      const deleted = this.deleted();
      const tables = (this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").toArray() as Row[]).map((r) => String(r.name));
      // (the E2E key chain is the account's identity: a sync-data purge keeps it, its current keyring and its current
      // wrappers, named one by one in E2E_KEEP, and drops its mailbox; deleting the CoCalc account drops them all)
      for (const t of tables) if (deleted || !E2E_KEEP.includes(t)) this.sql.exec(`DROP TABLE IF EXISTS "${t}"`);
      this.sql.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)");
      this.sql.exec("INSERT INTO meta (k, v) VALUES ('retired', ?)", String(retired));
      // (one record, whatever came before: an earlier one not yet written is covered by this one, LIMIT-B92-1)
      this.sql.exec("INSERT INTO meta (k, v) VALUES ('purged_record', ?)", record);
      if (deleted) this.sql.exec("INSERT INTO meta (k, v) VALUES ('deleted', '1')");
    });
    this.alarmAt = null;
    await this.recordPurged();
    const due = this.recordDue();
    if (due !== null) this.wakeBy(due);
    return true;
  }

  /**
   * Write the D1 record of the last finished purge, if it is still to be
   * written and due (CORR-02C-1).  There is one record, whatever the number of
   * purges (LIMIT-B92-1): it names the newest generation deleted, whose row
   * gets its counts and request id, whatever its state; the row of any older
   * generation, all of them retired, that isn't purged yet is marked purged
   * too, keeping the request id its deletion recorded.  Neither touches a row
   * a registration since has moved on.  One D1 call per attempt; a failure
   * waits a capped exponential backoff with jitter (LIMIT-B92-2).
   */
  private async recordPurged(): Promise<void> {
    const r = this.hasMeta() ? this.get("purged_record") : undefined;
    if (r === undefined) return;
    // (no D1 bound, as a misconfigured deployment would be: a failure like any other, which waits its
    // backoff, never an alarm spinning on a record it can't write, LIMIT-BF3-1)
    const db = testMode(this.env) && this.noDb ? undefined : this.env.SHARE_DB;
    const v = JSON.parse(r) as { hash: string; generation: number; finished: number; request_id: string; kind: string; docs: number; bytes: number; tries?: number; retry_at?: number };
    const now = Date.now();
    if ((v.retry_at ?? 0) > now) return;
    try {
      if (testMode(this.env)) this.recordCalls++;
      if (testMode(this.env) && this.failRecord) throw new Error("D1 unavailable (test seam)");
      if (!db) throw new Error("no D1 bound");
      await db.batch([
        db.prepare("UPDATE sync_accounts SET state = 'purged', finished = ?2, request_id = ?3, kind = ?4, docs = ?5, bytes = ?6, claim_bytes = 0 WHERE account_hash = ?1 AND generation = ?7")
          .bind(v.hash, v.finished, v.request_id, v.kind, v.docs, v.bytes, v.generation),
        db.prepare("UPDATE sync_accounts SET state = 'purged', finished = ?2, docs = COALESCE(docs, 0), bytes = COALESCE(bytes, 0), claim_bytes = 0 WHERE account_hash = ?1 AND generation < ?3 AND state <> 'purged'")
          .bind(v.hash, v.finished, v.generation),
        // every CoCalc request still waiting on this account is done (CORR-1C2-1): its receipt, by its
        // own id, apart from the row; the account is fenced, so this purge is its last.  (No new receipt is written
        // since CoCalc's signed purge was removed; one an admin purge already started left still gets its end.)
        ...(v.kind === "admin"
          ? [db.prepare("UPDATE sync_admin_requests SET state = 'purged', finished = ?2, docs = ?3, bytes = ?4 WHERE account_hash = ?1 AND state = 'deleting'").bind(v.hash, v.finished, v.docs, v.bytes)]
          : []),
      ]);
      // (only the record written: one for a later purge, written meanwhile, stays)
      this.sql.exec("DELETE FROM meta WHERE k = 'purged_record' AND v = ?", r);
    } catch {
      const tries = (v.tries ?? 0) + 1;
      const wait = Math.round(this.backoff(tries) * (0.5 + Math.random() / 2));
      if (testMode(this.env)) this.recordWaits.push(wait);
      // (unless a later purge's record replaced it meanwhile)
      if (this.get("purged_record") === r) this.set("purged_record", JSON.stringify({ ...v, tries, retry_at: Date.now() + wait }));
    }
  }
  /** When the pending D1 record is next due, or null if none waits. */
  private recordDue(): number | null {
    const r = this.hasMeta() ? this.get("purged_record") : undefined;
    return r === undefined ? null : Math.max(Date.now(), Number((JSON.parse(r) as { retry_at?: number }).retry_at ?? 0));
  }

  // ---- blobs (§5.4)

  // Real uploads in the checkpoint fixture use the deployment's reservation. The short
  // window is for tests which deliberately let an upload expire.
  private realUploadWindow = false;
  private uploadReserveMs(): number {
    return testMode(this.env) && !this.realUploadWindow ? 3000 : UPLOAD_RESERVE_MS;
  }
  async testRealUploadWindow(a: { on: boolean }): Promise<number> {
    if (!testMode(this.env)) return 0;
    this.realUploadWindow = a.on;
    return this.uploadReserveMs();
  }

  /**
   * Reserve the bytes of one upload: one transaction, against the limits,
   * with at most uploadsAtOnce running.  A blob already held needs no upload.
   */
  async reserve(a: { account: string; sha256: string; ct_sha256: string; size: number; bind?: { account?: string; generation?: number } }): Promise<Result<{ have: true } | { id: string; key: string; expires: number }>> {
    // (the bytes' own hash, which R2 checks, is the caller's to declare: an address names bytes but needn't be their hash)
    if (!isSha(a.ct_sha256)) return { error: { code: "invalid", message: "the bytes' SHA-256 (x-sb-ct-sha256) is required" } };
    // (no storage, no sync: refused before anything reads a table, CORR-00F-1)
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    // (an end-to-end account's blobs are named by keyed addresses only: a bare SHA-256 could never be referenced there)
    if (this.sealedHere() && !isKeyedAddress(a.sha256)) return { error: { code: "conflict", message: "this account's sync is end-to-end encrypted: a blob is named by its keyed address", detail: { reason: "sealed_account" } } };
    const b = attempt(() => this.bound(a.bind?.account, a.bind?.generation));
    if ("error" in b) return b;
    const l = await this.limits();
    // room in the one budget first (§6.1), for an upload the checks below would take
    if (l && l.sync.enabled && a.size <= Math.min(l.max_file_bytes, MAX_PUT) && !this.held(a.sha256)) {
      const r = await attemptAsync(async () => {
        this.admit(a.account, true);
        await this.room(a.size, "file");
      });
      if ("error" in r) return r;
    }
    // (tests: held here, after every await, so a test can change the generation just before the allocation)
    await gate(this.env, "reserve-allocate");
    return attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, true);
      // (the binding again, in the transaction that answers or allocates: the generation may have been retired and
      // the next one turned on during the awaits above, a reviewer's narrowed CORR-PR58-1)
      this.bound(a.bind?.account, a.bind?.generation);
      // (and the sealed-account rule again: a key chain may have begun during the awaits; a bare address is refused
      // then, even one held meanwhile, never answered "have")
      if (this.sealedHere() && !isKeyedAddress(a.sha256)) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: a blob is named by its keyed address", { reason: "sealed_account" });
      // (held already: "have" only for exactly these bytes, this hash and size; anything else at this address is a
      // conflict naming what is held, never adopted or replaced)
      const h = this.held(a.sha256);
      if (h) {
        if (h.ct_sha256 === a.ct_sha256 && h.size === a.size) return { have: true as const };
        throw SyncAccount.blobConflict(h);
      }
      if (!l) throw new SyncError("busy", "this account's limits aren't known yet; try again");
      if (!l.sync.enabled) throw new SyncError("readonly", "this account's plan doesn't include sync");
      // (the membership's name only when its value binds alone: when the route's MAX_PUT binds, even equally, it is a safety refusal)
      if (a.size > Math.min(l.max_file_bytes, MAX_PUT)) throw new SyncError("limit", "this file is too large", { limit: "max_file_bytes", max: Math.min(l.max_file_bytes, MAX_PUT), ...(l.max_file_bytes < MAX_PUT ? membershipOf(l, "max_file_bytes") : {}) });
      const now = Date.now();
      if (Number(this.one("SELECT COUNT(*) AS n FROM reservations WHERE expires > ?", now)!.n) >= LIMITS.uploadsAtOnce) throw new SyncError("rate", "too many uploads at once", { retry_after: 1000 });
      // (the room was made just before, against the one budget, §6.1; taken meanwhile: try again)
      if (!this.fits(a.size, "file")) throw new SyncError("busy", "try again", { retry_after: 200 });
      const id = randomHex(16);
      const key = `s/${this.get("account_hash")!.slice(0, 32)}/${randomHex(18)}`;
      const ends = now + this.uploadReserveMs();
      this.sql.exec("INSERT INTO reservations (id, sha256, bytes, key, expires, ct_sha256) VALUES (?, ?, ?, ?, ?, ?)", id, a.sha256, a.size, key, ends, a.ct_sha256);
      this.addUsed(a.size);
      // (a dead upload's bytes come back at its end, even if nothing else happens here: LIMIT-7FB-1)
      this.wakeBy(ends + 1);
      return { id, key, expires: ends };
    }));
  }

  /**
   * The upload reached R2 (which checked its SHA-256): the reservation
   * becomes a holding.  Idempotent: if the blob is held already (two
   * uploads of the same bytes at once), this upload's object goes to the
   * outbox instead; a reservation already reaped can't be finalized.
   */
  async finalize(a: { account: string; id: string; size: number }): Promise<Result<{ address: string }>> {
    this.ensureOutboxBytes();
    // (during a purge: the upload's object is the purge's to delete, handed over in a transaction of its
    // own, which a refusal can't roll back, CORR-5E2-2)
    if (this.exists() && this.state() === "deleting") {
      this.ctx.storage.transactionSync(() => {
        const res = this.one("SELECT key, bytes FROM reservations WHERE id = ?", a.id);
        if (res) {
          this.sql.exec("DELETE FROM reservations WHERE id = ?", a.id);
          this.addUsed(-Number(res.bytes));
          this.toOutbox(String(res.key), Number(res.bytes), Date.now());
        }
      });
      this.wakeBy(Date.now());
      return { error: { code: "deleting", message: "this account's synced data is being deleted" } };
    }
    const r = attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, true);
      const res = this.one("SELECT sha256, ct_sha256, bytes, key, expires FROM reservations WHERE id = ?", a.id);
      // (an upload in the clear that was under way when the key chain began: not taken; its reservation ends as any
      // unfinished one does)
      if (res) this.plainFile(res.sha256, true);
      if (!res) {
        // (finalized already: the same answer for the same size, a conflict for another)
        const f = this.one("SELECT sha256, size FROM finalized WHERE id = ?", a.id);
        if (f && Number(f.size) === a.size) return { address: String(f.sha256) };
        if (f) throw new SyncError("conflict", "this upload was finalized with another size");
        throw new SyncError("busy", "this upload took too long; send it again");
      }
      if (Number(res.expires) < Date.now()) throw new SyncError("busy", "this upload took too long; send it again");
      this.sql.exec("DELETE FROM reservations WHERE id = ?", a.id);
      const sha = String(res.sha256), ct = res.ct_sha256 === null ? sha : String(res.ct_sha256);
      // (another upload to this address finalized first, with other bytes: this one's object goes and its bytes come
      // back, and it is told what is held, never "finalized"; a reservation from before the column reads as ct = sha)
      const h = this.held(sha);
      if (h && a.size === Number(res.bytes) && (h.ct_sha256 !== ct || h.size !== a.size)) {
        this.addUsed(-Number(res.bytes));
        this.toOutbox(String(res.key), Number(res.bytes), Date.now());
        return { conflict: h };
      }
      if (a.size === Number(res.bytes)) this.sql.exec("INSERT INTO finalized (id, sha256, size, at) VALUES (?, ?, ?, ?)", a.id, sha, a.size, Date.now());
      if (a.size !== Number(res.bytes) || h) {
        this.addUsed(-Number(res.bytes));
        // (the object R2 stored holds a.size, which may not be the size reserved: the larger is charged)
        this.toOutbox(String(res.key), Math.min(MAX_PUT, Math.max(Number(res.bytes), isNat(a.size) ? a.size : 0)), Date.now());
        if (a.size !== Number(res.bytes)) throw new SyncError("invalid", "the stored size isn't the declared one");
        return { address: sha };
      }
      this.sql.exec("INSERT INTO holdings (sha256, key, size, refs, created, ct_sha256) VALUES (?, ?, ?, 0, ?, ?)", sha, res.key, res.bytes, Date.now(), ct);
      return { address: sha };
    }));
    this.wakeBy(Date.now() + 5000);
    if ("ok" in r && "conflict" in r.ok) return { error: { code: "conflict", message: "the server holds other bytes under this address", detail: { held: r.ok.conflict } } };
    return r as Result<{ address: string }>;
  }

  /** An upload that failed before finalize: its object and its reservation go now. */
  async abandon(a: { id: string }): Promise<void> {
    if (!this.exists()) return;
    this.ensureOutboxBytes();
    this.ctx.storage.transactionSync(() => {
      const res = this.one("SELECT bytes, key FROM reservations WHERE id = ?", a.id);
      if (!res) return;
      this.sql.exec("DELETE FROM reservations WHERE id = ?", a.id);
      this.addUsed(-Number(res.bytes));
      this.toOutbox(String(res.key), Number(res.bytes), Date.now());
    });
    this.wakeBy(Date.now() + 1000);
  }

  /** Tests only (SYNC_TEST_PIN_MS bound): make knownKeys this slow, as an overloaded object is. */
  private slowKnownMs = 0;
  async testSlowKnown(a: { ms: number }): Promise<void> {
    if (testMode(this.env)) this.slowKnownMs = a.ms;
  }
  /** Tests only: how many asks for an unregistered account's plan (status, enable) have arrived in this object. */
  async testPlanAsks(): Promise<number> {
    return testMode(this.env) ? this.planAsks : 0;
  }

  /**
   * Which of these R2 keys this account is responsible for (§9's inventory):
   * a holding's, a reservation's, or one already in its outbox.  An account
   * with no storage knows none.
   */
  async knownKeys(a: { keys: string[] }): Promise<{ known: string[]; statements: number }> {
    if (testMode(this.env) && this.slowKnownMs) await new Promise((r) => setTimeout(r, this.slowKnownMs));
    if (!this.exists()) return { known: [], statements: 0 };
    // (set-wise: one statement per KNOWN_CHUNK keys, LIMIT-268-2)
    const known: string[] = [];
    let statements = 0;
    for (let i = 0; i < a.keys.length; i += KNOWN_CHUNK) {
      const chunk = JSON.stringify(a.keys.slice(i, i + KNOWN_CHUNK));
      const rows = this.sql.exec(
        "SELECT key FROM holdings WHERE key IN (SELECT value FROM json_each(?1)) UNION SELECT key FROM reservations WHERE key IN (SELECT value FROM json_each(?1)) UNION SELECT key FROM outbox WHERE key IN (SELECT value FROM json_each(?1))",
        chunk,
      ).toArray() as Row[];
      statements++;
      for (const r of rows) known.push(String(r.key));
    }
    return { known, statements };
  }

  /** Which of these blobs this account must upload (advisory, §5.4). */
  async missing(a: { account: string; blobs: { address: string; ct_sha256: string; size: number }[]; bind?: { account?: string; generation?: number } }): Promise<Result<{ missing: string[]; verifying: string[]; conflicts: Held[] }>> {
    return attempt(() => {
      this.admit(a.account, false);
      this.bound(a.bind?.account, a.bind?.generation);
      if (this.sealedHere() && !a.blobs.every((x) => isKeyedAddress(x.address))) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: a blob is named by its keyed address", { reason: "sealed_account" });
      // (with chunked files on, a whole file's hash is answered too, design/tiered-files.md §4.1 "First, is the whole
      // file already there?": held as a verified manifest, or being verified, which the client then drives)
      const files = tieredOn(this.env) && this.hasFiles();
      const missing: string[] = [], verifying: string[] = [], conflicts: Held[] = [];
      for (const { address: sha, ct_sha256: ct, size } of a.blobs) {
        // (held is "there" only as exactly these bytes: held otherwise is a conflict, so no caller sends an op naming
        // an address whose bytes aren't the ones it means)
        const h = this.held(sha);
        if (h) {
          if (h.ct_sha256 !== ct || h.size !== size) conflicts.push(h);
          continue;
        }
        const f = files ? this.one("SELECT state, size FROM files WHERE sha256 = ?", sha) : undefined;
        if (f && f.state !== "verifying") {
          // (a chunked file, verified or live: held as its address (which its verification checked the chunks' bytes
          // make; ct = address, the bridge until end-to-end encryption) and its size, under the same exact rule)
          const fh: Held = { address: sha, ct_sha256: sha, size: Number(f.size) };
          if (fh.ct_sha256 !== ct || fh.size !== size) conflicts.push(fh);
          continue;
        }
        if (f) verifying.push(sha);
        missing.push(sha);
      }
      return { missing, verifying, conflicts };
    });
  }

  /** A held blob (e2e PR 3a): its address, the SHA-256 its stored bytes were checked against (a row from before that
   * column has NULL, read as its address, which R2 checked them against then) and its size; undefined if not held. */
  private held(address: string): Held | undefined {
    const h = this.one("SELECT sha256, COALESCE(ct_sha256, sha256) AS ct, size FROM holdings WHERE sha256 = ?", address);
    return h ? { address: String(h.sha256), ct_sha256: String(h.ct), size: Number(h.size) } : undefined;
  }
  private static blobConflict(h: Held): SyncError {
    return new SyncError("conflict", "the server holds other bytes under this address", { held: h });
  }

  // ---- chunked files (design/tiered-files.md §4.1, §4.3, §5.1), behind tieredOn (DEV only)

  /** The files table: made the first time it is needed, so no account's schema changes while the switch is off. */
  /** Whether a chunked file's manifest is registered (the table exists only once one has been). */
  private plaintextManifest(): boolean {
    return !!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'files'") && !!this.one("SELECT 1 AS x FROM files LIMIT 1");
  }
  private ensureFiles() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS files (sha256 TEXT PRIMARY KEY, reg TEXT NOT NULL, mdigest TEXT NOT NULL, vinc TEXT NOT NULL, size INTEGER NOT NULL, manifest TEXT NOT NULL, keys TEXT NOT NULL, state TEXT NOT NULL, position INTEGER NOT NULL, sha_state TEXT, hold_until INTEGER NOT NULL, refs INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS files_hold ON files (hold_until) WHERE refs <= 0 AND state <> 'live'");
  }
  private hasFiles(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'files'") !== undefined;
  }
  private holdMs(): number {
    return testMode(this.env) && this.testHold > 0 ? this.testHold : TIERED.holdMs;
  }
  /** The distinct chunks of a manifest, in their first order. */
  private static distinct(m: Manifest): string[] {
    return [...new Set(m.chunks.map((c) => c[0]))];
  }
  /** Each distinct chunk's holding key, or `missing` / `invalid` naming the chunks not held at their listed size. */
  private chunksOf(m: Manifest): Map<string, string> {
    const absent: string[] = [], wrong: string[] = [];
    const keyOf = new Map<string, string>();
    for (const [c, n] of m.chunks) {
      if (keyOf.has(c) || absent.includes(c) || wrong.includes(c)) continue;
      const h = this.one("SELECT key, size FROM holdings WHERE sha256 = ?", c);
      if (!h) absent.push(c);
      else if (Number(h.size) !== n) wrong.push(c);
      else keyOf.set(c, String(h.key));
    }
    if (absent.length) throw new SyncError("missing", "upload these chunks first", { missing: absent });
    if (wrong.length) throw new SyncError("invalid", "these chunks' sizes aren't their stored sizes", { sizes: wrong });
    return keyOf;
  }
  /** Retire a files row (§4.3): the row goes, and each distinct chunk loses the one reference the row held, in the caller's transaction. */
  private retireFile(sha: string) {
    const r = this.one("SELECT manifest FROM files WHERE sha256 = ?", sha);
    if (!r) return;
    const m = JSON.parse(String(r.manifest)) as Manifest;
    this.sql.exec("DELETE FROM files WHERE sha256 = ?", sha);
    for (const c of SyncAccount.distinct(m)) this.sql.exec("UPDATE holdings SET refs = refs - 1 WHERE sha256 = ?", c);
    this.addUsed(-new TextEncoder().encode(String(r.manifest)).length);
  }

  /**
   * Register a chunked file's manifest (§4.1, step 4): its form and limits, every chunk held as its own holding at its
   * listed size, then the row in state `verifying`, with a registration id never reused and one reference to each
   * distinct chunk, owned by the row.  The same manifest again renews the hold and answers the row as it is; another
   * manifest for the same hash is `conflict` while a row exists.  The manifest's bytes count in usage (§4.3).
   */
  async registerManifest(a: { account: string; manifest: unknown; bind?: { account?: string; generation?: number } }): Promise<Result<{ state: string; position: number; chunks: number }>> {
    if (!tieredOn(this.env)) return { error: { code: "unavailable", message: "chunked files are off here" } };
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    // (an end-to-end account has no chunked files: a manifest lists its chunks' hashes in the clear, and its client
    // never sends one; refused before the manifest is read)
    if (this.sealedHere()) return { error: { code: "conflict", message: "this account's sync is end-to-end encrypted: chunked files aren't taken", detail: { reason: "sealed_account" } } };
    const l = await this.limits();
    const pre = attempt(() => {
      this.admit(a.account, true);
      this.bound(a.bind?.account, a.bind?.generation);
      if (!l) throw new SyncError("busy", "this account's limits aren't known yet; try again");
      return checkManifest(a.manifest, l.max_file_bytes, membershipOf(l, "max_file_bytes"));
    });
    if ("error" in pre) return pre;
    const m = pre.ok;
    const text = canonical(m);
    const mdigest = await sha256Hex(text);
    const bytes = new TextEncoder().encode(text).length;
    // (room only for a row that will be new, with every chunk held at its size: a resent manifest, a competing one, or
    // one with missing or wrong chunks is answered without raising the claim, a reviewer's #880 finding.  The
    // transaction below checks all of it again, since another call may interleave at room's awaits)
    const plan = attempt(() => {
      this.ensureFiles();
      return this.one("SELECT 1 AS x FROM files WHERE sha256 = ?", m.sha256) ? "existing" : (this.chunksOf(m), "new");
    });
    if ("error" in plan) return plan;
    if (plan.ok === "new") {
      const room = await attemptAsync(() => this.room(bytes, "file"));
      if ("error" in room) return room;
    }
    // (tests: held here, after every await, so a key chain can begin before the write)
    await gate(this.env, "manifest-write");
    return attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, true);
      this.bound(a.bind?.account, a.bind?.generation);
      // (the sealed-account rule again, after the awaits: a key chain begun meanwhile takes no manifest, new or renewed)
      if (this.sealedHere()) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: chunked files aren't taken", { reason: "sealed_account" });
      this.ensureFiles();
      const now = Date.now();
      const had = this.one("SELECT mdigest, state, position FROM files WHERE sha256 = ?", m.sha256);
      if (had) {
        if (had.mdigest !== mdigest) throw new SyncError("conflict", "another manifest for this file is registered", { state: had.state });
        if (had.state !== "live") this.sql.exec("UPDATE files SET hold_until = ? WHERE sha256 = ?", now + this.holdMs(), m.sha256);
        return { state: String(had.state), position: Number(had.position), chunks: m.chunks.length };
      }
      const keyOf = this.chunksOf(m);
      if (!this.fits(bytes, "file")) throw new SyncError("busy", "try again", { retry_after: 200 });
      const keys = m.chunks.map(([c]) => keyOf.get(c)!);
      this.sql.exec(
        "INSERT INTO files (sha256, reg, mdigest, vinc, size, manifest, keys, state, position, sha_state, hold_until, refs, created) VALUES (?, ?, ?, ?, ?, ?, ?, 'verifying', 0, NULL, ?, 0, ?)",
        m.sha256, randomHex(16), mdigest, randomHex(16), m.size, text, JSON.stringify(keys), now + this.holdMs(), now,
      );
      for (const c of keyOf.keys()) this.sql.exec("UPDATE holdings SET refs = refs + 1 WHERE sha256 = ?", c);
      this.addUsed(bytes);
      this.wakeBy(now + this.holdMs() + 1);
      return { state: "verifying", position: 0, chunks: m.chunks.length };
    }));
  }

  /**
   * The one verify call an account may have running (§4.1 step 5, §6), kept durably in meta so a restart doesn't free
   * it: its file, a random attempt id, and when it ends.  Only the call holding the attempt id may record its work or
   * free the slot (verifyEnd compares it first), and a call past its end records nothing; the Worker stops streaming
   * by then too (a reviewer's #880 SEC 1).
   */
  private slot(): { sha256: string; attempt: string; until: number; hold: number } | null {
    const v = this.get("verify_slot");
    return v ? (JSON.parse(v) as { sha256: string; attempt: string; until: number; hold: number }) : null;
  }
  /**
   * How long past its recording deadline a slot stays owned if its call never frees it (a reviewer's b012addb note): an R2
   * get can't be aborted, so the Worker frees the slot itself (verifyEnd, or verifyRelease) only once its last R2
   * operation has settled.  A Worker that died holds no R2 operation, and its slot is admitted again after this.
   */
  private slotHoldMs(): number {
    return testMode(this.env) ? (this.testSlotHold || 3000) : 10 * 60_000;
  }
  private verifyMs(): number {
    return testMode(this.env) ? (this.testVerifyMs || 5000) : 120_000;
  }
  /** Each chunk's current holding key, in one statement (a reviewer's #880 PERF 1). */
  private keysNow(chunks: string[]): Map<string, string> {
    const out = new Map<string, string>();
    for (const r of this.sql.exec("SELECT sha256, key FROM holdings WHERE sha256 IN (SELECT value FROM json_each(?))", JSON.stringify([...new Set(chunks)])).toArray() as Row[]) out.set(String(r.sha256), String(r.key));
    return out;
  }

  /**
   * The first half of a verify call (§4.1, step 5): the row's registration, digest, incarnation, position and saved
   * SHA-256 state, and the next chunks' keys, at most TIERED.verifyChunks of them.  If a chunk's holding has another key
   * than the one captured (a repair elsewhere rekeyed it), the verification restarts from zero with the keys captured
   * afresh and a new incarnation, keeping the registration and every reference.  The chunks' bytes are debited from
   * today's verification budget before anything is streamed, so work later discarded is still counted (LIMIT-TF-8).
   */
  async verifyBegin(a: { account: string; sha256: string; bind?: { account?: string; generation?: number } }): Promise<Result<{ state: string } | { reg: string; vinc: string; mdigest: string; attempt: string; until: number; position: number; to: number; count: number; size: number; sha_state: ShaState | null; chunks: { sha256: string; size: number; key: string }[] }>> {
    if (!tieredOn(this.env)) return { error: { code: "unavailable", message: "chunked files are off here" } };
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    const l = await this.limits();
    return attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, true);
      this.bound(a.bind?.account, a.bind?.generation);
      this.plainFile(a.sha256, true);
      const r = this.hasFiles() ? this.one("SELECT reg, mdigest, vinc, size, manifest, keys, state, position, sha_state FROM files WHERE sha256 = ?", a.sha256) : undefined;
      if (!r) throw new SyncError("missing", "register this file's manifest first");
      if (r.state !== "verifying") return { state: String(r.state) };
      const now = Date.now();
      const held = this.slot();
      // (retry when the running call's deadline passes; past it, the slot frees once that call's last R2 get settles, so
      // ask again in a second, never later than the hold: a review's #880 R13)
      if (held && held.hold > now) throw new SyncError("rate", "another verification is running", { limit: "verify_at_once", max: 1, retry_after: Math.max(1, held.until > now ? held.until - now : Math.min(held.hold - now, 1000)) });
      const m = JSON.parse(String(r.manifest)) as Manifest;
      let keys = JSON.parse(String(r.keys)) as string[];
      let position = Number(r.position), vinc = String(r.vinc), shaState = r.sha_state === null ? null : (JSON.parse(String(r.sha_state)) as ShaState);
      let to = Math.min(m.chunks.length, position + TIERED.verifyChunks);
      // (the keys about to be streamed, and on the last step all of them, each step one statement: so the whole
      // verification checks O(chunks) keys, a reviewer's #880 PERF 1)
      const span = to === m.chunks.length ? [0, to] : [position, to];
      const now_ = this.keysNow(m.chunks.slice(span[0], span[1]).map((c) => c[0]));
      if (m.chunks.slice(span[0], span[1]).some(([c], j) => now_.get(c) !== keys[span[0] + j])) {
        // (a rekey: discard the partial hash and start again with every key captured afresh, a reviewer's c085569f note)
        const all = this.keysNow(m.chunks.map((c) => c[0]));
        keys = m.chunks.map(([c]) => all.get(c) ?? "");
        if (keys.some((k) => !k)) throw new SyncError("missing", "a chunk of this file is no longer held");
        position = 0;
        shaState = null;
        vinc = randomHex(16);
        to = Math.min(m.chunks.length, TIERED.verifyChunks);
        this.sql.exec("UPDATE files SET keys = ?, position = 0, sha_state = NULL, vinc = ? WHERE sha256 = ?", JSON.stringify(keys), vinc, a.sha256);
      }
      const chunks = m.chunks.slice(position, to).map(([c, n], j) => ({ sha256: c, size: n, key: keys[position + j] }));
      const bytes = chunks.reduce((t, c) => t + c.size, 0);
      const day = Math.floor(now / 86400_000);
      const budget = l?.sync.verify_bytes_per_day ?? TIERED.verifyBytesPerDay;
      const used = Number(this.one("SELECT bytes FROM reads WHERE day = ? AND who = 'verify'", day)?.bytes ?? 0);
      // (each call debits at least TIERED.verifyDebitFloor, however short its step: a hard bound on the calls, so on the
      // R2 gets, an account can start a day, the coordinator's final #880 ruling)
      const debit = Math.max(bytes, TIERED.verifyDebitFloor);
      if (used + debit > budget) throw new SyncError("rate", "today's verification budget is used up", { limit: "verify_bytes_per_day", max: budget, retry_after: (day + 1) * 86400_000 - now });
      this.sql.exec("INSERT INTO reads (day, who, bytes) VALUES (?, 'verify', ?) ON CONFLICT(day, who) DO UPDATE SET bytes = bytes + excluded.bytes", day, debit);
      this.sql.exec("DELETE FROM reads WHERE day < ?", day - 1);
      const slot = { sha256: a.sha256, attempt: randomHex(16), until: now + this.verifyMs(), hold: now + this.verifyMs() + this.slotHoldMs() };
      this.set("verify_slot", JSON.stringify(slot));
      return { reg: String(r.reg), vinc, mdigest: String(r.mdigest), attempt: slot.attempt, until: slot.until, position, to, count: m.chunks.length, size: Number(r.size), sha_state: shaState, chunks };
    }));
  }

  /**
   * The second half (§4.1, step 5): one transaction that checks the account's generation, the row's registration,
   * digest, incarnation, state and position, and each streamed chunk's holding key, all as captured: a call that
   * finds any of them changed changes nothing.  Then the new position and SHA-256 state; after the last chunk, the
   * total length and digest decide: `verified`, or the row retired at once (the one exception to its hold) and
   * `invalid`.  A streamed chunk whose length wasn't its listed size retires the row too.
   */
  async verifyEnd(a: { account: string; sha256: string; reg: string; vinc: string; mdigest: string; attempt: string; from: number; to: number; keys: string[]; sha_state: ShaState; short?: boolean; bind?: { account?: string; generation?: number } }): Promise<Result<{ state: string; position: number; reason?: string }>> {
    if (!tieredOn(this.env)) return { error: { code: "unavailable", message: "chunked files are off here" } };
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    // (the slot first, in its own transaction: only this attempt's own, still-live slot is freed, and a call that
    // doesn't hold it records nothing, so a stale completion can't free a newer call's slot)
    const own = this.ctx.storage.transactionSync(() => {
      const slot = this.slot();
      if (!slot || slot.attempt !== a.attempt || slot.sha256 !== a.sha256) return "stale" as const;
      this.sql.exec("DELETE FROM meta WHERE k = 'verify_slot'");
      return slot.until >= Date.now() ? ("live" as const) : ("late" as const);
    });
    if (own !== "live") return { error: { code: "conflict", message: own === "late" ? "this verification step took too long; verify again" : "this verification step isn't the running one; verify again" } };
    return attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, true);
      this.bound(a.bind?.account, a.bind?.generation);
      this.plainFile(a.sha256, true);
      const r = this.hasFiles() ? this.one("SELECT reg, mdigest, vinc, size, manifest, keys, state, position FROM files WHERE sha256 = ?", a.sha256) : undefined;
      const stale = () => new SyncError("conflict", "this file's verification changed meanwhile; verify again");
      if (!r || r.reg !== a.reg || r.mdigest !== a.mdigest || r.vinc !== a.vinc || r.state !== "verifying" || Number(r.position) !== a.from) throw stale();
      const m = JSON.parse(String(r.manifest)) as Manifest;
      const keys = JSON.parse(String(r.keys)) as string[];
      if (!(a.to > a.from && a.to <= m.chunks.length && a.keys.length === a.to - a.from)) throw new SyncError("invalid", "verify: range");
      const now_ = this.keysNow(m.chunks.slice(a.from, a.to).map((c) => c[0]));
      for (let i = a.from; i < a.to; i++) {
        if (a.keys[i - a.from] !== keys[i] || now_.get(m.chunks[i][0]) !== keys[i]) throw stale();
      }
      if (a.short) {
        this.retireFile(a.sha256);
        return { state: "invalid", position: a.from, reason: "size" };
      }
      const h = Sha256.from(a.sha_state);
      const expect = m.chunks.slice(0, a.to).reduce((t, c) => t + c[1], 0);
      if (h.length !== expect) throw new SyncError("invalid", "verify: the hashed length isn't the chunks' sizes");
      if (a.to < m.chunks.length) {
        this.sql.exec("UPDATE files SET position = ?, sha_state = ? WHERE sha256 = ?", a.to, JSON.stringify(h.save()), a.sha256);
        return { state: "verifying", position: a.to };
      }
      if (h.length !== Number(r.size) || h.hexDigest() !== a.sha256) {
        this.retireFile(a.sha256);
        return { state: "invalid", position: a.to, reason: "order or hash" };
      }
      this.sql.exec("UPDATE files SET state = 'verified', position = ?, sha_state = NULL, hold_until = ? WHERE sha256 = ?", a.to, Date.now() + this.holdMs(), a.sha256);
      return { state: "verified", position: a.to };
    }));
  }

  /** A verify call that records nothing frees its own slot, once its last R2 operation has settled (never another's). */
  async verifyRelease(a: { sha256: string; attempt: string }): Promise<void> {
    if (!tieredOn(this.env) || !this.exists()) return;
    this.ctx.storage.transactionSync(() => {
      const slot = this.slot();
      if (slot && slot.attempt === a.attempt && slot.sha256 === a.sha256) this.sql.exec("DELETE FROM meta WHERE k = 'verify_slot'");
    });
  }

  /** A verified file's manifest (§4.1, "Reading"), for the account's own devices. */
  async getManifest(a: { account: string; sha256: string; bind?: { account?: string; generation?: number } }): Promise<Result<{ manifest: Manifest; state: string }>> {
    if (!tieredOn(this.env)) return { error: { code: "unavailable", message: "chunked files are off here" } };
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    return attempt(() => {
      this.admit(a.account, false);
      this.bound(a.bind?.account, a.bind?.generation);
      this.plainFile(a.sha256);
      const r = this.hasFiles() ? this.one("SELECT manifest, state FROM files WHERE sha256 = ?", a.sha256) : undefined;
      if (!r || r.state === "verifying") throw new SyncError("missing", "no verified manifest for this file");
      return { manifest: JSON.parse(String(r.manifest)) as Manifest, state: String(r.state) };
    });
  }

  /** Retire unused registrations whose hold has passed (§4.3), a page at a time; true if a full page was done. */
  private retireExpired(now: number): boolean {
    if (!tieredOn(this.env) || !this.hasFiles()) return false;
    const rows = this.sql.exec("SELECT sha256 FROM files WHERE refs <= 0 AND state <> 'live' AND hold_until < ? LIMIT ?", now, TIERED.retirePage).toArray() as Row[];
    // (tests only: an op that takes a reference between the select and the retirement, a review's #880 A18)
    if (testMode(this.env) && this.testBetween && rows.some((r) => r.sha256 === this.testBetween)) {
      this.sql.exec("UPDATE files SET refs = refs + 1, state = 'live' WHERE sha256 = ?", this.testBetween);
      this.testBetween = "";
    }
    this.ctx.storage.transactionSync(() => {
      for (const f of rows) {
        // (checked again in the transaction: an op that refers to it meanwhile keeps it)
        if (this.one("SELECT 1 AS x FROM files WHERE sha256 = ? AND refs <= 0 AND state <> 'live' AND hold_until < ?", f.sha256, now)) this.retireFile(String(f.sha256));
      }
    });
    return rows.length === TIERED.retirePage;
  }

  /** Tests only: a shorter hold (ms), a files row as stored, and a retirement step now. */
  private testHold = 0;
  private testVerifyMs = 0;
  private testSlotHold = 0;
  private testBetween = "";
  async testFiles(a: { holdMs?: number; verifyMs?: number; slotHoldMs?: number; sha256?: string; retire?: boolean; endLease?: boolean; rekey?: string; between?: string; setRefs?: { sha256: string; refs: number }; endHold?: string }): Promise<{ row: Row | null; retiredPage: boolean; refs: Record<string, number>; slot: { sha256: string; attempt: string; until: number; hold: number } | null } | null> {
    if (!testMode(this.env)) return null;
    if (a.holdMs !== undefined) this.testHold = a.holdMs;
    if (a.verifyMs !== undefined) this.testVerifyMs = a.verifyMs;
    if (a.slotHoldMs !== undefined) this.testSlotHold = a.slotHoldMs;
    if (a.endLease && this.exists()) this.sql.exec("DELETE FROM meta WHERE k = 'verify_slot'");
    if (a.between !== undefined) this.testBetween = a.between;
    // (a live row whose entries are all gone, as the reducer will leave one: a review's #880 A19)
    if (a.setRefs && this.exists() && this.hasFiles()) this.sql.exec("UPDATE files SET refs = ? WHERE sha256 = ?", a.setRefs.refs, a.setRefs.sha256);
    // (one row's hold ended now, and no other's: so the object's own alarm can't retire a row a test still needs)
    if (a.endHold && this.exists() && this.hasFiles()) this.sql.exec("UPDATE files SET hold_until = ? WHERE sha256 = ?", Date.now() - 1, a.endHold);
    // (a holding's bytes copied to a new key and the holding moved to it, as a repair's adoption will do)
    if (a.rekey && this.exists()) {
      const h = this.one("SELECT key FROM holdings WHERE sha256 = ?", a.rekey);
      const bucket = this.env.SHARE_BUCKET;
      if (h && bucket) {
        const o = await bucket.get(String(h.key));
        if (o) {
          const key = `s/${this.get("account_hash")!.slice(0, 32)}/${randomHex(18)}`;
          await bucket.put(key, await new Response(o.body as ReadableStream).arrayBuffer());
          this.sql.exec("UPDATE holdings SET key = ? WHERE sha256 = ?", key, a.rekey);
        }
      }
    }
    const retiredPage = a.retire && this.exists() ? this.retireExpired(Date.now()) : false;
    const row = a.sha256 && this.exists() && this.hasFiles() ? ((this.one("SELECT reg, mdigest, vinc, size, state, position, hold_until, refs, keys FROM files WHERE sha256 = ?", a.sha256) as Row | undefined) ?? null) : null;
    const refs: Record<string, number> = {};
    if (this.exists()) for (const h of this.sql.exec("SELECT sha256, refs FROM holdings").toArray() as Row[]) refs[String(h.sha256)] = Number(h.refs);
    return { row, retiredPage, refs, slot: this.exists() ? this.slot() : null };
  }

  /**
   * A data file's versions on the server (version-history note r1, PR 1, frozen d90f5528): what the server already keeps
   * (§3: no op's bytes are released), listed. Every op that gave the file (its fid) bytes, newest first, once per
   * SHA-256, and only bytes the account still holds; the first is the file's bytes as of its last such op. At most
   * VERSIONS_LIST. Read only: nothing is written and no blob is read (a restore reads its bytes through `read`, debited
   * as every read, and writes them with an ordinary op).
   */
  async versions(a: { account: string; fid: string; bind?: { account?: string; generation?: number } }): Promise<Result<{ sha256: string; size: number; t: number; by: string; seq: number; path: string }[]>> {
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    this.opsFidIndex();
    return attempt(() => {
      this.admit(a.account, false);
      this.bound(a.bind?.account, a.bind?.generation);
      if (typeof a.fid !== "string" || !/^[0-9a-f]{16}$/.test(a.fid)) throw new SyncError("invalid", "fid: a data file's id, 16 hex");
      const rows = this.sql.exec(`SELECT o.seq, o.t, o.by, COALESCE(o."to", o.path) AS path, o.sha256, h.size FROM ops o JOIN holdings h ON h.sha256 = o.sha256 WHERE o.fid = ? AND o.seq > ? AND o.kind = 'file' AND o.sha256 IS NOT NULL ORDER BY o.seq DESC LIMIT ?`, a.fid, this.plainSeq(), VERSIONS_SCAN).toArray() as Row[];
      const seen = new Set<string>(), out: { sha256: string; size: number; t: number; by: string; seq: number; path: string }[] = [];
      for (const r of rows) {
        const sha = String(r.sha256);
        if (seen.has(sha)) continue;
        seen.add(sha);
        out.push({ sha256: sha, size: Number(r.size), t: Number(r.t), by: String(r.by ?? ""), seq: Number(r.seq), path: String(r.path) });
        if (out.length >= VERSIONS_LIST) break;
      }
      return out;
    });
  }
  /** The op log's index by file (for `versions`), made once per instance on an account made before it, outside any transaction. */
  private opsFid = false;
  private opsFidIndex() {
    if (this.opsFid) return;
    this.sql.exec("CREATE INDEX IF NOT EXISTS ops_fid ON ops (fid, seq)");
    this.opsFid = true;
  }

  /**
   * A read of a held blob (§5.4): its key, after the blob's whole size is
   * debited from today's read budget of `who` (the account's devices, or a
   * grant).  Bytes authorized, at issue.
   */
  async read(a: { account: string; sha256: string; who: string }): Promise<Result<{ key: string; size: number }>> {
    if (!this.exists()) return { error: { code: "forbidden", message: "turn on sync first" } };
    const l = await this.limits();
    return attempt(() => this.ctx.storage.transactionSync(() => {
      this.admit(a.account, false);
      this.plainFile(a.sha256);
      const h = this.one("SELECT key, size FROM holdings WHERE sha256 = ?", a.sha256);
      if (!h) throw new SyncError("missing", "no such blob");
      // (signed URLs issued: at most urlsPerMinute, LIMIT-7FB-2)
      const wait = this.urls.take();
      if (wait) throw new SyncError("rate", "too many reads", { limit: "urls_per_minute", max: LIMITS.urlsPerMinute, retry_after: wait });
      const day = Math.floor(Date.now() / 86400_000);
      const budget = l?.sync.read_bytes_per_day ?? 0;
      const used = Number(this.one("SELECT bytes FROM reads WHERE day = ? AND who = ?", day, a.who)?.bytes ?? 0);
      if (used + Number(h.size) > budget) throw new SyncError("rate", "today's read budget is used up", { limit: "read_bytes_per_day", max: budget, retry_after: (day + 1) * 86400_000 - Date.now() });
      this.sql.exec("INSERT INTO reads (day, who, bytes) VALUES (?, ?, ?) ON CONFLICT(day, who) DO UPDATE SET bytes = bytes + excluded.bytes", day, a.who, h.size);
      this.sql.exec("DELETE FROM reads WHERE day < ?", day - 1);
      return { key: String(h.key), size: Number(h.size) };
    }));
  }

  // ---- calls from the account's document objects, and from the Worker

  /** A document dropped history: give back its pins (§4.3), idempotently, by their whole identity. */
  async release(a: { doc: string; pins: { epoch: number; ref: string; sha256: string }[] }): Promise<void> {
    if (!this.exists()) return;
    this.ctx.storage.transactionSync(() => {
      for (const p of a.pins) this.drop({ doc: a.doc, ...p });
    });
  }



  /**
   * Tests only (SYNC_TEST_PIN_MS bound): this object's pins lapse after ms, not SYNC_TEST_PIN_MS,
   * for a test that must outlast a restart under load.  Held in memory: a pin keeps the lapse it
   * was made with, in its row, through a crash.
   */
  private testPin = 0;
  async testPinMs(a: { ms: number }): Promise<void> {
    if (testMode(this.env)) this.testPin = a.ms;
  }
  /**
   * Tests only (SYNC_TEST_PIN_MS bound): index_changed's window is ms, not NOTIFY_MS (0: NOTIFY_MS again), so a test
   * can hold a flush pending however slow its box; a flush already pending is rescheduled for the new window at once.
   */
  private testNotify = 0;
  async testNotifyMs(a: { ms: number }): Promise<void> {
    if (!testMode(this.env)) return;
    this.testNotify = a.ms;
    if (this.notifyTimer) {
      this.clearNotify();
      this.notify();
    }
  }

  /** Tests only (SYNC_TEST_PIN_MS bound): a holding's refs and the pins on it. */
  /** Tests only: whether an index_changed flush is waiting for the end of its window (null outside test mode). */
  async notifyPending(): Promise<boolean | null> {
    return testMode(this.env) ? this.notifyTimer !== null : null;
  }
  async inspect(a: { sha256?: string; doc?: string }): Promise<{ refs: number | null; pins: Row[]; used: number; alarms: number; fences_due: number; reservations: number; leases: number; outbox: number; doc?: Row; alarm: number | null; index_refs: Row[] } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    const h = a.sha256 ? this.one("SELECT refs FROM holdings WHERE sha256 = ?", a.sha256) : undefined;
    return {
      refs: h ? Number(h.refs) : null,
      pins: a.sha256 ? (this.sql.exec("SELECT doc, epoch, ref, state, inflight, gen, tries FROM pins WHERE sha256 = ? ORDER BY epoch, ref", a.sha256).toArray() as Row[]) : [],
      used: this.used(),
      alarms: this.alarms,
      fences_due: Number(this.one("SELECT COUNT(*) AS n FROM fences_due")!.n),
      reservations: Number(this.one("SELECT COUNT(*) AS n FROM reservations")!.n),
      leases: Number(this.one("SELECT COUNT(*) AS n FROM doc_sockets WHERE expires > ?", Date.now())!.n),
      outbox: Number(this.one("SELECT COUNT(*) AS n FROM outbox")!.n),
      ...(a.doc ? { doc: this.one("SELECT head_seq, epoch, bytes, kind, deleted FROM docs WHERE doc = ?", a.doc) } : {}),
      alarm: await this.ctx.storage.getAlarm(),
      // (the index's references, e2e PR 5d: every add and its release, if any)
      index_refs: this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'index_refs'")
        ? (this.sql.exec("SELECT address, add_seq, released_seq FROM index_refs ORDER BY add_seq, address").toArray() as Row[])
        : [],
    };
  }
  /** Tests only: R2 keys put in the outbox, and the alarm set to now (an alarm earlier than what is pending). */
  async seed(a: { outbox?: number; alarmNow?: boolean }): Promise<number> {
    if (!testMode(this.env) || !this.exists()) return 0;
    // (rows of unknown size, as an account made before 2b-6 holds: each counts MAX_PUT until the backfill learns it)
    this.ensureOutboxBytes();
    for (let i = 0; i < (a.outbox ?? 0); i++) this.sql.exec("INSERT OR IGNORE INTO outbox (key, created) VALUES (?, ?)", `s/test/${i}`, Date.now());
    this.sql.exec("DELETE FROM meta WHERE k = 'outbox_bytes'");
    if (a.alarmNow) {
      this.alarmAt = Date.now();
      await this.ctx.storage.setAlarm(this.alarmAt);
    } else this.arm();
    return Number(this.one("SELECT COUNT(*) AS n FROM outbox")!.n);
  }

  /** Tests only: make revoke fail, as an unreachable object would; and documents a session had tickets for, made up. */
  async setFailRevoke(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.failRevoke = a.on;
  }
  private failRevoke = false;
  /** Tests only: make the D1 record of a finished purge fail, as an unreachable D1 would. */
  async setFailRecord(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.failRecord = a.on;
  }
  private failRecord = false;
  private recordCalls = 0;
  private failClaim = false;
  /** Tests only: the budget's chunk, as production's would be (LIMIT-97A-1); and holds seeded, due later (LIMIT-97A-2). */
  async setChunk(a: { bytes: number }): Promise<void> {
    if (testMode(this.env)) this.chunkOverride = a.bytes;
  }
  /** Tests only: the effective caps, as resolved from the limits held now (2b r4 §5). */
  async testCaps(): Promise<{ caps: DocCaps } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return { caps: docCaps(this.limitsNow()?.sync) };
  }
  async seedHolds(a: { n: number }): Promise<number> {
    if (!testMode(this.env) || !this.exists()) return 0;
    for (let i = 0; i < a.n; i++) this.sql.exec("INSERT INTO batch_holds (id, doc, bytes, due) VALUES (?, ?, 0, ?)", randomHex(16), "0000seed0000", Date.now() + 3600_000);
    return Number(this.one("SELECT COUNT(*) AS n FROM batch_holds")!.n);
  }
  private claimCalls = 0;
  private claimWrites = 0;
  /** Tests only: make the budget's D1 writes fail, as an unreachable D1 would (§6.1). */
  async setFailClaim(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.failClaim = a.on;
  }
  /** Tests only: the budget as this object holds it. */
  async budget(): Promise<{ claim: number; blob_cap: number; files: number; documents: number; held: number; outbox: number; outbox_rows: { key: string; bytes: number | null }[]; max_put: number; sync_used: number; holds: number; dirty: boolean; calls: number; writes: number; alarm: number | null; limits: string | null; limits_rev: number } | null> {
    if (!testMode(this.env) || !this.exists()) return null;
    return { claim: this.claim(), blob_cap: this.blobCap(), files: this.used(), documents: this.docsBytes(), held: this.heldBytes(), outbox: this.outboxBytes(), outbox_rows: this.outboxRows(), max_put: MAX_PUT, sync_used: this.syncUsed(), holds: Number(this.one("SELECT COUNT(*) AS n FROM batch_holds")!.n), dirty: Number(this.get("claim_dirty") ?? 0) === 1, calls: this.claimCalls, writes: this.claimWrites, alarm: await this.ctx.storage.getAlarm(), limits: this.get("limits") ?? null, limits_rev: Number(this.get("limits_rev") ?? 0) };
  }
  private noDb = false;
  /** Tests only: run the D1 record as if SHARE_DB weren't bound. */
  async setNoDb(a: { on: boolean }): Promise<void> {
    if (testMode(this.env)) this.noDb = a.on;
  }
  private recordWaits: number[] = [];
  /** Tests only: fire the alarm now, before anything is due. */
  async wakeNow(): Promise<void> {
    if (testMode(this.env)) this.wakeBy(Date.now());
  }
  /** Tests only: the pending record's tries, as if it had failed that often (to reach the backoff's cap). */
  async setRecordTries(a: { tries: number }): Promise<void> {
    const r = testMode(this.env) && this.hasMeta() ? this.get("purged_record") : undefined;
    if (r !== undefined) this.set("purged_record", JSON.stringify({ ...JSON.parse(r), tries: a.tries }));
  }
  /** Tests only: the lifecycle this object holds, a tombstone's too. */
  async lifecycle(): Promise<{ state: string | null; generation: number | null; retired: number; deleted: boolean; record_pending: boolean; record_tries: number; record_calls: number; record_retry_at: number; record_waits: number[]; meta_rows: number; alarm: number | null } | null> {
    if (!testMode(this.env)) return null;
    const live = this.exists();
    return {
      state: live ? this.state() : null,
      generation: live ? Number(this.get("generation")) : null,
      retired: this.retired(),
      deleted: this.deleted(),
      record_pending: this.recordDue() !== null,
      record_tries: this.hasMeta() && this.get("purged_record") ? Number(JSON.parse(this.get("purged_record")!).tries ?? 0) : 0,
      record_calls: this.recordCalls,
      record_retry_at: this.hasMeta() && this.get("purged_record") ? Number(JSON.parse(this.get("purged_record")!).retry_at ?? 0) : 0,
      record_waits: [...this.recordWaits],
      meta_rows: this.hasMeta() ? Number(this.one("SELECT COUNT(*) AS n FROM meta")!.n) : 0,
      alarm: await this.ctx.storage.getAlarm(),
    };
  }
  async seedTicketDocs(a: { session: string; n: number }): Promise<void> {
    if (!testMode(this.env)) return;
    for (let i = 0; i < a.n; i++) this.sql.exec("INSERT OR IGNORE INTO ticket_docs (session_hash, doc, expires) VALUES (?, ?, ?)", a.session, i.toString(16).padStart(12, "0"), Date.now() + 3600_000);
  }

  /** Tests only: hold a purge's steps (the account stays `deleting`) until released. */
  async holdPurge(a: { on: boolean }): Promise<void> {
    if (!testMode(this.env)) return;
    this.purgeHeld = a.on;
    await this.ctx.storage.put("test:purgeHeld", a.on);
    if (!a.on) this.wakeBy(Date.now());
  }
  private purgeHeld = false;
  /** Tests only: the switches a restart keeps, as the outage or the hold they stand for would go on through it. */
  private async testKept(): Promise<void> {
    this.failR2 = (await this.ctx.storage.get<{ delete: boolean; head: boolean }>("test:failR2")) ?? this.failR2;
    this.purgeHeld = (await this.ctx.storage.get<boolean>("test:purgeHeld")) ?? false;
  }
  /** A purge step that stopped at a full page: the next runs at once (LIMIT-445-1). */
  private purgeAgain = false;
  private purgeSteps: number[] = [];
  /** Tests only: when the alarm ran each purge step. */
  async purgeStepTimes(): Promise<number[]> {
    return testMode(this.env) ? [...this.purgeSteps] : [];
  }

  /** Tests only: forget the alarm and restart this object, as a crash after a pin would (CORR-321-3). */
  /** Tests only: the docs table as an account made before total_rev has it, seen by this instance for the first time (CORR-SYNC13-4). */
  async testDocsLegacy(): Promise<void> {
    if (!testMode(this.env)) return;
    this.sql.exec("ALTER TABLE docs DROP COLUMN total_rev");
    this.docsRev = false;
  }
  /** Tests only: the outbox as an account made before 2b-6 has it, with no bytes column and these keys in it (the restart's first alarm then adds the column). */
  async testOutboxLegacy(a: { keys: string[] }): Promise<void> {
    if (!testMode(this.env) || !this.exists()) return;
    this.ensureOutboxBytes();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("ALTER TABLE outbox DROP COLUMN bytes");
      for (const k of a.keys) this.sql.exec("INSERT OR IGNORE INTO outbox (key, created) VALUES (?, ?)", k, Date.now());
      this.sql.exec("DELETE FROM meta WHERE k = 'outbox_bytes'");
    });
    this.outboxCol = false;
  }
  /** Tests only: the ops table as an object made before `parent` has it (the restart then adds it). */
  async testOldOps(): Promise<void> {
    if (!testMode(this.env)) return;
    for (const c of ["parent", "after_env"]) this.sql.exec(`ALTER TABLE ops DROP COLUMN ${c}`);
  }
  /** Tests only: this object as one made before blobs had a ciphertext hash (e2e PR 3a): the column dropped. */
  async testOldBlobs(): Promise<boolean> {
    if (!testMode(this.env)) return false;
    for (const t of ["holdings", "reservations"]) this.sql.exec(`ALTER TABLE ${t} DROP COLUMN ct_sha256`);
    return this.sql.exec("PRAGMA table_info(holdings)").toArray().every((c) => (c as Row).name !== "ct_sha256");
  }
  /** Tests only: this object as one made before the index's references (e2e PR 5d): the table dropped. */
  async testOldIndexRefs(): Promise<boolean> {
    if (!testMode(this.env)) return false;
    this.sql.exec("DROP TABLE IF EXISTS index_refs");
    return !this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'index_refs'");
  }
  /** Tests only: this object's log as an older copy of it, up to `seq`, then with entries of a device `fill` up to `to`. */
  async testLog(a: { seq?: number; to?: number }): Promise<number> {
    if (!testMode(this.env)) return 0;
    this.ctx.storage.transactionSync(() => {
      if (a.seq !== undefined) {
        for (const t of ["ops", "log_digests"]) this.sql.exec(`DELETE FROM ${t} WHERE seq > ?`, a.seq);
        this.sql.exec("UPDATE devices SET next_dseq = COALESCE((SELECT MAX(dseq) FROM ops WHERE ops.device = devices.device), 0) + 1");
      }
      for (let n = this.indexHead() + 1; n <= (a.to ?? 0); n++) this.sql.exec("INSERT INTO ops (seq, device, dseq, t, by, op, path, kind, recv) VALUES (?, 'fill', ?, ?, 'person', 'mkdir', ?, 'folder', 0)", n, n, n, `/fill ${n}`);
    });
    return this.indexHead();
  }
  /** Tests only: a holding's stored ct_sha256, as stored (null for a row from before the column). */
  async testHeldCt(a: { sha256: string }): Promise<string | null | undefined> {
    if (!testMode(this.env)) return undefined;
    const h = this.one("SELECT ct_sha256 FROM holdings WHERE sha256 = ?", a.sha256);
    return h ? (h.ct_sha256 === null ? null : String(h.ct_sha256)) : undefined;
  }
  async crash(): Promise<void> {
    if (!testMode(this.env)) return;
    await this.ctx.storage.deleteAlarm();
    // (flushed first: an abort drops writes not yet durable, and the point is a lost alarm)
    await this.ctx.storage.sync();
    this.alarmAt = null;
    this.ctx.abort("test crash");
  }

  /** End a session's sockets here, and record it, so nothing it opened can write again (§2). */
  /**
   * End a session (§2, CORR-D81-7): recorded as revoked, its unused tickets
   * dropped and its leases ended, in one transaction; its account sockets
   * closed; and each document it had a ticket for fenced, durably.  The
   * revoke is complete when every fence is acknowledged; those that fail
   * are retried by the alarm (fences_due).
   */
  async revoke(a: { session: string; expires: number; testNoFence?: boolean }): Promise<{ complete: boolean }> {
    if (this.failRevoke) throw new Error("the account object is unavailable (test seam)");
    if (!this.exists()) return { complete: true };
    const rv = this.ctx.storage.transactionSync(() => {
      this.sql.exec("INSERT INTO revoked_sessions (session_hash, expires) VALUES (?, ?) ON CONFLICT(session_hash) DO UPDATE SET expires = max(expires, excluded.expires)", a.session, a.expires);
      this.sql.exec("DELETE FROM tickets WHERE session_hash = ?", a.session);
      this.sql.exec("DELETE FROM doc_sockets WHERE session_hash = ?", a.session);
      const docs = (this.sql.exec("SELECT doc FROM ticket_docs WHERE session_hash = ?", a.session).toArray() as Row[]).map((r) => String(r.doc));
      // (the session's checkpoints in flight (CK-4): fenced here, so no pin or forward follows; their documents told of
      // the session, so a commit already sent is refused at the document; then settled below.  And the count of
      // revocations rises, so every document ends its coverage and tokens at its next pull or commit (r9 §5.3))
      this.set("rev_gen", this.revGen() + 1);
      let cks: string[] = [];
      if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ck_holds'")) {
        const rows = this.sql.exec("SELECT hold, doc FROM ck_holds WHERE session = ? AND state IN ('intent', 'pinned')", a.session).toArray() as Row[];
        this.sql.exec("UPDATE ck_holds SET state = 'settling' WHERE session = ? AND state IN ('intent', 'pinned')", a.session);
        cks = rows.map((r) => String(r.hold));
        for (const r of rows) if (!docs.includes(String(r.doc))) docs.push(String(r.doc));
      }
      for (const d of docs) this.sql.exec("INSERT INTO fences_due (session_hash, doc, expires) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", a.session, d, a.expires);
      return { docs, cks };
    });
    for (const ws of this.ctx.getWebSockets(`s:${a.session}`)) {
      send(ws, { t: "revoked" });
      ws.close(4401, "session ended");
    }
    this.feedsCheck();
    // (a test seam: the revoke recorded, its fences not yet delivered)
    if (a.testNoFence && testMode(this.env)) return { complete: false };
    // (the first FENCES_AT_ONCE now, the rest from the alarm; complete only when none is due)
    await this.fenceDue(a.session);
    // (then the fenced checkpoints settled: what failed is the alarm's)
    for (const hold of rv.cks) await this.settleCk(hold).catch(() => {});
    this.arm();
    return { complete: !this.one("SELECT 1 AS x FROM fences_due WHERE session_hash = ?", a.session) };
  }
  /** Send the fences still due (all, or one session's); true if none is left. */
  private async fenceDue(session?: string): Promise<boolean> {
    const due = (session
      ? this.sql.exec("SELECT session_hash, doc, expires, tries FROM fences_due WHERE session_hash = ? LIMIT ?", session, FENCES_AT_ONCE)
      : this.sql.exec("SELECT session_hash, doc, expires, tries FROM fences_due WHERE retry_at IS NULL OR retry_at <= ? LIMIT 100", Date.now())).toArray() as Row[];
    let all = true;
    for (const f of due) {
      try {
        await this.docStub(String(f.doc)).fenceSession({ session: String(f.session_hash), expires: Number(f.expires) });
        this.sql.exec("DELETE FROM fences_due WHERE session_hash = ? AND doc = ?", f.session_hash, f.doc);
      } catch {
        all = false;
        this.sql.exec("UPDATE fences_due SET retry_at = ?, tries = tries + 1 WHERE session_hash = ? AND doc = ?", Date.now() + this.backoff(Number(f.tries)), f.session_hash, f.doc);
      }
    }
    return all;
  }

  /**
   * Arm the alarm for the earliest thing the stored state needs (§4.3,
   * §5.4): a lapsed pin, a reservation's end, an idle holding, the outbox;
   * never later than an alarm already set, and `retry` if a step failed.
   */
  private arm(): void {
    const now = Date.now();
    const t: number[] = [];
    // (the earliest open socket's end (a past one a second from now), whatever else is due: an alarm set for something
    // later never postpones it)
    const sock = this.socketsDue();
    if (sock !== null) t.push(sock);
    // (a finished purge's D1 record still unwritten: a tombstone has nothing else to wait for)
    const record = this.recordDue();
    if (record !== null) t.push(record);
    if (!this.exists()) {
      if (t.length) this.wakeBy(t[0]);
      return;
    }
    // (a pending pin is due at its lapse, or at its retry if a lookup failed, whichever is later)
    const pin = this.one("SELECT MIN(max(lapse + ?, COALESCE(retry_at, 0))) AS t FROM pins WHERE state = 'pending'", this.settleMs() + 1)?.t;
    if (pin !== null && pin !== undefined) t.push(Number(pin));
    const res = this.one("SELECT MIN(expires) AS t FROM reservations")?.t;
    if (res !== null && res !== undefined) t.push(Number(res));
    const idle = this.one("SELECT MIN(created) AS t FROM holdings WHERE refs <= 0")?.t;
    if (idle !== null && idle !== undefined) t.push(Number(idle) + IDLE_HOLDING_MS);
    // (an unused chunked file's registration, at the end of its hold, design/tiered-files.md §4.3)
    const hold = tieredOn(this.env) && this.hasFiles() ? this.one("SELECT MIN(hold_until) AS t FROM files WHERE refs <= 0 AND state <> 'live'")?.t : null;
    if (hold !== null && hold !== undefined) t.push(Number(hold) + 1);
    // (the agents' index while it builds: its next step at once)
    if (agentOn(this.env) && this.get("ix_state") === "building" && !this.encrypted()) t.push(now + 1);
    // (the next live grant's expiry, when the dead ones past AGENT.deadGrants are trimmed)
    const exp = this.hasGrants() ? this.one("SELECT MIN(expires) AS t FROM grants WHERE revoked IS NULL AND expires > ?", now)?.t : null;
    if (exp !== null && exp !== undefined) t.push(Number(exp) + 1);
    // (more dead grants than AGENT.deadGrants: at once, as when a live one expired with no alarm armed for it, before a
    // restart's arm() ran)
    if (this.hasGrants() && Number(this.one("SELECT COUNT(*) AS n FROM grants WHERE revoked IS NOT NULL OR expires <= ?", now)!.n) > AGENT.deadGrants) t.push(now + 1);
    // (the access log's oldest row, when it ages out)
    const log = this.logDue();
    if (log !== null) t.push(log);
    // (the oldest list cursor, when it expires: at once while a full page of expired ones is left)
    const cur = this.cursorDue();
    if (cur !== null) t.push(cur);
    // (a read-only account's deadline, §6.2)
    const d = this.state() === "readonly" ? this.purgeAt() : null;
    if (d !== null) t.push(d);
    // (the budget: holds to settle, a release to write, slack to give back, §6.1)
    const budget = this.claimDue(now);
    if (budget !== null) t.push(budget);
    // (checkpoint holds: each at its own next step, BH-0 r9 §6.4)
    if (this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ck_holds'")) {
      const ck = this.one("SELECT MIN(due) AS t FROM ck_holds")?.t;
      if (ck !== null && ck !== undefined) t.push(Number(ck));
    }
    // (outbox keys and fences: at once if never tried, else at their own retry)
    for (const table of ["outbox", "fences_due"]) {
      const r = this.one(`SELECT MIN(COALESCE(retry_at, ?)) AS t FROM ${table}`, now + 1000)?.t;
      if (r !== null && r !== undefined) t.push(Number(r));
    }
    if (t.length === 0) return;
    this.wakeBy(Math.min(...t));
  }

  /**
   * What `device` is to this account's cloud volumes, now (cloud-route.ts and volume.ts ask on every call): "none"
   * unless it is one of the key chain's current devices; or "session" while the account has no key chain, when a signed-in
   * session is the device. Read from the chain's stored head (written in each append's own transaction) and never from the
   * E2E switch or sync's own state: an account that has a chain is never taken for one that hasn't.
   */
  async cloudDevice(a: { device: string | null }): Promise<"session" | "current" | "none"> {
    if (!this.encrypted()) return "session";
    const devices = JSON.parse(String(this.one("SELECT devices FROM e2e_head WHERE id = 1")!.devices)) as string[];
    return a.device !== null && devices.includes(a.device) ? "current" : "none";
  }
  /**
   * Whether `device`, by `session`, may be told of a volume's changes (volume.ts, the feed): it is the account's now, and
   * the session wasn't revoked here.  `feed`: the volume has a socket of theirs open until then, so it is asked to look
   * again (feedCheck) when a device or a session may have ended.
   */
  async cloudFeed(a: { device: string; session: string; feed?: { vid: string; until: number } }): Promise<boolean> {
    if (a.feed) {
      this.feedsTable();
      this.sql.exec("DELETE FROM cloud_feeds WHERE until <= ?", Date.now());
      this.sql.exec("INSERT INTO cloud_feeds (vid, until) VALUES (?, ?) ON CONFLICT(vid) DO UPDATE SET until = max(until, excluded.until)", a.feed.vid, a.feed.until);
    }
    if ((await this.cloudDevice(a)) === "none") return false;
    return !this.exists() || !this.one("SELECT 1 AS x FROM revoked_sessions WHERE session_hash = ?", a.session);
  }
  private feedsTable() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS cloud_feeds (vid TEXT PRIMARY KEY, until INTEGER NOT NULL)");
  }
  /** The volumes with feed sockets open look at them again: after a change of the key chain, or a session's end.  Never
   * awaited by what made it so: a volume that can't be asked now asks before it next sends anything. */
  private feedsCheck() {
    const ns = (this.env as { SYNC_VOLUME?: Namespace<{ feedCheck(): Promise<void> }> }).SYNC_VOLUME;
    if (!ns || !this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'cloud_feeds'")) return;
    const open = this.sql.exec("SELECT vid FROM cloud_feeds WHERE until > ?", Date.now()).toArray() as Row[];
    this.ctx.waitUntil(Promise.allSettled(open.map((r) => ns.get(ns.idFromName("vol:" + r.vid)).feedCheck())));
  }
  /** Whether a device proved itself for a cloud token (web/workspace/e2e/cloud-token.mjs). */
  async cloudProof(a: { account: string; device: unknown; challenge: unknown; sig: unknown }): Promise<Result<boolean>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account);
      const wait = this.e2eCloudProofs.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many cloud tokens; wait", { retry_after: wait });
      return store.cloudProof(a.device, a.challenge, a.sig);
    });
  }

  /** What a command-line device's token must be bound to now (cloud-cli.ts asks on every request), or null: not one of
   *  this account's current devices of that kind. */
  async cliDevice(a: { account: string; device: unknown }): Promise<Result<string | null>> {
    return attemptAsync(async () => (await this.e2eFor(a.account)).cliBind(a.device));
  }
  /** Whether a command-line device proved itself for a token: what to bind it to, or null. Nothing here is counted for a
   *  failure: a stranger who knows an account and a device can use nothing up. */
  async cliProof(a: { account: string; device: unknown; challenge: unknown; sig: unknown }): Promise<Result<string | null>> {
    return attemptAsync(async () => (await this.e2eFor(a.account)).cliProof(a.device, a.challenge, a.sig, Date.now()));
  }

  /** Each joining device's own bucket (E2E.cliJoinPerMinute), by its code's session: one is made only for a code that is
   *  in use, so there are never many. */
  private cliJoins = new Map<string, Bucket>();
  /** A browser's one-time code for a command-line device, opened or cancelled (cli-join.mjs). */
  async cliOpen(a: { account: string; bind?: { account?: string; generation?: number }; session: unknown; access: unknown }): Promise<Result<{ expires: number }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      const wait = this.e2eMail.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many enrollment messages; wait", { retry_after: wait });
      return store.cliOpen(a.session, a.access, this.e2eNow());
    });
  }
  async cliCancel(a: { account: string; bind?: { account?: string; generation?: number }; session: unknown }): Promise<Result<{ cancelled: true }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      if (typeof a.session === "string") this.cliJoins.delete(a.session);
      return store.cliCancel(a.session);
    });
  }
  /** A command-line device's first request with a code: what its join token names, and how long it has; or null. Nothing
   *  is counted here for a failure (cloud-cli.ts counts them by address). */
  async cliJoin(a: { account: string; session: unknown; access: unknown; msg: unknown }): Promise<Result<{ first: string; lasts: number } | null>> {
    return attemptAsync(async () => {
      const now = this.e2eNow(), r = await (await this.e2eFor(a.account)).cliJoin(a.session, a.access, a.msg, now);
      return r && { first: r.first, lasts: r.until - now };
    });
  }
  /** What a join token opens. Each call asks first whether its code goes on; the chain and the account only once the
   *  person approved this device in the browser (message 4). */
  async cliJoinCall(a: { account: string; session: string; first: string } & ({ read: 2 | 4 } | { post: 3 | 5; msg: unknown } | { chain: number } | { approved: true })): Promise<Result<unknown>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account), now = this.e2eNow();
      if (!store.cliJoined(a.session, a.first, now)) ended();
      let bucket = this.cliJoins.get(a.session);
      if (!bucket) {
        if (this.cliJoins.size >= 64) this.cliJoins.delete(this.cliJoins.keys().next().value!);
        this.cliJoins.set(a.session, (bucket = new Bucket(E2E.cliJoinPerMinute, E2E.cliJoinPerMinute / 60, now)));
      }
      const wait = bucket.take(1, now);
      if (wait) throw new SyncError("rate", "too many requests; wait", { retry_after: wait });
      if ("post" in a) return store.cliPost(a.session, a.first, a.post, a.msg, now);
      const m = store.read(a.session, "read" in a ? a.read : 4, now);
      if (!m) throw new SyncError("missing", "not there yet");
      return "read" in a ? m : "chain" in a ? store.chain(a.chain) : { approved: true };
    });
  }

  // ---- the E2E key chain and the enrollment mailbox (design/e2e-encryption.md §2, PR 2c), behind e2eOn (DEV only)

  /** The account this object was found to be for while it holds no registration (sync off), and its hash. */
  private e2eOwner: { account: string; hash: string } | null = null;
  /**
   * E2E admission, on every call and again in every write's transaction. With sync on: read admission (E2E writes still go
   * through while the account is read-only or full, since removing a device or recovering is a safety action, but never
   * while it is being deleted). With sync off, an account that has a key chain keeps it ("Delete my synced data" does,
   * E2E_KEEP), and its devices still use it: its cloud volumes open only by it, and a lost device must still be removable.
   * So such an account's calls go through too. One with no chain may begin one where there are cloud volumes, whose keys
   * are kept under it: its files need no workspace sync. Elsewhere it turns sync on first; a deleted account has nothing.
   */
  private e2eAdmit(account: string) {
    if (this.exists() && this.state() !== "registering") return this.admit(account, false);
    if (!allowed(this.env, account)) throw new SyncError("forbidden", "sync isn't enabled for this account");
    const mine = this.exists() ? this.get("account_id") === account : this.e2eOwner?.account === account;
    const { CLOUD_VOLUMES, SYNC_VOLUME } = this.env as { CLOUD_VOLUMES?: string; SYNC_VOLUME?: unknown };
    if (!mine || this.deleted() || !(this.encrypted() || (CLOUD_VOLUMES === "1" && SYNC_VOLUME))) throw new SyncError("forbidden", "turn on sync first");
  }
  /** The store, for a call from the Worker: with sync off nothing stored names the account, so whether this object is
   * that account's is decided by the object's own id. */
  private async e2eFor(account: string, bind?: { account?: string; generation?: number }): Promise<E2EStore> {
    if (!this.exists() && this.e2eOwner?.account !== account) {
      const hash = await accountHash(account), ns = this.env.SYNC_ACCOUNT;
      if (ns?.idFromName("acct:" + hash).equals(this.ctx.id)) this.e2eOwner = { account, hash };
    }
    return this.e2e(account, bind);
  }

  /** The checks every E2E call makes: the switch, admission, and the client's binding. Then the account's store, made once. */
  private e2e(account: string, bind?: { account?: string; generation?: number }): E2EStore {
    if (!e2eOn(this.env)) throw new SyncError("forbidden", "end-to-end encryption isn't enabled here");
    this.e2eAdmit(account);
    this.bound(bind?.account, bind?.generation);
    // (every write's transaction checks admission again: a deletion that began during the append's checks wins)
    return (this.e2eStore ??= new E2EStore(this.sql, (f) => this.ctx.storage.transactionSync(() => {
      this.e2eAdmit(account);
      const r = f();
      // (tests only: a commit that fails after the writes, which roll back)
      if (testMode(this.env) && this.e2eFailCommit) {
        this.e2eFailCommit = false;
        throw new Error("the commit failed (test seam)");
      }
      return r;
    }), { aud: e2eAud(this.env.SHARE_DEV === "1"), account: e2eAccount((this.hasMeta() ? this.get("account_hash") : undefined) ?? this.e2eOwner!.hash) },
    // (tests only: an append held between its checks and its transaction)
    () => (testMode(this.env) && this.e2eHold > 0 ? new Promise((r) => setTimeout(r, this.e2eHold)) : Promise.resolve())));
  }

  /** Append a chain entry with its package (keyring, wrappers), checked and stored together. */
  async e2eAppend(a: { account: string; bind?: { account?: string; generation?: number }; entry: unknown; keyring?: unknown; wrappers?: unknown; fresh?: boolean }): Promise<Result<{ seq: number; head: string }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      // (a reset never draws on the appends' bucket, which a compromised device can drain: it is charged to its own
      // bucket, and only once its recovery signature and package have verified)
      let claimed: unknown = null;
      try { claimed = typeof a.entry === "string" ? (JSON.parse(a.entry) as { body?: { op?: unknown } })?.body?.op : null; } catch { /* (the checks refuse it) */ }
      if (claimed !== "reset") {
        const wait = this.e2eAppends.take(1, this.e2eNow());
        if (wait) throw new SyncError("rate", "too many key-chain changes; wait", { retry_after: wait });
      }
      const out = await store.append(a, {
        // (an account's log is served either plaintext or sealed, never both: what it synced in the clear before its first
        // key stays stored, and from here on nothing serves it (plainSeq, notPlain, plainFile) and nothing is added to
        // it. Marked in the append's own transaction, so a plaintext op can't land between the mark and the chain)
        genesis: () => {
          // (sync was never on here, or its data was deleted: there are no such tables, so nothing in the clear)
          if (!this.exists()) return;
          this.set("plain_seq", Number(this.one("SELECT COALESCE(MAX(seq), 0) AS n FROM ops")!.n));
          // (each document, and whether it was deleted for good by then: only the log says that, alone or with the folder
          // it was in, so it is read once more here, an op at a time. The log names documents too of which nothing was sent
          // yet. The index names what an op makes by its device, as 16 hex: a device of another form gets one of those)
          const ix = new SyncIndex(), docs = new Set<string>(), hex = new Map<string, string>();
          for (const row of this.sql.exec('SELECT seq, device, dseq, t, by, op, path, "to", kind, ref, fid, sha256, size, base, parent FROM ops ORDER BY seq')) {
            const o = SyncAccount.opOf(row as Row);
            if ((o.kind === "notebook" || o.kind === "board") && isDocId(o.ref)) docs.add(o.ref);
            if (!hex.has(o.device)) hex.set(o.device, /^[0-9a-f]{16}$/.test(o.device) ? o.device : hex.size.toString(16).padStart(16, "0"));
            reduce(ix, { ...o, device: hex.get(o.device)! });
          }
          this.sql.exec("CREATE TABLE IF NOT EXISTS plain_docs (doc TEXT PRIMARY KEY, gone INTEGER NOT NULL)");
          const keep = (doc: string, gone: boolean) => this.sql.exec("INSERT OR IGNORE INTO plain_docs (doc, gone) VALUES (?, ?)", doc, gone ? 1 : 0);
          for (const d of this.sql.exec("SELECT doc, deleted FROM docs").toArray() as Row[]) keep(String(d.doc), d.deleted != null || ix.gone.has(String(d.doc)));
          for (const doc of docs) keep(doc, ix.gone.has(doc));
        },
        work: () => {
          const wait = this.e2eResetWork.take(1, this.e2eNow());
          if (wait) throw new SyncError("rate", "too many reset attempts; wait", { retry_after: wait });
        },
        verified: () => {
          const wait = this.e2eResets.take(1, this.e2eNow());
          if (wait) throw new SyncError("rate", "too many resets; wait", { retry_after: wait });
        },
      });
      this.feedsCheck();
      return out;
    });
  }


  /** A page of the chain. */
  async e2eChain(a: { account: string; bind?: { account?: string; generation?: number }; from: number }): Promise<Result<ReturnType<E2EStore["chain"]>>> {
    return attemptAsync(async () => (await this.e2eFor(a.account, a.bind)).chain(a.from));
  }

  /** The latest current-epoch wrapper to a current device, or to the recovery key (by account alone). */
  async e2eWrapper(a: { account: string; bind?: { account?: string; generation?: number }; kind: unknown; id?: unknown }): Promise<Result<NonNullable<ReturnType<E2EStore["wrapper"]>>>> {
    return attemptAsync(async () => {
      const w = (await this.e2eFor(a.account, a.bind)).wrapper(a.kind, a.id);
      if (!w) throw new SyncError("missing", "no current wrapper for that recipient");
      return w;
    });
  }

  /** The current epoch's keyring. */
  async e2eKeyring(a: { account: string; bind?: { account?: string; generation?: number }; epoch: number }): Promise<Result<{ keyring: string }>> {
    return attemptAsync(async () => {
      const k = (await this.e2eFor(a.account, a.bind)).keyring(a.epoch);
      if (!k) throw new SyncError("missing", "no keyring for that epoch");
      return k;
    });
  }

  /** A storage volume's wrapped master key, signed by a current device of the chain (volume-key.mjs). */
  async e2eVolumeKeyPut(a: { account: string; bind?: { account?: string; generation?: number }; volume: string; body: Record<string, unknown> }): Promise<Result<Awaited<ReturnType<E2EStore["volumeKeyPut"]>>>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      const wait = this.e2eVolumeKeyPuts.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many volume-key writes; wait", { retry_after: wait });
      return store.volumeKeyPut(a.volume, a.body);
    });
  }

  /** A storage volume's wrapped master keys. */
  async e2eVolumeKeys(a: { account: string; bind?: { account?: string; generation?: number }; volume: string }): Promise<Result<ReturnType<E2EStore["volumeKeys"]>>> {
    return attemptAsync(async () => (await this.e2eFor(a.account, a.bind)).volumeKeys(a.volume));
  }

  /** The storage volumes with wrapped keys, and the epoch each is sealed for. */
  async e2eVolumesSealed(a: { account: string; bind?: { account?: string; generation?: number } }): Promise<Result<ReturnType<E2EStore["volumesSealed"]>>> {
    return attemptAsync(async () => (await this.e2eFor(a.account, a.bind)).volumesSealed());
  }

  /** A cloud volume of this account's is being deleted for good (volume.ts, before it says "deleted"): its keys go with
   * it. Called only by the volume's own object, whatever sync's state is, since the chain's rows outlive sync's. */
  async volumeGone(a: { vid: string }): Promise<void> {
    if (this.encrypted()) this.ctx.storage.transactionSync(() => E2EStore.volumeGone(this.sql, a.vid, this.e2eNow()));
  }

  /** The enrollment mailbox: post one phase's message. */
  async e2eMailPost(a: { account: string; bind?: { account?: string; generation?: number }; session: unknown; phase: unknown; msg: unknown }): Promise<Result<{ expires: number }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      const wait = this.e2eMail.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many enrollment messages; wait", { retry_after: wait });
      return store.post(a.session, a.phase, a.msg, this.e2eNow());
    });
  }

  /** The enrollment mailbox: the new browsers that wait to be answered; and the key chain's last position, for a device to
   *  see that the account's devices changed since it read them. */
  async e2eWaiting(a: { account: string; bind?: { account?: string; generation?: number } }): Promise<Result<{ waiting: { session: string; expires: number }[]; seq: number }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      const wait = this.e2eMail.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many enrollment messages; wait", { retry_after: wait });
      return { waiting: store.waiting(this.e2eNow()), seq: store.storedSeq() };
    });
  }

  /** The enrollment mailbox: read one phase's message. */
  async e2eMailRead(a: { account: string; bind?: { account?: string; generation?: number }; session: unknown; phase: unknown }): Promise<Result<{ msg: string; expires: number }>> {
    return attemptAsync(async () => {
      const store = await this.e2eFor(a.account, a.bind);
      const wait = this.e2eMail.take(1, this.e2eNow());
      if (wait) throw new SyncError("rate", "too many enrollment messages; wait", { retry_after: wait });
      const m = store.read(a.session, a.phase, this.e2eNow());
      if (!m) throw new SyncError("missing", "no such message");
      return m;
    });
  }

  /** The E2E clock: now, except in tests, where a seam may shift it or freeze it (so a rate test's buckets don't refill). */
  private e2eNow(): number {
    return (this.e2eFrozen ?? Date.now()) + this.e2eShift;
  }

  /** Tests only: shift or freeze the E2E clock (freeze: true holds it at this moment, false lets it run), and count the
   * E2E rows. */
  async testE2E(a: { plain?: boolean; plant?: "reservation" | "manifest"; dropBare?: boolean; sealedCap?: number; sealedHold?: number; sealedFirst?: boolean; shareRefs?: { sha256: string; n: number }; shift?: number; freeze?: boolean; failCommit?: boolean; hold?: number; bounds?: { entries?: number; reserve?: number; pageBytes?: number; volumeKeys?: number }; corrupt?: "state_hash" | "hash"; keyrings?: "drop-last" | "swap-last" | "stray-first" }): Promise<Record<string, number> | null> {
    if (!testMode(this.env)) return null;
    if (a.plain !== undefined) this.plainForTests = a.plain;
    if (a.sealedCap !== undefined) this.sealedCap = a.sealedCap;
    if (a.sealedHold !== undefined) this.sealedHold = a.sealedHold;
    if (a.sealedFirst !== undefined) this.sealedFirst = a.sealedFirst;
    // (files in the clear as an upload in progress or a registered chunked file leaves them, one row each; and the bare
    // holdings dropped, so a held manifest's own check is what decides)
    if (a.plant === "reservation" && this.exists()) this.sql.exec("INSERT INTO reservations (id, sha256, bytes, key, expires, ct_sha256) VALUES (?, ?, 1, ?, ?, ?)", randomHex(16), "e".repeat(64), "s/planted/" + randomHex(8), Date.now() + 60_000, "e".repeat(64));
    if (a.plant === "manifest" && this.exists()) {
      this.ensureFiles();
      this.sql.exec("INSERT INTO files (sha256, reg, mdigest, vinc, size, manifest, keys, state, position, sha_state, hold_until, refs, created) VALUES (?, ?, ?, ?, 1, '{}', '[]', 'verifying', 0, NULL, ?, 0, ?)", "f".repeat(64), randomHex(16), "f".repeat(64), randomHex(16), Date.now() + 60_000, Date.now());
    }
    if (a.dropBare && this.exists()) this.sql.exec("DELETE FROM holdings WHERE sha256 NOT LIKE 'a1:%'");
    // (a blob's shared count raised as a document's pin or a chunked file's manifest raises it: no index add)
    if (a.shareRefs && this.exists()) this.sql.exec("UPDATE holdings SET refs = refs + ? WHERE sha256 = ?", a.shareRefs.n, a.shareRefs.sha256);
    if (a.shift !== undefined) this.e2eShift = a.shift;
    if (a.freeze !== undefined) this.e2eFrozen = a.freeze ? Date.now() : null;
    if (a.failCommit !== undefined) this.e2eFailCommit = a.failCommit;
    if (a.hold !== undefined) this.e2eHold = a.hold;
    if (a.bounds !== undefined && this.e2eStore) Object.assign(this.e2eStore.bounds, a.bounds);
    // (a stored keyring row lost, or replaced by other bytes under their own hash, as a storage fault would leave it)
    if (a.keyrings === "drop-last") this.sql.exec("DELETE FROM e2e_keyrings WHERE epoch = (SELECT MAX(epoch) FROM e2e_keyrings)");
    // (a stray row before epoch 1, as a damaged store might hold)
    if (a.keyrings === "stray-first") this.sql.exec("INSERT INTO e2e_keyrings (epoch, generation, suite, prev, prev_ring, hash, bytes) VALUES (0, 'x', 1, 'x', '', 'x', randomblob(60))");
    if (a.keyrings === "swap-last") this.sql.exec("UPDATE e2e_keyrings SET bytes = randomblob(60), hash = 'x' WHERE epoch = (SELECT MAX(epoch) FROM e2e_keyrings)");
    if (a.corrupt === "state_hash" || a.corrupt === "hash") this.sql.exec(`UPDATE e2e_checkpoint SET ${a.corrupt} = 'x' WHERE id = 1`);
    const out: Record<string, number> = {};
    for (const t of ["e2e_chain", "e2e_keyrings", "e2e_wrappers", "e2e_head", "e2e_checkpoint", "e2e_mailbox", "e2e_volume_wraps", "e2e_cli_used", "e2e_cli_joins", "e2e_volumes_gone", "e2e_times"]) {
      const there = this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t);
      out[t] = there ? Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n) : -1;
    }
    if (this.exists()) Object.assign(out, { plain_holdings: Number(this.one("SELECT COUNT(*) AS n FROM holdings WHERE sha256 NOT LIKE 'a1:%'")!.n), plain_reservations: Number(this.one("SELECT COUNT(*) AS n FROM reservations WHERE sha256 NOT LIKE 'a1:%'")!.n), plain_files: this.plaintextManifest() ? Number(this.one("SELECT COUNT(*) AS n FROM files")!.n) : 0 });
    if (this.e2eStore) Object.assign(out, { preflights: this.e2eStore.counters.preflights, transitions: this.e2eStore.counters.transitions, replays: this.e2eStore.counters.replays });
    return out;
  }

  // ---- agents' grants and their requests (web/cloud/design/agent-endpoint.md §1-§3, §7, §8; fs-sync step 1a, behind SYNC_AGENT
  // on DEV).  The tables are made by the first grant, so an account without one is as it was.  The person makes,
  // lists, rotates and revokes grants from a session; an agent's request reaches agentCall only after the Worker has
  // checked its token's form and tag.

  private hasGrants(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'grants'") !== undefined;
  }
  private grantTables() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, agent TEXT NOT NULL, token_hash TEXT NOT NULL, scopes TEXT NOT NULL, run_code INTEGER NOT NULL DEFAULT 0, outward TEXT NOT NULL DEFAULT '[]', rate TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, last_used INTEGER, revoked INTEGER, revoked_reason TEXT, refusal_logged INTEGER)");
    // (one row per request, §8: never the token, never a request's contents)
    this.sql.exec("CREATE TABLE IF NOT EXISTS access_log (id INTEGER PRIMARY KEY, t INTEGER NOT NULL, grant_id TEXT NOT NULL, agent TEXT NOT NULL, verb TEXT NOT NULL, paths TEXT, result TEXT NOT NULL, bytes INTEGER NOT NULL DEFAULT 0)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS access_log_grant ON access_log (grant_id, id)");
    // (the age sweep and the alarm's due time, by time)
    this.sql.exec("CREATE INDEX IF NOT EXISTS access_log_t ON access_log (t)");
    // (the request buckets, kept with the grants: hard ceilings across the object's restarts, a reviewer; a row per
    // live or listed grant and window, and one for the account)
    this.sql.exec("CREATE TABLE IF NOT EXISTS agent_rates (key TEXT PRIMARY KEY, tokens REAL NOT NULL, at INTEGER NOT NULL)");
  }
  /** tests only (testAgent): lowered bounds */
  private agentBounds = { perMinute: AGENT.perMinute, perHour: AGENT.perHour, accountPerMinute: AGENT.accountPerMinute, logRows: AGENT.logRows, logMs: AGENT.logDays * 86400_000, logSweep: AGENT.logSweep, logPage: AGENT.logPage, minuteMs: 60_000, hourMs: 3600_000, dayMs: 86400_000 };

  private grantView(r: Row) {
    return {
      id: String(r.id), agent: String(r.agent), scopes: JSON.parse(String(r.scopes)) as Scope[], run_code: false,
      created: Number(r.created), expires: Number(r.expires), last_used: r.last_used === null ? null : Number(r.last_used),
      revoked: r.revoked === null ? null : Number(r.revoked), revoked_reason: r.revoked_reason === null ? null : String(r.revoked_reason),
    };
  }
  /** Revoked and expired grants stay listed for the person, the newest AGENT.deadGrants of them; older ones go. With at
   * most AGENT.liveGrants live, the table holds at most the two together. */
  private trimDead(now: number) {
    this.sql.exec("DELETE FROM grants WHERE id IN (SELECT id FROM grants WHERE revoked IS NOT NULL OR expires <= ? ORDER BY COALESCE(revoked, expires) DESC, id LIMIT -1 OFFSET ?)", now, AGENT.deadGrants);
    this.sql.exec("DELETE FROM agent_rates WHERE key <> 'account' AND substr(key, 3) NOT IN (SELECT id FROM grants)");
    // (and the list cursors of grants no longer kept: none outlives its grant)
    if (this.hasCursors()) this.sql.exec("DELETE FROM ix_cursors WHERE grant_id NOT IN (SELECT id FROM grants)");
  }
  private hasCursors(): boolean {
    return this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ix_cursors'") !== undefined;
  }
  /** A page of expired list cursors deleted (the alarm's, and a new cursor's); the alarm comes back while any is left.
   *  Expired is the listing's own test: older than `cursorMs` (t < now - cursorMs), so one still good is never swept. */
  private sweepCursors(now: number) {
    if (!this.hasCursors()) return;
    this.sql.exec("DELETE FROM ix_cursors WHERE id IN (SELECT id FROM ix_cursors WHERE t < ? ORDER BY t LIMIT ?)", now - this.ixBounds.cursorMs, this.ixBounds.cursorSweep);
  }
  /** When the oldest list cursor expires (null: none). */
  private cursorDue(): number | null {
    if (!this.hasCursors()) return null;
    const t = this.one("SELECT MIN(t) AS t FROM ix_cursors")?.t;
    return t === undefined || t === null ? null : Number(t) + this.ixBounds.cursorMs + 1;
  }
  /**
   * A request against the persisted buckets (§7; a reviewer: the rates are hard ceilings, so they are kept, not in
   * memory), each `burst` at once and refilled evenly over its window.  All are read first: if one has no request
   * left, the first such in order is answered with the ms until it has one, and nothing is written (a reviewer S4);
   * otherwise one is taken from each, together.  In the caller's transaction.
   */
  private takeRates(buckets: { key: string; burst: number; windowMs: number; limit: string }[], now: number): { limit: string; retry_after: number } | null {
    const left: number[] = [];
    for (const b of buckets) {
      const r = this.one("SELECT tokens, at FROM agent_rates WHERE key = ?", b.key);
      const perMs = b.burst / b.windowMs;
      const tokens = r ? Math.min(b.burst, Number(r.tokens) + Math.max(0, now - Number(r.at)) * perMs) : b.burst;
      if (tokens < 1) return { limit: b.limit, retry_after: Math.max(1, Math.ceil((1 - tokens) / perMs)) };
      left.push(tokens - 1);
    }
    buckets.forEach((b, i) => this.sql.exec("INSERT INTO agent_rates (key, tokens, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET tokens = excluded.tokens, at = excluded.at", b.key, left[i], now));
    return null;
  }
  private liveGrants(now: number): number {
    return Number(this.one("SELECT COUNT(*) AS n FROM grants WHERE revoked IS NULL AND expires > ?", now)!.n);
  }
  private async token(id: string, secret: string): Promise<string> {
    return makeToken(this.env.GRANT_TAG_KEY!, String(this.get("account_hash")), id, secret);
  }

  /**
   * The person makes a grant (the grant dialog's call, §2 way 2): `{agent, scopes, days}`.  Its token is answered
   * once and stored nowhere; the grant keeps SHA-256 of its secret.  Running code and outward actions aren't built,
   * so a grant has neither.
   */
  async grantMake(a: { account: string; agent: unknown; scopes: unknown; days?: unknown }): Promise<Result<{ grant: ReturnType<SyncAccount["grantView"]>; token: string }>> {
    const secret = newSecret();
    const hash = await secretHash(secret);
    const made = attempt(() => this.ctx.storage.transactionSync(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, true);
      let agent: string, scopes: Scope[];
      try {
        agent = checkAgentName(a.agent);
        scopes = checkScopes(a.scopes);
      } catch (e) {
        throw new SyncError("invalid", (e as Error).message);
      }
      const days = a.days === undefined ? AGENT.defaultDays : a.days;
      if (!Number.isSafeInteger(days) || (days as number) < 1 || (days as number) > AGENT.maxDays) throw new SyncError("invalid", `days: 1 to ${AGENT.maxDays}`);
      const now = Date.now();
      this.grantTables();
      if (this.liveGrants(now) >= AGENT.liveGrants) throw new SyncError("limit", `at most ${AGENT.liveGrants} grants at once: revoke one first`, { limit: "grants", max: AGENT.liveGrants });
      let id = newGrantId();
      while (this.one("SELECT 1 AS x FROM grants WHERE id = ?", id)) id = newGrantId();
      this.sql.exec(
        "INSERT INTO grants (id, agent, token_hash, scopes, run_code, outward, rate, created, expires) VALUES (?, ?, ?, ?, 0, '[]', ?, ?, ?)",
        id, agent, hash, JSON.stringify(scopes), JSON.stringify({ per_minute: AGENT.perMinute, per_hour: AGENT.perHour }), now, now + (days as number) * this.agentBounds.dayMs,
      );
      // (its expiry is when the dead grants past the newest 50 are next trimmed: the alarm is set for it now, or brought
      // forward to it, whatever else is due; a reviewer S5)
      this.wakeBy(now + (days as number) * this.agentBounds.dayMs + 1);
      this.trimDead(now);
      // (an account's first grant starts its index, so it is likely ready before the agent's first list)
      if (this.get("ix_state") === undefined && !this.encrypted()) this.indexStart();
      return this.grantView(this.one("SELECT * FROM grants WHERE id = ?", id)!);
    }));
    if ("error" in made) return made;
    return { ok: { grant: made.ok, token: await this.token(made.ok.id, secret) } };
  }

  /** The person's list of grants, live and recent ones, with no secret. */
  async grantList(a: { account: string }): Promise<Result<{ grants: ReturnType<SyncAccount["grantView"]>[] }>> {
    return attempt(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, false);
      if (!this.hasGrants()) return { grants: [] };
      // (live grants, and the newest AGENT.deadGrants revoked or expired ones: a grant that expired since the last
      // trim is past it already, so the list never shows more, whatever has been made since)
      const now = Date.now();
      const rows = this.sql.exec(
        "SELECT * FROM grants WHERE (revoked IS NULL AND expires > ?) OR id IN (SELECT id FROM grants WHERE revoked IS NOT NULL OR expires <= ? ORDER BY COALESCE(revoked, expires) DESC, id LIMIT ?) ORDER BY created DESC, id",
        now, now, AGENT.deadGrants,
      ).toArray() as Row[];
      return { grants: rows.map((r) => this.grantView(r)) };
    });
  }

  /** The person revokes a grant: its token stops at once (§2).  Revoking one already revoked changes nothing. */
  async grantRevoke(a: { account: string; id: unknown }): Promise<Result<{ grant: ReturnType<SyncAccount["grantView"]> }>> {
    return attempt(() => this.ctx.storage.transactionSync(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, false);
      const r = typeof a.id === "string" && GRANT_ID.test(a.id) && this.hasGrants() ? this.one("SELECT * FROM grants WHERE id = ?", a.id) : undefined;
      if (!r) throw new SyncError("missing", "no such grant");
      if (r.revoked === null) this.sql.exec("UPDATE grants SET revoked = ?, revoked_reason = 'person' WHERE id = ?", Date.now(), r.id);
      // (a revoked grant's list cursors go with it, in this transaction)
      if (this.hasCursors()) this.sql.exec("DELETE FROM ix_cursors WHERE grant_id = ?", r.id);
      this.trimDead(Date.now());
      return { grant: this.grantView(this.one("SELECT * FROM grants WHERE id = ?", r.id)!) };
    }));
  }

  /** "New token" (§2, rotation): a live grant's secret replaced; the old token stops at once. */
  async grantRotate(a: { account: string; id: unknown }): Promise<Result<{ grant: ReturnType<SyncAccount["grantView"]>; token: string }>> {
    const secret = newSecret();
    const hash = await secretHash(secret);
    const r = attempt(() => this.ctx.storage.transactionSync(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, true);
      const g = typeof a.id === "string" && GRANT_ID.test(a.id) && this.hasGrants() ? this.one("SELECT * FROM grants WHERE id = ?", a.id) : undefined;
      if (!g) throw new SyncError("missing", "no such grant");
      if (g.revoked !== null || Number(g.expires) <= Date.now()) throw new SyncError("conflict", "this grant is revoked or expired");
      this.sql.exec("UPDATE grants SET token_hash = ? WHERE id = ?", hash, g.id);
      return this.grantView(this.one("SELECT * FROM grants WHERE id = ?", g.id)!);
    }));
    if ("error" in r) return r;
    return { ok: { grant: r.ok, token: await this.token(r.ok.id, secret) } };
  }

  /** The person's view of the access log (§8), newest first, a page at a time; an agent can't read it. */
  async grantLog(a: { account: string; grant?: unknown; before?: unknown }): Promise<Result<{ rows: Row[]; more: boolean }>> {
    return attempt(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, false);
      if (a.grant !== undefined && (typeof a.grant !== "string" || !GRANT_ID.test(a.grant))) throw new SyncError("invalid", "grant");
      if (a.before !== undefined && !isNat(a.before)) throw new SyncError("invalid", "before");
      if (!this.hasGrants()) return { rows: [], more: false };
      const before = (a.before as number | undefined) ?? Number.MAX_SAFE_INTEGER;
      // (only rows within the log's 7 days, whether or not the alarm has deleted the older ones yet)
      const since = Date.now() - this.agentBounds.logMs;
      const rows = (a.grant === undefined
        ? this.sql.exec("SELECT id, t, grant_id, agent, verb, paths, result, bytes FROM access_log WHERE id < ? AND t >= ? ORDER BY id DESC LIMIT ?", before, since, this.agentBounds.logPage + 1)
        : this.sql.exec("SELECT id, t, grant_id, agent, verb, paths, result, bytes FROM access_log WHERE grant_id = ? AND id < ? AND t >= ? ORDER BY id DESC LIMIT ?", a.grant, before, since, this.agentBounds.logPage + 1)
      ).toArray() as Row[];
      return { rows: rows.slice(0, this.agentBounds.logPage), more: rows.length > this.agentBounds.logPage };
    });
  }

  /** One row of the access log (§8), in the caller's transaction, and the log kept to 7 days and its row bound. */
  private logRow(t: number, g: Row, verb: string, paths: string[] | null, result: string) {
    this.sql.exec("INSERT INTO access_log (t, grant_id, agent, verb, paths, result) VALUES (?, ?, ?, ?, ?, ?)", t, g.id, g.agent, verb, paths ? JSON.stringify(paths) : null, result);
    const id = Number(this.one("SELECT last_insert_rowid() AS n")!.n);
    if (id > this.agentBounds.logRows) this.sql.exec("DELETE FROM access_log WHERE id <= ?", id - this.agentBounds.logRows);
    // (rows past the log's age are the alarm's to delete, a page at a time: due when the oldest row ages out)
    this.wakeBy(this.logDue()!);
  }
  /** When the oldest row of the access log is past its age (null: no log, or no rows). */
  private logDue(): number | null {
    if (!this.hasGrants()) return null;
    const t = this.one("SELECT MIN(t) AS t FROM access_log")?.t;
    return t === undefined || t === null ? null : Number(t) + this.agentBounds.logMs + 1;
  }
  /** A page of the access log's rows past its age, deleted. */
  private sweepLog(now: number) {
    if (this.hasGrants()) this.sql.exec("DELETE FROM access_log WHERE id IN (SELECT id FROM access_log WHERE t < ? ORDER BY t LIMIT ?)", now - this.agentBounds.logMs, this.agentBounds.logSweep);
  }
  /** A refused request's row: at most one a minute per grant (§2), so refusals can't be made to write more.  When it
   * was last written is kept on the grant, with the row, so the bound holds across the object's restarts (a reviewer). */
  private logRefusal(t: number, g: Row, verb: string, result: string) {
    const last = g.refusal_logged;
    if (last !== null && last !== undefined && t - Number(last) < AGENT.refusalLogMs) return;
    this.sql.exec("UPDATE grants SET refusal_logged = ? WHERE id = ?", t, g.id);
    this.logRow(t, g, verb, null, result);
  }

  /**
   * An agent's request (§3), after the Worker has checked its token's form and tag and named this object by the
   * token's account hash.  In this order: the grant (it exists, its secret matches, it isn't revoked or expired) and
   * the account (sync on and allowed, active, or readonly for a read); the grant's rates, then the account's; the
   * verb and its scope; then the verb, none of which is built yet (404 `not_built`).  Each answer past the grant's
   * check is a row of the access log; a refusal at it, at most one a minute per grant, and only for a grant that exists.
   */
  async agentCall(a: { hash: string; id: string; secret: string; verb: string; params: unknown }): Promise<{ status: number; body: Record<string, unknown> }> {
    const unauthorized = { status: 401, body: { error: "unauthorized" } };
    // (nothing is made here: an account without sync, or without grants, has no grant to find)
    if (!agentOn(this.env) || !this.exists() || this.get("account_hash") !== a.hash || !this.hasGrants()) return unauthorized;
    const presented = await secretHash(a.secret);
    return this.ctx.storage.transactionSync(() => {
      const now = Date.now();
      const g = this.one("SELECT * FROM grants WHERE id = ?", a.id);
      if (!g) return unauthorized;
      const verb = VERBS.has(a.verb) ? a.verb : "?";
      // (one answer for a wrong secret, a revoked grant and an expired one, §3; the hash compared in constant time)
      if (!same(presented, String(g.token_hash)) || g.revoked !== null || Number(g.expires) <= now) {
        this.logRefusal(now, g, verb, "unauthorized");
        return unauthorized;
      }
      const account = String(this.get("account_id"));
      const st = this.state();
      const refuse = (status: number, error: string, extra: Record<string, unknown> = {}) => {
        this.logRefusal(now, g, verb, error);
        return { status, body: { error, ...extra } };
      };
      if (!allowed(this.env, account)) return refuse(403, "forbidden", { message: "sync isn't enabled for this account" });
      if (st === "registering") return refuse(403, "forbidden", { message: "sync for this account is still being set up; try again in a moment" });
      if (st === "deleting") return refuse(409, "deleting", { message: "this account's sync is being deleted" });
      if (st === "readonly" && !READS.has(verb)) return refuse(409, "readonly", { message: "this account's sync is read-only now" });
      // the grant's rates, then the account's: each a 429 with which limit and when to retry (§7)
      const b = this.agentBounds;
      const over = this.takeRates([
        { key: "m:" + g.id, burst: b.perMinute, windowMs: b.minuteMs, limit: "requests_per_minute" },
        { key: "h:" + g.id, burst: b.perHour, windowMs: b.hourMs, limit: "requests_per_hour" },
        { key: "account", burst: b.accountPerMinute, windowMs: b.minuteMs, limit: "account_requests_per_minute" },
      ], now);
      if (over) return refuse(429, "rate", over);
      this.sql.exec("UPDATE grants SET last_used = ? WHERE id = ?", now, g.id);
      const answer = (status: number, error: string, paths: string[] | null, extra: Record<string, unknown> = {}) => {
        this.logRow(now, g, verb, paths, error);
        return { status, body: { error, ...extra } };
      };
      if (verb === "?") return answer(404, "unknown_verb", null);
      const key = SCOPED[verb];
      if (key === undefined) return answer(404, "not_built", null, { message: "this verb isn't available yet" });
      const p = a.params;
      // (the workspace API's own check of the call, web/workspace/schema.json, the same the page and MCP use: a field
      // it doesn't know, or one of the wrong type, is refused before any path is read)
      const bad = checkCall("workspace." + verb, p);
      if (bad) return answer(400, "invalid", null, { message: bad.slice(0, 200) });
      const need = READS.has(verb) ? "read" : "write";
      const scopes = JSON.parse(String(g.scopes)) as Scope[];
      // (the shared scope rule, web/workspace/agent-scope.ts: the path normalized first, then the agents' reserved
      // folder, then the scopes)
      const sc = scopeCheck(scopes, (p as Record<string, unknown>)[key], need);
      if (sc.verdict === "invalid") return answer(400, "invalid", null, { message: `${key}: not a workspace path` });
      const path = sc.path;
      // (Trash is reached by any grant, and shows only what came from its scope: by each entry's trashed_from, below)
      // (the agents' reserved folder answers as a path that isn't there, below, never as a scope refusal: so a call can't
      // tell what is in it, or whether it exists)
      if (sc.verdict === "out" && !within(path, TRASH)) return answer(403, "scope", [path], { path, access: need });
      // (an encrypted account, e2e PR 5d: its log carries ops the server can't read, so the index derived from it is
      // wrong, not just behind; refused before it is read, before and after the first sealed op, until a device of the
      // person's answers through the relay)
      if (this.encrypted()) return answer(409, "conflict", [path], { reason: "encrypted", message: "this account's files are end-to-end encrypted: an online device of the person's answers this" });
      // the index: ready and caught up with the log, in this same read, or 503 (never a partial index)
      const ixst = this.get("ix_state");
      if (ixst === undefined) this.indexStart();
      if (ixst === "failed") return answer(503, "index_failed", [path], { reason: this.get("ix_reason") ?? null });
      if (ixst !== "ready") return answer(503, "index_building", [path], { retry_after: 1000 });
      // (ready but behind the log, as when ops were accepted while agents were off: building again, the alarm catches up)
      if (Number(this.get("ix_cursor")) !== this.maxSeq()) {
        this.set("ix_state", "building");
        this.wakeBy(now + 1);
        return answer(503, "index_building", [path], { retry_after: 1000 });
      }
      const ok = (body: Record<string, unknown>) => {
        this.logRow(now, g, verb, [path], "ok");
        return { status: 200, body };
      };
      if (verb === "stat") return ok({ entry: this.indexStat(path, scopes) });
      const lp = p as { recursive?: boolean; cursor?: string };
      const r = this.indexList(path, lp.recursive === true, lp.cursor, scopes, String(g.id), this.ixNow ?? now);
      if ("error" in r) return answer(r.status, r.error, [path], r.extra);
      return ok(r);
    });
  }

  /**
   * Tests only: the alarm set to `alarmIn` ms from now (≤ 0: due, as it is between its time and its handler; null: none),
   * then wakeBy(now + `wake`), in this one call, so the handler can't run between; the alarm then, from now.
   */
  async testWake(a: { alarmIn: number | null; wake: number }): Promise<{ alarm: number | null; alarms: number }> {
    if (!testMode(this.env)) return { alarm: null, alarms: 0 };
    const now = Date.now();
    if (a.alarmIn === null) {
      this.alarmAt = null;
      await this.ctx.storage.deleteAlarm();
    } else {
      this.alarmAt = now + a.alarmIn;
      await this.ctx.storage.setAlarm(this.alarmAt);
    }
    this.wakeBy(now + a.wake);
    const at = await this.ctx.storage.getAlarm();
    return { alarm: at === null ? null : at - now, alarms: this.alarms };
  }

  // ---- the agents' index, the server's entries (web/cloud/design/sync-server.md §3; fs-sync step 1a2, behind SYNC_AGENT): the
  // shared reducer, unchanged, over SQLite (entries.ts). `meta` holds its state: ix_state building | ready | failed,
  // ix_cursor (the last op applied), ix_reason (why it failed), ix_n_entries and ix_n_gone. Rulings: a reviewer (LIMITS)
  // and a reviewer (ENGINE) on proposal r1, with a reviewer's conditions; accepted ops always stay accepted.

  private ixBounds = { ...IX };
  /** after a budget stop: how many ops the next backfill step takes (the ones that fitted), in memory */
  private ixCut: number | null = null;
  /** tests only: the alarm leaves the index alone, and testIndex steps it one step at a time */
  private ixManual = false;
  /** tests only: ops are accepted without the live update, as while agents are off */
  private ixNoLive = false;
  /** tests only: the time a list sees (its cursors' ages, the cursors it makes and its sweep), to pin an exact boundary */
  private ixNow: number | null = null;

  private maxSeq(): number {
    return Number(this.one("SELECT COALESCE(MAX(seq), 0) AS n FROM ops")!.n);
  }
  private opsAfter(cursor: number, limit: number): Row[] {
    return this.sql.exec('SELECT seq, device, dseq, t, by, op, path, "to", kind, ref, fid, sha256, size, base, parent FROM ops WHERE seq > ? ORDER BY seq LIMIT ?', cursor, limit).toArray() as Row[];
  }
  /** An op of the log, exactly as a device gets it (index(): absent fields left out), for the reducer. */
  private static opOf(r: Row): SyncOp {
    return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)) as unknown as SyncOp;
  }
  /** Building from the first op, from nothing: an account's first index, or a rebuild. In the caller's transaction.
   * The old index's rows aren't deleted here: a reset, kept in meta (ix_reset), has the alarm delete them a page a step
   * (ENGINE E2 on #913), and the backfill begins only when they are all gone; reads answer 503 meanwhile. */
  private indexStart() {
    for (const q of IX_SCHEMA) this.sql.exec(q);
    this.set("ix_state", "building");
    this.set("ix_cursor", 0);
    this.set("ix_n_entries", 0);
    this.set("ix_n_gone", 0);
    this.set("ix_reset", 1);
    this.sql.exec("DELETE FROM meta WHERE k = 'ix_reason'");
    this.ixCut = null;
    // (an account's first index has nothing to reset; with no ops either, there is nothing to build: ready now)
    if (this.indexEmpty()) {
      this.set("ix_reset", 0);
      if (this.maxSeq() === 0) return this.set("ix_state", "ready");
    }
    this.wakeBy(Date.now() + 1);
  }
  private indexEmpty(): boolean {
    return IX_TABLES.every((t) => !this.one(`SELECT 1 AS x FROM ${t} LIMIT 1`));
  }
  /** One step of a reset: at most `resetPage` rows deleted (and within the step's visits), in one transaction; when
   * none is left, the reset ends and the backfill (from the first op) begins with the next step. */
  private indexResetStep() {
    const b = this.ixBounds, budget = new Budget(b.visits);
    try {
      this.ctx.storage.transactionSync(() => {
        // (each table's page counted first (a visit), then exactly its rows charged and deleted)
        let left = Math.min(b.resetPage, b.visits - IX_TABLES.length - 1);
        if (left <= 0) throw new BudgetStop();
        for (const t of IX_TABLES) {
          if (left <= 0) break;
          budget.charge();
          const k = Number(this.one(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${t} LIMIT ?)`, left)!.n);
          if (!k) continue;
          budget.charge(k);
          this.sql.exec(`DELETE FROM ${t} WHERE rowid IN (SELECT rowid FROM ${t} LIMIT ?)`, k);
          left -= k;
        }
        if (this.indexEmpty()) {
          this.set("ix_reset", 0);
          if (this.maxSeq() === 0) this.set("ix_state", "ready");
        }
      });
    } catch (e) {
      this.indexFail(e instanceof BudgetStop ? "visits" : SyncAccount.failReason(e));
    }
    if (this.get("ix_state") === "building") this.wakeBy(Date.now() + 1);
  }
  /** Failed, sticky until a person's rebuild (ENGINE Q4): in its own transaction, after the failed one rolled back. */
  private indexFail(reason: string) {
    this.ctx.storage.transactionSync(() => {
      this.set("ix_state", "failed");
      this.set("ix_reason", reason);
    });
  }
  /**
   * `rows` applied, in the caller's transaction, charged to `budget` (one, or a fresh one per op: `fresh`); the counts
   * and the cursor kept, and ready if the cursor is the log's last op, in this same transaction. A budget stop or a
   * bound past throws, and the caller's transaction rolls it all back. `done` counts the ops wholly applied.
   */
  private indexApply(rows: Row[], budget: () => Budget, done: { n: number }) {
    const b = this.ixBounds;
    let ents = Number(this.get("ix_n_entries") ?? 0), gone = Number(this.get("ix_n_gone") ?? 0), cursor = Number(this.get("ix_cursor"));
    for (const r of rows) {
      // (a sealed op, e2e PR 5b: the server can't read it, so it never enters the agents' index; its place is passed)
      if (r.op === null || r.op === undefined) {
        cursor = Number(r.seq);
        done.n++;
        continue;
      }
      const res = applyOp(this.sql, SyncAccount.opOf(r), budget());
      ents += res.entries;
      gone += res.gone;
      if (ents > b.entries) throw new IndexBound("entries");
      if (gone > b.gone) throw new IndexBound("gone");
      if (res.largest > b.perFolder) throw new IndexBound("folder");
      cursor = Number(r.seq);
      done.n++;
    }
    this.set("ix_cursor", cursor);
    this.set("ix_n_entries", ents);
    this.set("ix_n_gone", gone);
    if (cursor === this.maxSeq()) this.set("ix_state", "ready");
    // (a live batch longer than one step's ops: the rest is the alarm's, building, never ready behind the log)
    else if (this.get("ix_state") === "ready") {
      this.set("ix_state", "building");
      this.wakeBy(Date.now() + 1);
    }
  }
  /** Whether this account's files are end-to-end encrypted (e2e PR 5d): its key chain exists, durably (the chain survives
   * "Delete my synced data"). From then on the server derives no index from the log and serves none. */
  private encrypted(): boolean {
    return !!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_head'") && !!this.one("SELECT 1 AS x FROM e2e_head WHERE id = 1");
  }
  /** Whether nothing in the clear is taken from this account: it is encrypted, or this site's sync is (web/sync/env.ts
   * e2eOn), where an account that has no key chain yet starts with one. What it synced in the clear before stays as it is. */
  private sealedHere(): boolean {
    return this.encrypted() || (e2eOn(this.env) && !this.plainForTests);
  }
  /** Tests only (testE2E): changes in the clear taken as before sync was encrypted here, to start from. */
  private plainForTests = false;
  /** The last entry of what an end-to-end account's log took in the clear, before its key chain: 0 for none. */
  private plainSeq(): number {
    return Number(this.get("plain_seq") ?? 0);
  }
  /** A document an end-to-end account synced in the clear, before its key chain: still stored, never served or written
   * again. The same notebook syncs on as a new document (`plain_doc`), unless the person had deleted it for good: then it
   * is a deleted one, as any. Asked on every path that names a document. `head`: the seq of its last stored change, 0 for
   * none, so a device that hasn't seen that far knows that another one has newer text. */
  private notPlain(doc: unknown) {
    const p = this.get("plain_seq") === undefined ? undefined : this.one("SELECT p.gone, COALESCE(d.head_seq, 0) AS head FROM plain_docs p LEFT JOIN docs d ON d.doc = p.doc WHERE p.doc = ?", String(doc));
    if (p && Number(p.gone)) throw new SyncError("unknown_doc", "this document was deleted");
    if (p) throw new SyncError("unknown_doc", "this document was synced before the account was end-to-end encrypted: sync it as a new one", { reason: "plain_doc", head: Number(p.head) });
  }
  /** The same of a file: one at its bare SHA-256. `write`: one that isn't whole here yet (sealedHere). */
  private plainFile(address: unknown, write = false) {
    if ((write ? this.sealedHere() : this.encrypted()) && !isKeyedAddress(address)) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: a blob is named by its keyed address", { reason: "sealed_account" });
  }
  /** After ops are accepted: a ready index applies them, all under one budget; any failure fails the index, never the ops. */
  private indexLive() {
    if (!agentOn(this.env) || !this.exists() || this.get("ix_state") !== "ready" || this.ixNoLive || this.encrypted()) return;
    const done = { n: 0 };
    try {
      // (one budget for the whole batch, whatever it holds (PERF P1 on #913): past it, nothing is kept, and the alarm's
      // steps take the batch, as jobs where they must)
      const budget = new Budget(this.ixBounds.visits);
      this.ctx.storage.transactionSync(() => this.indexApply(this.opsAfter(Number(this.get("ix_cursor")), this.ixBounds.ops), () => budget, done));
    } catch (e) {
      // (an op too big for one live update: building again, and the alarm's steps take it, as a job if it must be)
      if (e instanceof BudgetStop) {
        this.ctx.storage.transactionSync(() => this.set("ix_state", "building"));
        this.wakeBy(Date.now() + 1);
      } else this.indexFail(SyncAccount.failReason(e));
    }
  }
  private static failReason(e: unknown): string {
    return e instanceof IndexBound ? e.reason : e instanceof Entangled ? "deferred" : "error";
  }
  /**
   * One alarm step of a building index: at most `ops` ops and `bytes` of their rows, all under one budget of `visits`
   * (rows read and written, the discarded ones counted: a step that stops isn't retried in the same alarm). On a stop,
   * the ops that fitted are the next step's; an op that can't fit a whole budget alone is a job (entries.ts): applied
   * over the steps after, its cursor published when it is whole.
   */
  private indexStep(manual = false) {
    if (this.encrypted()) return;
    if (!agentOn(this.env) || !this.exists() || this.get("ix_state") !== "building" || ((this.ixManual || (testMode(this.env) && Number(this.get("ix_test_manual")) === 1)) && !manual)) return;
    if (Number(this.get("ix_reset") ?? 0) === 1) return this.indexResetStep();
    if (jobGet(this.sql)) return this.indexJobStep();
    const b = this.ixBounds;
    const rows = this.opsAfter(Number(this.get("ix_cursor")), Math.min(b.ops, this.ixCut ?? b.ops));
    let bytes = 0, n = 0;
    for (const r of rows) {
      bytes += JSON.stringify(r).length;
      if (n > 0 && bytes > b.bytes) break;
      n++;
    }
    const budget = new Budget(b.visits), done = { n: 0 };
    try {
      this.ctx.storage.transactionSync(() => {
        if (n === 0) {
          if (Number(this.get("ix_cursor")) === this.maxSeq()) this.set("ix_state", "ready");
          return;
        }
        this.indexApply(rows.slice(0, n), () => budget, done);
      });
      this.ixCut = null;
    } catch (e) {
      if (e instanceof BudgetStop) {
        if (done.n === 0) this.ctx.storage.transactionSync(() => jobPut(this.sql, jobNew(Number(rows[0].seq))));
        else this.ixCut = done.n;
      } else this.indexFail(SyncAccount.failReason(e));
    }
    if (this.get("ix_state") === "building") this.wakeBy(Date.now() + 1);
  }
  /**
   * One step of the op in its job: as much as a fresh budget holds, in one transaction. Whole ("done"), the counts and
   * the cursor publish with that step's last writes (ready if it is the log's last op); "skip": only the cursor moves
   * (the op changes nothing, as the reducer would have it). A run phase that can't fit a fresh budget fails the index.
   */
  private indexJobStep() {
    const b = this.ixBounds, budget = new Budget(b.visits);
    try {
      this.ctx.storage.transactionSync(() => {
        const job = jobGet(this.sql)!;
        const row = this.one('SELECT seq, device, dseq, t, by, op, path, "to", kind, ref, fid, sha256, size, base, parent FROM ops WHERE seq = ?', job.seq);
        if (!row) throw new Error("a job's op isn't in the log");
        const r = jobStep(this.sql, job, SyncAccount.opOf(row), budget, true, b.jobPage);
        if (r.largest > b.perFolder) throw new IndexBound("folder");
        if (r.result === "more") return jobPut(this.sql, job);
        jobPut(this.sql, null);
        if (r.result === "done") {
          const ents = Number(this.get("ix_n_entries") ?? 0) + job.entries, gone = Number(this.get("ix_n_gone") ?? 0) + job.gone;
          if (ents > b.entries) throw new IndexBound("entries");
          if (gone > b.gone) throw new IndexBound("gone");
          this.set("ix_n_entries", ents);
          this.set("ix_n_gone", gone);
        }
        this.set("ix_cursor", job.seq);
        if (job.seq === this.maxSeq()) this.set("ix_state", "ready");
      });
    } catch (e) {
      this.indexFail(e instanceof BudgetStop ? "visits" : SyncAccount.failReason(e));
    }
    if (this.get("ix_state") === "building") this.wakeBy(Date.now() + 1);
  }

  /** A document's revision, as `list`, `stat` and (1d) `read` give it: its epoch and head, one token. */
  private docRevision(ref: string | undefined): string | undefined {
    const d = ref ? this.one("SELECT epoch, head_seq FROM docs WHERE doc = ?", ref) : undefined;
    return d ? `${d.epoch}.${d.head_seq}` : undefined;
  }
  private entryView(e: SyncEntry) {
    const v: Record<string, unknown> = { path: e.path, kind: e.kind, created: e.created, updated: e.updated, by: e.by };
    if (e.fid !== undefined) v.fid = e.fid;
    if (e.ref !== undefined) {
      v.ref = e.ref;
      const rev = this.docRevision(e.ref);
      if (rev !== undefined) v.revision = rev;
    }
    if (e.sha256 !== undefined) v.sha256 = e.sha256;
    if (e.size !== undefined) v.size = e.size;
    if (e.trashed) v.trashed = e.trashed;
    return v;
  }
  private entryAt(path: string): SyncEntry | undefined {
    const k = this.one("SELECT id FROM ix_keys WHERE key = ?", path.normalize("NFC"));
    const r = k ? this.one("SELECT data FROM ix_entries WHERE id = ?", k.id) : undefined;
    return r ? (JSON.parse(String(r.data)) as SyncEntry) : undefined;
  }
  /** Whether a grant sees a path in Trash: what came from its scope (the entry put in Trash, by its trashed.from). */
  private trashVisible(path: string, scopes: Scope[], tops: Map<string, boolean>): boolean {
    if (path === TRASH) return true;
    const top = TRASH + "/" + path.slice(TRASH.length + 1).split("/")[0];
    let v = tops.get(top);
    if (v === undefined) {
      const t = this.entryAt(top);
      v = !!t?.trashed && inScope(scopes, t.trashed.from, "read");
      tops.set(top, v);
    }
    return v;
  }
  private indexStat(path: string, scopes: Scope[]) {
    if (within(path, TRASH) && !this.trashVisible(path, scopes, new Map())) return null;
    if (reserved(path)) return null;
    const e = this.entryAt(path);
    return e ? this.entryView(e) : null;
  }
  /**
   * A page of `folder` (its children, or with `recursive` everything under it), by path after `cursor`: at most `page`
   * entries, and at most `examined` rows looked at whatever is filtered out (a reviewer's read condition), then a cursor.
   * Trash shows only what came from the grant's scope, and is left out of anything listed from outside it.
   */
  private indexList(folder: string, recursive: boolean, cursor: string | undefined, scopes: Scope[], grant: string, now: number): { entries: unknown[]; cursor: string | null } | { status: number; error: string; extra: Record<string, unknown> } {
    const b = this.ixBounds;
    const missing = { status: 404, error: "missing", extra: { path: folder } };
    // (a folder in Trash the grant can't see answers as one that isn't there: its visibility first, then whether it is)
    if (within(folder, TRASH) && folder !== TRASH && !this.trashVisible(folder, scopes, new Map())) return missing;
    // (the agents' reserved folder, and everything in it, as a folder that isn't there)
    if (reserved(folder)) return missing;
    // (the folder as stored: its children's paths extend that spelling, whatever form, NFC or not, the call gave)
    if (folder !== "/" && folder !== TRASH) {
      const f = this.entryAt(folder);
      if (!f || f.kind !== "folder") return missing;
      folder = f.path;
    }
    const prefix = folder === "/" ? "/" : folder + "/";
    // (a cursor is an id this grant's listing of this folder was given, kept here: never a path, so a page that ends on
    // a row the grant can't see says nothing of it; any other cursor is refused)
    let after = "";
    if (cursor !== undefined) {
      const c = /^[0-9a-f]{32}$/.test(cursor) ? this.one("SELECT grant_id, folder, recursive, after, t FROM ix_cursors WHERE id = ?", cursor) : undefined;
      if (!c || c.grant_id !== grant || c.folder !== folder || Number(c.recursive) !== (recursive ? 1 : 0) || Number(c.t) < now - b.cursorMs) return { status: 400, error: "invalid", extra: { message: "cursor: unknown or expired; list again from the start" } };
      after = String(c.after);
    }
    const rows = recursive
      ? (this.sql.exec("SELECT path, data FROM ix_entries WHERE path > ? AND path >= ? AND path < ? ORDER BY path LIMIT ?", after, prefix, folder === "/" ? "0" : folder + "0", b.examined + 1).toArray() as Row[])
      : (this.sql.exec("SELECT e.path AS path, e.data AS data FROM ix_children c JOIN ix_entries e ON e.id = c.id WHERE c.pk = ? AND e.path > ? ORDER BY e.path LIMIT ?", folder.normalize("NFC"), after, b.examined + 1).toArray() as Row[]);
    const inTrash = within(folder, TRASH), tops = new Map<string, boolean>(), out: unknown[] = [];
    let examined = 0, last: string | null = null;
    for (const r of rows) {
      if (examined === b.examined || out.length === b.page) break;
      examined++;
      const path = String(r.path);
      last = path;
      if (inTrash ? !this.trashVisible(path, scopes, tops) : within(path, TRASH) || reserved(path)) continue;
      out.push(this.entryView(JSON.parse(String(r.data)) as SyncEntry));
    }
    if (!(rows.length > examined) || last === null) return { entries: out, cursor: null };
    // (the continuation kept: the newest `cursors` per grant, each for `cursorMs`; expired ones swept a page at a time)
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
    this.sql.exec("INSERT INTO ix_cursors (id, grant_id, folder, recursive, after, t) VALUES (?, ?, ?, ?, ?, ?)", id, grant, folder, recursive ? 1 : 0, last, now);
    this.sql.exec("DELETE FROM ix_cursors WHERE grant_id = ? AND id NOT IN (SELECT id FROM ix_cursors WHERE grant_id = ? ORDER BY rowid DESC LIMIT ?)", grant, grant, b.cursors);
    this.sweepCursors(now);
    // (the alarm deletes it once it has expired, if nothing else does first)
    this.wakeBy(now + b.cursorMs + 1);
    return { entries: out, cursor: id };
  }

  /** The person rebuilds a failed (or any) index from the first op, single-flight: one already building is left as it is. */
  async indexRebuild(a: { account: string }): Promise<Result<{ state: string }>> {
    return attempt(() => this.ctx.storage.transactionSync(() => {
      if (!agentOn(this.env)) throw new SyncError("forbidden", "agents aren't enabled here");
      this.admit(a.account, false);
      if (this.encrypted()) throw new SyncError("conflict", "this account's files are end-to-end encrypted: the server keeps no index of them", { reason: "encrypted" });
      if (this.get("ix_state") !== "building") this.indexStart();
      return { state: String(this.get("ix_state")) };
    }));
  }

  /** Tests only: the index's bounds lowered, and its state. */
  async testIndex(a: { bounds?: Partial<typeof IX>; step?: boolean; manual?: boolean; noLive?: boolean; orphan?: boolean; sweep?: boolean | number; now?: number | null }): Promise<Record<string, unknown>> {
    if (!testMode(this.env)) return {};
    // (a cursor row whose grant isn't there, as one revoked before this release left: for trimDead's sweep)
    // (one sweep of expired cursors, as one alarm step runs it: now, or at the time given)
    if (a.sweep !== undefined && a.sweep !== false) this.sweepCursors(typeof a.sweep === "number" ? a.sweep : Date.now());
    if (a.now !== undefined) this.ixNow = a.now;
    if (a.orphan && this.hasCursors()) this.sql.exec("INSERT INTO ix_cursors (id, grant_id, folder, recursive, after, t) VALUES (?, 'zzzzzzzzzzzz', '/', 0, '/', ?)", "f".repeat(32), Date.now());
    if (a.bounds) Object.assign(this.ixBounds, a.bounds);
    if (a.manual !== undefined) {
      this.ixManual = a.manual;
      // (kept in storage too, so a restart in a test doesn't let the alarm run what the test steps)
      if (this.exists()) this.set("ix_test_manual", a.manual ? 1 : 0);
    }
    if (a.noLive !== undefined) this.ixNoLive = a.noLive;
    if (a.step) this.indexStep(true);
    const has = this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ix_entries'") !== undefined;
    const n = (t: string) => (has ? Number(this.one(`SELECT COUNT(*) AS n FROM ${t}`)!.n) : 0);
    return { state: this.get("ix_state") ?? null, cursor: Number(this.get("ix_cursor") ?? 0), max: this.exists() ? this.maxSeq() : 0, reason: this.get("ix_reason") ?? null, entries: n("ix_entries"), gone: n("ix_gone"), cut: this.ixCut, alarm: await this.ctx.storage.getAlarm(), job: has ? (jobGet(this.sql)?.phase ?? null) : null, stage: n("ix_stage"), n: Number(this.get("ix_n_entries") ?? 0), g: Number(this.get("ix_n_gone") ?? 0), reset: Number(this.get("ix_reset") ?? 0), cursors: n("ix_cursors"), cursorTimes: has && this.hasCursors() ? (this.sql.exec("SELECT t FROM ix_cursors ORDER BY t").toArray() as Row[]).map((r) => Number(r.t)) : [], rows: has ? IX_TABLES.reduce((a, t) => a + n(t), 0) : 0 };
  }

  /** Tests only: lower the agents' bounds, or expire a grant now. */
  async testAgent(a: { perMinute?: number; perHour?: number; accountPerMinute?: number; logRows?: number; logMs?: number; logSweep?: number; logPage?: number; readonly?: boolean; noArm?: boolean; expireLive?: boolean; dayMs?: number; expireIn?: { id: string; ms: number }; revokeQuiet?: string; clearAlarm?: boolean; sweepNow?: boolean; minuteMs?: number; hourMs?: number; resetRates?: boolean; expire?: string }): Promise<{ log: number; grants: number; rates: number; rateRows: string; alarm: number | null }> {
    if (!testMode(this.env)) return { log: 0, grants: 0, rates: 0, rateRows: "", alarm: null };
    const b = this.agentBounds;
    if (a.perMinute !== undefined) b.perMinute = a.perMinute;
    if (a.perHour !== undefined) b.perHour = a.perHour;
    if (a.logRows !== undefined) b.logRows = a.logRows;
    if (a.logMs !== undefined) b.logMs = a.logMs;
    if (a.logSweep !== undefined) b.logSweep = a.logSweep;
    if (a.logPage !== undefined) b.logPage = a.logPage;
    if (a.dayMs !== undefined) b.dayMs = a.dayMs;
    // (the state a plan without sync gives an account, §6.2, set directly)
    if (a.readonly && this.exists()) this.set("state", "readonly");
    if (a.accountPerMinute !== undefined) b.accountPerMinute = a.accountPerMinute;
    if (a.minuteMs !== undefined) b.minuteMs = a.minuteMs;
    if (a.hourMs !== undefined) b.hourMs = a.hourMs;
    if (a.resetRates && this.hasGrants()) this.sql.exec("DELETE FROM agent_rates");
    if (a.expire !== undefined && this.hasGrants()) this.sql.exec("UPDATE grants SET expires = ? WHERE id = ?", Date.now(), a.expire);
    if (a.expireLive && this.hasGrants()) {
      const now = Date.now();
      this.sql.exec("UPDATE grants SET expires = ? WHERE revoked IS NULL AND expires > ?", now, now);
    }
    // (as the alarm arm() set for that expiry would fire now)
    if (a.expire !== undefined || a.expireLive) this.wakeBy(Date.now() + 1);
    // (a grant set to expire in `ms`, with no alarm armed for it here: only arm() can schedule its trim)
    if (a.expireIn && this.hasGrants()) this.sql.exec("UPDATE grants SET expires = ? WHERE id = ?", Date.now() + a.expireIn.ms, a.expireIn.id);
    // (a grant revoked directly, with no trim and no alarm: only arm() can have the table trimmed)
    if (a.revokeQuiet && this.hasGrants()) this.sql.exec("UPDATE grants SET revoked = ? WHERE id = ?", Date.now(), a.revokeQuiet);
    if (a.clearAlarm) {
      await this.ctx.storage.deleteAlarm();
      this.alarmAt = null;
    }
    // (one sweep step, as one alarm would run it: a page of aged rows)
    if (a.sweepNow) this.sweepLog(Date.now());
    const due = a.logMs !== undefined && !a.noArm ? this.logDue() : null;
    if (due !== null) this.wakeBy(due);
    const count = (table: string) => (this.hasGrants() ? Number(this.one(`SELECT COUNT(*) AS n FROM ${table}`)!.n) : 0);
    const rows = this.hasGrants() ? JSON.stringify(this.sql.exec("SELECT key, tokens, at FROM agent_rates ORDER BY key").toArray()) : "[]";
    return { log: count("access_log"), grants: count("grants"), rates: count("agent_rates"), rateRows: rows, alarm: await this.ctx.storage.getAlarm() };
  }

  /** The alarm: settle pins whose answer was lost (§4.3), and forget revoked sessions past their expiry. */
  async alarm(): Promise<void> {
    // (this alarm has fired: the next is whatever arm() sets at the end)
    this.alarmAt = null;
    // (sockets past their stored end first: checked once, kept or closed; arm() then sets the next earliest end)
    await this.sweepSockets(Date.now());
    if (!this.hasMeta()) return;
    // (the last purge's D1 record, if it is still to be written: a failure is retried, from arm())
    await this.recordPurged();
    if (!this.exists()) {
      this.arm();
      return;
    }
    this.ensureOutboxBytes();
    if (this.state() === "deleting") {
      let done = false;
      try {
        if (!this.purgeHeld) {
          if (testMode(this.env)) this.purgeSteps.push(Date.now());
          done = await this.purgeStep();
        }
      } catch {}
      // (a full page goes on after PURGE_PACE_MS: at most 4 steps a second an account, a reviewer's bound)
      if (!done) this.wakeBy(Date.now() + (this.purgeAgain ? PURGE_PACE_MS : testMode(this.env) ? 200 : 30_000));
      return;
    }
    const now = Date.now();
    if ((await this.retainChecked(now)) !== "keep-going") return;
    this.sql.exec("DELETE FROM revoked_sessions WHERE expires < ?", now);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM finalized WHERE at < ?", now - IDLE_HOLDING_MS);
      // reservations whose upload died: their bytes come back, and their object (if any) goes, unless a holding uses it
      for (const r of this.sql.exec("SELECT id, bytes, key FROM reservations WHERE expires < ? LIMIT 200", now).toArray() as Row[]) {
        this.sql.exec("DELETE FROM reservations WHERE id = ?", r.id);
        this.addUsed(-Number(r.bytes));
        if (!this.one("SELECT 1 AS x FROM holdings WHERE key = ?", r.key)) this.toOutbox(String(r.key), Number(r.bytes), now);
      }
      // holdings nothing refers to, a day after their upload
      for (const h of this.sql.exec("SELECT sha256, key, size FROM holdings WHERE refs <= 0 AND created < ? LIMIT 200", now - IDLE_HOLDING_MS).toArray() as Row[]) {
        this.sql.exec("DELETE FROM holdings WHERE sha256 = ?", h.sha256);
        this.addUsed(-Number(h.size));
        this.toOutbox(String(h.key), Number(h.size), now);
      }
    });
    // unused chunked-file registrations past their hold (§4.3 of design/tiered-files.md): a page a step
    if (this.retireExpired(now)) this.wakeBy(Date.now() + 1);
    // the access log's rows past its 7 days (web/cloud/design/agent-endpoint.md §8): a page a step, and arm() below sets the next
    // step at once while any is left
    this.sweepLog(now);
    // the agents' list cursors past their expiry: a page a step, and arm() below sets the next
    this.sweepCursors(now);
    // the agents' index, a bounded step of its backfill (fs-sync 1a2)
    this.indexStep();
    // grants that expired since: the newest AGENT.deadGrants dead ones kept (a reviewer L1), with nothing else needed
    if (this.hasGrants()) this.trimDead(now);
    // the outbox: R2 first, the row only once R2 has deleted it; a key that fails waits its own backoff
    const bucket = this.r2();
    if (bucket)
      for (const o of this.sql.exec("SELECT key, tries FROM outbox WHERE retry_at IS NULL OR retry_at <= ? LIMIT 100", now).toArray() as Row[]) {
        try {
          await bucket.delete(String(o.key));
          this.ctx.storage.transactionSync(() => this.outboxDone(String(o.key)));
        } catch {
          this.sql.exec("UPDATE outbox SET retry_at = ?, tries = tries + 1 WHERE key = ?", Date.now() + this.backoff(Number(o.tries)), o.key);
        }
      }
    if (bucket) await this.backfillOutbox(bucket);
    // fences a revoke couldn't deliver yet, and expired leases, tickets and records
    await this.fenceDue();
    this.sql.exec("DELETE FROM doc_sockets WHERE expires < ?", now);
    this.sql.exec("DELETE FROM tickets WHERE expires < ?", now);
    this.sql.exec("DELETE FROM ticket_docs WHERE expires < ?", now);
    // pins whose every attempt has lapsed (a lost answer, or a crash): decided from the document
    const late = this.sql.exec("SELECT doc, epoch, ref, sha256 FROM pins WHERE state = 'pending' AND lapse + ? < ? AND (retry_at IS NULL OR retry_at <= ?) LIMIT 100", this.settleMs(), now, now).toArray() as Row[];
    const byDoc = new Map<string, PinKey[]>();
    for (const p of late) byDoc.set(String(p.doc), [...(byDoc.get(String(p.doc)) ?? []), { doc: String(p.doc), epoch: Number(p.epoch), ref: String(p.ref), sha256: String(p.sha256) }]);
    for (const [doc, keys] of byDoc) await this.decidePins(doc, keys);
    await this.settleHolds();
    // (checkpoint candidates due to settle, acknowledge or reconcile: BH-0 r9 §6.4)
    await this.settleCks();
    await this.tendClaim();
    this.alarms++;
    this.arm();
  }
}

/** The limits CoCalc sent, checked: every number a safe integer, never a missing one read as zero (§6). */
/**
 * A deployment whose sign-in is its own (AUTH_PROVIDER "local"): its sync plan, SYNC_PLAN (JSON, the same fields as
 * CoCalc's answer: storage_bytes, max_file_bytes, sync {enabled, version_bytes, read_bytes_per_day, ...}), checked as
 * CoCalc's is.  Missing or invalid: null (no sync).
 */
const localMode = (env: SyncEnv) => (env as SyncEnv & { AUTH_PROVIDER?: string }).AUTH_PROVIDER === "local";
type Override = { storage_bytes: number; max_file_bytes: number } | null;
/** The account's own limits row (account_limits, the admin's per-account setting), null when it has none */
async function accountOverride(env: SyncEnv, account: string): Promise<Override | "unknown"> {
  if (!env.SHARE_DB) return "unknown";
  try {
    return (await env.SHARE_DB.prepare("SELECT storage_bytes, max_file_bytes FROM account_limits WHERE account_id = ?1").bind(account).first<{ storage_bytes: number; max_file_bytes: number }>()) ?? null;
  } catch {
    return "unknown";
  }
}
export function localPlan(env: SyncEnv, override: Override | "unknown" = null): Limits | null {
  if (!localMode(env) || override === "unknown") return null;
  try {
    const plan = JSON.parse((env as SyncEnv & { SYNC_PLAN?: string }).SYNC_PLAN ?? "null") as Record<string, unknown> | null;
    // (an account's own row sets its storage and file sizes, as it does for sharing: one budget for both, §6.1)
    const l = checkLimits(override && plan && typeof plan === "object" ? { ...plan, storage_bytes: override.storage_bytes, max_file_bytes: override.max_file_bytes } : plan);
    // (a file allowance above the storage allowance is inconsistent, whichever set it: no plan, as sharing decides)
    return l.max_file_bytes <= l.storage_bytes ? l : null;
  } catch {
    return null;
  }
}
export function checkLimits(v: unknown): Limits {
  const o = v as Record<string, any>;
  const n = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0;
  if (!o || !n(o.storage_bytes) || !n(o.max_file_bytes)) throw new Error("bad limits");
  const s = o.sync;
  // (a missing or malformed sync plan is CoCalc not answering properly: an outage, which keeps the
  // last good limits, never "sync off" or zero, LIMIT-7FB-3; a plan without sync says enabled: false)
  if (!s || typeof s !== "object" || typeof s.enabled !== "boolean" || !n(s.version_bytes) || !n(s.read_bytes_per_day)) throw new Error("bad limits");
  // (an optional field that is present must be valid: a malformed one is CoCalc answering badly, which keeps the last good
  // limits, never this server's fallback; 0 is 0, a reviewer's #880 SEC 2)
  if (s.verify_bytes_per_day !== undefined && !n(s.verify_bytes_per_day)) throw new Error("bad limits");
  // (a sync.storage_bytes CoCalc may still send is ignored: storage_bytes is the one budget, §6.1)
  // (how long synced data is kept read-only after a membership ends, §6.2: CoCalc's, 90 days if it says nothing)
  // (the fence rows each new document keeps, LIMIT-PR13-1: an admin-configurable default, clamped in charge.ts's fenceRows)
  // (2b r4 §5: the snapshots kept, K, per tier; absent, its DEV default, charge.ts's snapshotsKept: the numeric K
  // per tier is William's decision, still to come)
  const sync = { enabled: s.enabled, version_bytes: s.version_bytes, read_bytes_per_day: s.read_bytes_per_day, ...(n(s.retention_days) ? { retention_days: s.retention_days } : {}), ...(n(s.doc_fence_rows) ? { doc_fence_rows: s.doc_fence_rows } : {}), ...(n(s.claims_unused) ? { claims_unused: s.claims_unused } : {}), ...(n(s.snapshots_kept) ? { snapshots_kept: s.snapshots_kept } : {}), ...(s.verify_bytes_per_day !== undefined ? { verify_bytes_per_day: s.verify_bytes_per_day } : {}) };
  // (the membership's name and what a larger one allows: optional while CoCalc doesn't send them; present, they
  // must be valid, or the record is CoCalc answering badly, which keeps the last good limits. An upgrade map needs a
  // tier, and each offer must be a larger value than this membership's)
  const tierOk = (t: unknown) => typeof t === "string" && t.length > 0 && [...t].length <= 64 && !/[\u0000-\u001f\u007f-\u009f]/.test(t);
  if (o.tier !== undefined && !tierOk(o.tier)) throw new Error("bad limits");
  let upgrade: Upgrade | undefined;
  if (o.upgrade !== undefined) {
    if (!o.upgrade || typeof o.upgrade !== "object" || Array.isArray(o.upgrade)) throw new Error("bad limits");
    // (a non-empty map needs the membership's name: an offer is worded against it)
    if (o.tier === undefined && Object.keys(o.upgrade).length > 0) throw new Error("bad limits");
    upgrade = {};
    for (const f of ["storage_bytes", "max_file_bytes"] as const) {
      const u = (o.upgrade as Record<string, any>)[f];
      if (u === undefined) continue;
      if (u === null) upgrade[f] = null;
      else if (u && typeof u === "object" && tierOk(u.tier) && n(u.value) && u.value > o[f]) upgrade[f] = { tier: u.tier, value: u.value };
      else throw new Error("bad limits");
    }
  }
  return { storage_bytes: o.storage_bytes, max_file_bytes: o.max_file_bytes, sync, ...(n(o.issued) ? { issued: o.issued } : {}), ...(o.tier !== undefined ? { tier: o.tier } : {}), ...(upgrade ? { upgrade } : {}) };
}

/** A membership refusal's fields: the tier, and the least larger membership when CoCalc names one.
 * None when CoCalc hasn't said the membership's name, so the client then words the refusal as before. */
export function membershipOf(l: Limits, limit: MembershipLimit): { tier?: string; upgrade_tier?: string; upgrade_max?: number } {
  if (l.tier === undefined) return {};
  const u = l.upgrade?.[limit];
  return u ? { tier: l.tier, upgrade_tier: u.tier, upgrade_max: u.value } : { tier: l.tier };
}

/** A pin's whole identity (§4.3). */
interface PinKey { doc: string; epoch: number; ref: string; sha256: string }
/** The patch id in a pin's ref, `patch:<client>:<cseq>:<id>`. */
const idOfRef = (ref: string) => ref.slice(ref.lastIndexOf(":") + 1);

/** A batch's (or a clear's root's) `fgen` (r9 §5.8): one generation for every client in it, and no other. */
function fgenOf(v: unknown, b: Batch): Record<string, number> {
  return Object.fromEntries(docCheck(() => checkFgen(v, new Set(b.patches.map((e) => clientOf(e.id))))));
}
