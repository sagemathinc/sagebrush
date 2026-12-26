// The sync client's sender (design/sync-client.md §3, C1, L2, L3, L4; step 3): the one tab per device and
// namespace that holds the Web Lock, opens the account socket, and sends the outbox.
//
// - The namespace is the account's hash (from /api/share/me's account_id, hashed as the server hashes it), the
//   generation, and this workspace's device.  The generation is read from GET /api/sync/v1/status before the
//   lock is asked for (the lock is per namespace), and checked against `welcome`'s: if they differ, the socket
//   is closed and the client starts again with the new namespace, whose outbox is its own (C1).
// - Each connection takes a new lease (switchTo), and sends only records read under it.  On `welcome`, every
//   record not yet accepted is sent again, unchanged, from the lowest, in dseq order: the server answers one it
//   has decided with its stored decision (lost acks, §5.2).
// - An `ack`'s per-op decisions go to the outbox (Outbox.acked): accepted records stay until their echo; a refused
//   one is removed, and the rebuild is asked for (`sync:<ns>:rebuild`), which step 4 does.  A top-level error
//   (`rate`, `busy`, `order`, `invalid`, `readonly`, …) or a closed socket never removes a record: the sender
//   waits for what is in flight, then sends again from the lowest undecided record, after its timer.
// - This device's echo in an `index` (its device, a dseq in the outbox, the same op) confirms its record
//   (Outbox.confirmed).  Step 3 applies nothing else from the server and keeps no cursor: the cursor is in memory
//   only, and other devices' ops go to `onIndex`, which step 4 gives (with the confirmed index and its cursor,
//   written in one transaction, C3).  The log is read only as far as it must be (the hardening review's LIMIT-PR58-3): from just
//   before the oldest record accepted and awaiting its echo (else from the in-memory cursor), up to a fixed target,
//   the newest such record's seq (and, with onIndex, welcome's index_head), in pulls paced by a bucket, at most
//   CLIENT.replayPages pages a connection; a `more` page that doesn't move the cursor is refused.
// - A data file's bytes go up before its op: `blobs/check` (at most 1,000 hashes a request), then
//   `PUT /blob/<sha256>` for those missing, at most 2 at once, each reserving size × COPIES from the page's
//   reservation before its bytes are read (L2).  An op whose bytes can't be uploaded yet (a timer, storage_full)
//   isn't sent, nor any after it: a `missing` refusal would be final.  One whose bytes this device no longer has,
//   or that the server refuses for good (too large), is sent all the same: the server decides (C1).
// - Pace (L3): at most 1,500 ops a minute (a token bucket counting resends too), at most 8 requests unanswered.
//   Each kind of work has one retry timer, persisted in meta (`sync:<ns>:retry:<kind>`), so a reload or a
//   reconnect doesn't reset it: retry_after when the server gives one, else 1 s doubling to 60 s, ±20%.
// - storage_full pauses uploads (`sync:<ns>:paused`) until its retry_after, a `welcome` with another generation
//   or state, or the person's resume().
import { COPIES, LEGACY_MAX, type Workspace } from "./api";
import { inTx, req } from "./db";
import { Outbox, Fenced, switchTo, renewLease, sender, obligate, REFUSALS_KEPT, rebuildKey, wireOf, ownedSeq, SealedMismatch, type Stays, type Unsent, type Lease, type OutboxRecord, type ReleaseResend, type WireOp } from "./sync-outbox";
import type * as SealMod from "./sync-seal";
import { seedLedger, hubOf, driveObsolete, ledgerKeys } from "./sync-ledger";
import { underLease, bytesFor } from "./sync-pins";
import { cursorOf, applyOps, genPrefix, genKey, idbStore, drainConfirmed, sealedPullKey, sealedPage, addrKey, emptiedEnd, goneSince, placeAgain } from "./sync-confirmed";
import { unplaced } from "./sync-view";
import { capture as captureAdoption } from "./sync-adopt";
import { makeNoCopies } from "./sync-nocopy";
import { KEPT_OUT, offAccount, tellKept } from "./sync-kept";
import { SENDER_HOLD, ReplayHalted, runReplay } from "./sync-replay";
import { Halt } from "./sync-overlay";
import { ReleaseHalt, RELEASE_OP as RELEASE, REFS, addRow, duePairs, heldAs, refusalVerdict, type RefPair } from "./sync-refs";
import { rewriting } from "./sync-rewrite";
import { DOC_KEY_OP, DocKeyError, currentDecl, docKeyOp, exactDecl, isDeclaration, type DocDeclarations, type DocKeyVerdict, type KeyDeclaration } from "./sync-dockeys";
import { REBUILD, passOf, passCursor, cleanStep, stage, stageEchoes, stageHeld, stageSkipped, logDone, readsLog, captureStep, done, viewStep, retireStep, acked as rebuiltAcked, announceInvalid, passSealedKey, logBroken, type Verified } from "./sync-rebuild";
import type { Outcome, SyncOp } from "./sync-reduce";
import { AWAY, queued, keepUrl, finalize, install, pauseKey, CANONICAL_LENGTH, type FetchItem, noteFetchFailed, makeRoom, NoRoom } from "./sync-fetch";
import { reserve } from "./reserve";
import { accountHash, Bucket, VERSION } from "../sync-protocol/protocol";
import type { DocSync } from "./doc-sync";

/** (syncReady) refresh tokens: at most this many waiting, and as many answered kept in the status; each a short
 * random word (the status message's bound, sync-owner STATUS_PUB, holds them) */
export const READY = { tokens: 8, form: /^[0-9a-z]{12}$/ };
/** (e2e PR 5d) the sweep of the adds due: at most every `everyMs` (plus up to `jitterMs`), that times up to
 * `maxBackoff` after each release race; tests lower them, and `hold` (tests only) holds a refusal's check and the sweep. */
export const SWEEP = { everyMs: 10 * 60_000, jitterMs: 60_000, maxBackoff: 32, hold: false };

export const CLIENT = {
  /** ops in one `ops` message (the server's opsPerMessage) */
  opsPerMessage: 500,
  /** requests unanswered on the socket (the server's inflight) */
  inflight: 8,
  /** ops a minute, resends included (under the server's 2,000) */
  opsPerMinute: 1500,
  /** the retry timers: from `min`, doubling to `max`, ±`jitter`; the connection's own backoff no longer than
   * `onlineMax` while the browser says it is online (it may be on a network that reaches nothing: no `online` event
   * comes then, so the wait is shorter; offline, the event ends it: P0 #3) */
  backoff: { min: 1000, max: 60_000, jitter: 0.2, onlineMax: 15_000 },
  /** hashes in one blobs/check */
  checkItems: 1000,
  /** uploads at once (a secondary cap: the reservation decides, L2) */
  uploadsAtOnce: 2,
  /** the largest single PUT the server takes (share/server.ts MAX_PUT) */
  maxPut: 95 * 2 ** 20,
  /** (#22928) texts a conflict had no name for that couldn't be made files yet: tried again after this long, then twice as
   * long each time */
  textsMs: 60_000,
  /** (#23025) downloads that wait for room in this browser: asked for again after this long, then twice as
   * long each time there is still none */
  roomMs: 60_000,
  /** refusals kept for the Sync panel */
  refusalsKept: REFUSALS_KEPT,
  /** index pages read at most in one slice of a connection (each at most 1,000 ops and 1 MiB: LIMIT-PR58-3);
   * then a rest of `replayRestMs`, and the next slice, until the target is reached */
  replayPages: 64,
  replayRestMs: 60_000,
  /** pulls: at most `pullBurst` at once, then `pullsPerSecond` */
  pullBurst: 4,
  pullsPerSecond: 2,
  /** with the confirmed index: one pull from the cursor while connected and idle, this often (D8b: a notice lost
   * on a socket that stays open is found within it) */
  idlePullMs: 5 * 60_000,
  /** the liveness check (an open socket that carries nothing any more, after a laptop's idle: no close ever comes):
   * a pull from the cursor, and anything heard on the socket within `liveMs` proves it; nothing heard, the socket is
   * replaced at once.  Asked when the page is shown, focused or back online, and every `liveEveryMs` while the page
   * is visible and the socket has been silent that long */
  liveMs: 3000,
  liveEveryMs: 30_000,
  /** downloads at once (a secondary cap: the reservation decides, L2) */
  downloadsAtOnce: 4,
  /** a signed URL is reused while at least this much of its life is left */
  urlMarginMs: 10_000,
  /** the queue's pause on the daily read budget when the server gives no retry_after (L1) */
  budgetPauseMs: 60 * 60_000,
  /** stopped ahead of the server: the account's state asked again this often (a new generation starts anew) */
  aheadMs: 5 * 60_000,
};

/** The clock the client's timers and pace use (a fake one in tests). */
export type Clock = { now(): number; after(ms: number, f: () => void): () => void; random(): number };
export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, f) => {
    const h = setTimeout(f, ms);
    return () => clearTimeout(h);
  },
  random: () => Math.random(),
};

/** The kinds of work with a retry timer each (L3). */
export type Work = "ops" | "index" | "check" | "upload" | "url" | "fetch" | "enable" | "connect" | "rebuilt" | "diverged";
/** A retry timer: when it ends, its step; `server` when the server set it (retry_after), which a network coming back
 * never cuts short. */
type Timer = { at: number; n: number; server?: true };
/** The network as the browser sees it (P0 #3): whether it says it is online, and `f` told when it comes back or the
 * page is shown again or focused (a laptop waking, a person coming back to the tab), returning how to stop; and
 * whether the page is visible (absent: taken as visible). */
export type NetWatch = { online(): boolean; onBack(f: () => void): () => void; visible?(): boolean };
/** The browser's: `online`, `visibilitychange` to visible, and the window's `focus`. */
export const browserNet: NetWatch = {
  online: () => globalThis.navigator?.onLine !== false,
  onBack(f) {
    const vis = () => { if (globalThis.document?.visibilityState === "visible") f(); };
    globalThis.addEventListener?.("online", f);
    globalThis.addEventListener?.("focus", f);
    globalThis.document?.addEventListener?.("visibilitychange", vis);
    return () => {
      globalThis.removeEventListener?.("online", f);
      globalThis.removeEventListener?.("focus", f);
      globalThis.document?.removeEventListener?.("visibilitychange", vis);
    };
  },
  visible: () => globalThis.document?.visibilityState !== "hidden",
};
type Paused = { why: "storage_full"; at: number; until?: number; generation: number; state: string };
/** What the foot shows (step 5). */
export type SyncStatus = {
  state: "off" | "waiting" | "connecting" | "syncing" | "synced" | "offline" | "paused";
  ns?: string;
  /** records waiting to go up */
  waiting?: number;
  /** why it is paused or offline, in the server's words where it gave them */
  reason?: string;
  /** (off) the server's own sentence for it, when it gave one (at most 200 characters) */
  message?: string;
  /** when a timer or pause ends */
  resumesAt?: number;
  lastSynced?: number;
  /** (synced) the files that aren't: their version stays here */
  stays?: Stays;
  /** (step 5) the outbox stopped at its bound: "too many changes waiting to sync" (C1) */
  full?: boolean;
  /** (syncReady) the refresh() tokens answered, newest last (at most READY.tokens): for each, a pull asked after it
   * read the server's log to its end and its pages are applied, so this device's index holds every op the log had
   * when the token was given */
  ready?: string[];
  /** the server's log can't be read here now (a large move's replay stopped, or a rebuild under way): no refresh ends */
  stuck?: boolean;
};
/** An op of the server's log, as an `index` message carries it. */
export type IndexOp = WireOp & { seq: number; device: string };
/** A page of the server's log: step 4's confirmed index takes it (C3); step 3 gives it to no one. */
/** A page of the server's log; `sealed` (e2e PR 5c): what pull had verified after each sealed op in it, by seq, which
 * whoever applies the page keeps with the cursor (sync-confirmed.ts applyConfirmed) */
/** A declare waiting (sync-dockeys.ts): its declaration, and its record's dseq once admitted. */
type DkWait = { k: string; ns: string; decl: KeyDeclaration; dseq?: number; p: Promise<KeyDeclaration>; ok: (d: KeyDeclaration) => void; no: (e: Error) => void };
/** (`docKeys`: each sealed declaration's verdict, as verifying its row found it (sync-dockeys.ts), never stored) */
/** (`after`: the place in the log this page goes on from) */
export type IndexPage = { ns: string; ops: IndexOp[]; after: number; more: boolean; sealed?: ReadonlyMap<number, unknown>; docKeys?: ReadonlyMap<number, DocKeyVerdict> };
export type { Refusal } from "./sync-outbox";

export type ClientOptions = {
  /** the site's origin (the page's) */
  origin?: string;
  /** this device's name, as the server lists it */
  name?: string;
  clock?: Clock;
  /** the periodic liveness check (CLIENT.liveEveryMs): on by default with the real clock only (it is about the
   * network's real time; a test's fake clock paces the server's side), so a test with a fake clock asks for it */
  live?: boolean;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
  /** each page of the server's log, in order (step 4) */
  onIndex?: (page: IndexPage) => Promise<void>;
  /** (step 5) the page's sync owner's lifecycle: the namespace and epoch it is eligible for.  With it, the client
   * runs only for that namespace, checks `fence()` before asking for the lock, once it holds it, after discovering
   * the namespace and before each connection, and renews its lease by compare-and-set (renewLease), never by
   * switchTo: an off, a sign-out or another namespace in any tab stops it */
  lifecycle?: { ns: string; epoch: number; fence: () => Promise<boolean> };
  /** (step 5) each lease this client's connection took: the holder's token */
  onLease?: (lease: Lease) => void;
  /** (step 5) the sender lock let go (the connection ended; the client may ask for it again): no longer the holder */
  onRelease?: () => void;
  /** (2c-3, DEV's docsync) notebooks' contents on this connection: doc-sync.ts */
  docs?: DocSync;
  /** (P0 #3) the network's state and its return: the browser's unless given (tests) */
  net?: NetWatch;
  /** (e2e PR 5c) index ops sealed and signed at send time, sent as `sops`: given only with a key provider, which no
   * page gives yet, and the sealing module itself (sync-seal.ts, the `kit`), passed in rather than imported, so a page
   * without end-to-end encryption carries none of its code. Another device's sealed ops halt the pull until they can
   * be verified (5c-2) */
  e2e?: { keys: SealMod.OpKeys; kit: Pick<typeof SealMod, "sealOps" | "sopsItem" | "envHashOf" | "verifyRow" | "PULL_START" | "SealedHalt" | "sealFile" | "openFile" | "sealedSize">; docCek?: import("./doc-keys").DocCek };
};

const key = (ns: string, what: string) => `sync:${ns}:${what}`;
/**
 * (M2b) The index halts under which notebooks' sync goes on, on the same connection. A sealed op that doesn't verify
 * (sealed-halt), or the sealed log full (sealed-log-full), stops the index, but the documents' keys this device holds
 * are the ledger's, which only verified pages ever wrote and the halt freezes: a declaration newer than the halt is
 * never read (an exact lookup's catch-up and a declare both reject "halted"), so every patch is sealed and opened
 * only under keys verified before the halt. Every other halt (not a current device, an account sealed against a
 * plaintext client, a rebuild, a conflict) stops notebooks too.
 */
const DOCS_UNDER_HALT: ReadonlySet<string> = new Set(["sealed-halt", "sealed-log-full"]);
/** The server's answers for another op than the one sent: how many in a row until it is asked only once a day (tests set it). */
export const OTHER_OP = { most: 8, restMs: 24 * 3_600_000 };
/** How often in a row a blob's PUT is answered 400 until its file is said not to have been sent. */
const REFUSED_PUTS = 3;
/** The halts at an op of the log this device can't accept: no page is read under them, a rebuild's neither. */
const LOG_HALTS: ReadonlySet<string> = new Set(["sealed-halt", "sealed-unverified"]);
const mismatchKey = (ns: string, dseq: number) => key(ns, "mismatch:" + String(dseq).padStart(16, "0"));
/** (e2e PR 3b-2) the copies a sealed upload or download holds at once, by its size: the bytes, the sealing's or the
 * opening's own buffers, and the frame */
const SEALED_COPIES = COPIES + 4;
const A1 = /^a1:[0-9a-f]{64}$/;
/** Whether a row of the log is a sealed op. */
const sealedRow = (o: IndexOp) => typeof (o as unknown as { env?: unknown }).env === "string";
/** (e2e PR 3b-2) Each file op's blob address under its epoch, by the file's SHA-256, as it was derived here. */
function addressesOf(ops: readonly unknown[]): [string, { address: string; epoch: number }][] {
  const found: [string, { address: string; epoch: number }][] = [];
  for (const op of ops) {
    const a = op as { kind?: string; sha256?: string; address?: string; addressEpoch?: number };
    if (a.kind === "file" && typeof a.sha256 === "string" && typeof a.address === "string" && A1.test(a.address) && Number.isSafeInteger(a.addressEpoch)) found.push([a.sha256, { address: a.address, epoch: a.addressEpoch! }]);
  }
  return found;
}
const shaBytes = (h: string) => Uint8Array.from({ length: 32 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));
/** this workspace's stored bytes were once found longer or shorter than their metadata (LIMIT-PR58-2) */
const UNTRUSTED = "sync:bytes-untrusted";
/** a narrow upload read in progress (cleared in the transaction that reads; left by a page killed in it) */
const READING = "sync:bytes-reading";
const META = "meta";
/** why sync is off when another page's upgrade closed the workspace here (Workspace.closed) */
const CLOSED_ELSEWHERE = "your files were upgraded by a newer Sagebrush page: reload this page to sync";
const isNat = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
/** The largest sealed envelope's base64 (the server's LIMITS.sealedOpBytes, 64 KiB, as base64): a longer one is no
 * envelope of this device's, and isn't hashed. */
const SEALED_ENV_B64_MAX = Math.ceil((64 << 10) / 3) * 4;
// (the fields of an op that make it this op: what an echo must repeat of its record)
const SAME = ["dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent"] as const;
const sameOp = (a: WireOp, b: Record<string, unknown>) => SAME.every((k) => (a as Record<string, unknown>)[k] === b[k]);

type Pending = { kind: "ops"; recs: OutboxRecord[] } | { kind: "index"; n: number; after: number } | { kind: "rebuilt"; gen: number } | { kind: "doc"; answer: (m: Record<string, unknown>) => void };
type Conn = {
  ns: string;
  /** when anything was last heard on the socket (the liveness check's proof), and whether a check is waiting */
  heard: number;
  probing?: boolean;
  /** the account's hash and the generation this connection is bound to: sent in hello and on every blob request,
   * and checked by the server against the socket's and the request's own session (CORR-PR58-1) */
  account: string;
  generation: number;
  ob: Outbox;
  ws: WebSocket;
  /** (task #14) the lifecycle epoch and the lease generation this connection's in-memory events carry */
  epoch: number;
  welcomed: boolean;
  /** writes allowed: the account is active and nothing paused them */
  writable: boolean;
  /** sending stopped until the rebuild (step 4): the server's `invalid` "rebuild", or this device's log diverged */
  halted?: string;
  /** (step 5) the outbox stopped at its bound when last looked at */
  full?: boolean;
  /** the files whose version stays here, when last looked at */
  stays?: Stays;
  /** a first sync's or a rebuild's journal still has something to send, when last looked at */
  draining?: boolean;
  /** what the view couldn't put at its place yet, as of the last pull's end (sync-view.ts `unplaced`; at 1, never "synced") */
  unplaced?: number;
  /** a page of the log is being applied, or its end hasn't come yet */
  reading?: boolean;
  /** the next dseq to send; undefined: from the lowest record not accepted */
  next?: number;
  /** send again from the lowest, once nothing is in flight */
  resync: boolean;
  req: number;
  pending: Map<number, Pending>;
  pulling: boolean;
  /** the seq the log is read up to on this connection: the newest accepted record awaiting its echo, and (with
   * onIndex) welcome's index_head; only ever raised, by those and by acks' accepted seqs */
  target: number;
  /** the newest seq this device had read, or had accepted, before this connection's hello: the server's log reached it */
  read: number;
  /** index pages read in this slice of the connection (hello's and pulls'), at most CLIENT.replayPages */
  pages: number;
  /** an idle pull's discovery (D8b r2): pulls may go past the target, each page raising it, until one ends the log */
  discover?: boolean;
  /** the server's newest seq, as its welcome had it, until the log is read to its end on this connection: short of it,
   * never "synced", and a journal with something in Trash waits */
  unread?: number;
  /** (sealed) the same, kept: a log read back by a rebuild reaches it */
  head?: number;
  /** welcome's next_dseq: the server's decided prefix (D6's server_next) */
  serverNext?: number;
  /** nothing is sent until the log, asked for after this many pulls, is read to its end: this device's newest op there is
   * the one to go on from (unplaced) */
  follow?: number;
  /** halted (sealed-halt) for the server's log isn't the one read before, not for an op of it: it may only have answered wrong */
  less?: boolean;
  /** a rebuild is under way (D6): sending halted, pages read only for it */
  rebuilding?: boolean;
  /** the rebuild's `log` phase, by its pass's generation: pages go to its staging index, from its own cursor */
  logMode?: number;
  /** the rebuild's driver is running */
  rebuildRunning?: boolean;
  /** (D11) a large move's view stopped, stable (failed, or late before its plan's publication): pages held, why said */
  largeHalt?: string;
  /** (e2e PR 5d) when the next sweep may run, and its backoff after release races */
  sweepAt?: number;
  sweepBackoff?: number;
  /** (r5, CORR-D11-R4-1) a pull or an ops run asked for while the announce was pending: run once it is settled */
  deferPull?: boolean;
  /** a pull, or a send run, that found CLIENT.inflight requests out: gone on with once an answer makes room (room) */
  fullPull?: boolean;
  fullOps?: boolean;
  deferOps?: boolean;
  /** what the server holds, what it doesn't, and what can't go up, by hash (this connection's) */
  have: Set<string>;
  missing: Set<string>;
  final: Set<string>;
  /** a download whose address isn't here yet: the queue is run again once the log is read to its end */
  fetchAtEnd?: true;
  gone: Set<string>;
  /** the messages handled one at a time, in order */
  chain: Promise<void>;
  end: (why: End) => void;
};
// ("stale": the liveness check heard nothing on a socket that looked open: replaced at once, no backoff step)
type End = "closed" | "generation" | "revoked" | "fenced" | "stopped" | "deleting" | "stale" | "ahead" | "outdated";

/** The sync client for workspace `w`: start() runs it until stop(). */
export class SyncClient {
  readonly clock: Clock;
  private origin: string;
  private fetch: typeof fetch;
  private WS: typeof WebSocket;
  private stopped = false;
  /** the workspace's database was closed here by another page's upgrade: stopped for good, and said (start()) */
  private closedHere = false;
  private abort = new AbortController();
  private cancels = new Set<() => void>();
  /** (P0 #3) the waits for the connection's timer: ended early when the network comes back (netBack) */
  private netWaits = new Set<() => void>();
  /** the wake-ups scheduled, at most one per kind (the hardening review's LIMIT-PR58-1) */
  private wakes = new Map<string, { at: number; cancel: () => void }>();
  private pullBucket: Bucket;
  private conn: Conn | null = null;
  private running = false;
  private fetching = false;
  /** A start asked for while the queue ran (fetchKick). */
  private fetchAgain = false;
  private again = false;
  private bucket: Bucket;
  /** the retry timers of `timerNs` ("-": before a namespace is known, in memory only) */
  private timers = new Map<string, Timer>();
  private timerNs = "-";
  private paused: Paused | null = null;
  /** the server's log as far as this page has read it: in memory only (step 3, D2) */
  private cursor = 0;
  private cursorNs = "";
  /** (e2e PR 5c) what pull has verified (sync-seal.ts PullState): kept with the cursor when pages are applied
   * (applyConfirmed), read back at each connection; in memory only without onIndex, as the cursor is */
  private pullState: unknown = undefined;
  private subs = new Set<(s: SyncStatus) => void>();
  private unwatch: (() => void) | null = null;
  status: SyncStatus = { state: "off" };
  /** (syncReady) the index pulls asked so far (each numbered), the tokens waiting (each with the count when it was
   * given: a pull numbered above it answers it), and those answered */
  private pullsAsked = 0;
  private barriers = new Map<string, number>();
  /** (e2e: the index's key declarations, sync-dockeys.ts) the declares waiting, one per (document, keyEpoch), each with
   * its record's dseq once admitted; and the one catch-up a missed exact lookup waits for */
  private dk = new Map<string, DkWait>();
  private dkCatch: { ns: string; token: string; p: Promise<void>; ok: () => void; no: (e: Error) => void } | null = null;
  private dkAdmitting = false;
  private answered: string[] = [];
  /** (tests: what the client did) */
  readonly stats = { connects: 0, noRoom: 0, opsMessages: 0, opsSent: 0, checks: 0, puts: 0, putsAtOnce: 0, maxPutsAtOnce: 0, pulls: 0, maxInflight: 0, maxOps: 0, wakesFired: 0, maxWakes: 0, mismatches: 0, blobConflicts: 0, sealedHalt: "" as string, releasesDropped: 0, releaseChecks: 0, releaseCheckFailures: 0, dkCatchUps: 0, docsRefused: 0, pages: 0, readsAtOnce: 0, maxReadsAtOnce: 0, wideReads: 0, rebuildPasses: 0, rebuildPhase: "" as string, rebuildDoneAt: 0, rebuildResumedAt: 0, rebuildError: "" as string, resetUnsupported: 0, deferred: 0, resumed: 0, urls: 0, fetches: 0, fetchesAtOnce: 0, maxFetchesAtOnce: 0, installed: 0, stale: 0, fetchFailed: 0, liveChecks: 0, liveFails: 0, ends: {} as Record<string, number> };

  constructor(readonly w: Workspace, private opts: ClientOptions = {}) {
    this.clock = opts.clock ?? realClock;
    this.origin = opts.origin ?? globalThis.location?.origin ?? "";
    this.fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.WS = opts.WebSocket ?? globalThis.WebSocket;
    this.bucket = new Bucket(CLIENT.opsPerMessage, CLIENT.opsPerMinute / 60, this.clock.now());
    this.pullBucket = new Bucket(CLIENT.pullBurst, CLIENT.pullsPerSecond, this.clock.now());
  }

  /** (syncReady) Reads the server's log to its end for `token`: the first pull asked after this call whose page says
   * there is no more, once applied, answers it (`status.ready`).  Not connected: done on the next connection.  At
   * most READY.tokens wait; a token not of READY.form is ignored. */
  refresh(token: string): void {
    if (typeof token !== "string" || !READY.form.test(token)) return;
    if (!this.barriers.has(token)) {
      // (a token given again after its answer: a new barrier, its old answer taken back, never an answer at once)
      const was = this.answered.indexOf(token);
      this.barriers.set(token, this.pullsAsked);
      if (was >= 0) {
        this.answered.splice(was, 1);
        this.say({ ...this.status });
      }
      while (this.barriers.size > READY.tokens) this.barriers.delete(this.barriers.keys().next().value!);
    }
    const c = this.conn;
    if (c?.welcomed) {
      c.discover = true;
      this.pull(c);
    }
  }

  /** `f(status)` on each change; returns how to stop. */
  onStatus(f: (s: SyncStatus) => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
  private say(s: SyncStatus) {
    // (closed by another page's upgrade: that status is the last; work still in flight then (a retry's write, a
    // namespace request) ends without saying anything over it)
    if (this.closedHere) return;
    // (stopped for good: what was still under way says nothing over "off")
    if (this.stopped && s.state !== "off") return;
    // (the answers always this client's own, never a `ready` carried in from an earlier status)
    const { ready: _was, ...base } = s;
    this.status = this.answered.length ? { ...base, ready: this.answered.slice() } : base;
    for (const f of this.subs) try { f(this.status); } catch (e) { console.warn("sync status:", e); }
    // (the key declarations' waits: a catch-up's token answered; sync off, or another namespace, ends the rest)
    if (this.dkCatch && this.answered.includes(this.dkCatch.token)) this.dkCatch.ok();
    if (s.state === "off") this.dkFail(() => true, "ended", "sync is off");
    else if (s.ns) this.dkFail((ns) => ns !== s.ns, "ended", "sync moved to another namespace");
  }

  /** Runs until stop(), or until the server says sync is off for this account, or the session ends. */
  async start(): Promise<void> {
    // (the workspace's database closed here by a newer page's upgrade (another tab): nothing more can be read or
    // written from this page, so the client stops, said, instead of failing on the closed database)
    const closed = () => {
      if (this.closedHere) return;
      this.say({ state: "off", reason: CLOSED_ELSEWHERE });
      this.closedHere = true;
      void this.stop();
    };
    if (this.w.closed) return void closed();
    const unclosed = this.w.onClosed(closed);
    // (the network back, or the page shown again: a connection waiting out its own backoff goes at once, P0 #3)
    // (and a socket that looks open checked at once: it may have gone dead meanwhile, with no close)
    const unnet = (this.opts.net ?? browserNet).onBack(() => {
      void this.netBack();
      if (this.conn) this.live(this.conn);
    });
    this.unwatch = this.w.watch(() => this.kick());
    // (other namespaces' ledgers, queued for deletion, deleted a page at a time while this client runs: task #14)
    void driveObsolete(this.w, (ms) => new Promise<void>((ok) => {
      const cancel = this.clock.after(ms, () => { this.cancels.delete(cancel); ok(); });
      this.cancels.add(cancel);
    }), () => this.stopped).catch((e) => console.warn("sync: ledger cleanup", e));
    try {
      while (!this.stopped) {
        const ns = await this.namespace();
        if (!ns) return;
        // (an owner's lifecycle: only its namespace, and only while it still holds (before the lock is asked for))
        const lc = this.opts.lifecycle;
        if (lc && (ns !== lc.ns || !(await lc.fence()))) {
          this.offWith(ns !== lc.ns ? "sync was turned on again elsewhere: turn it on here to follow" : "sync is off here");
          return;
        }
        const end = await this.locked(ns);
        if (end === "revoked" || end === "fenced" || end === "stopped" || end === "outdated") return;
      }
    } finally {
      unclosed();
      unnet();
      this.unwatch?.();
      this.unwatch = null;
    }
  }

  /** Stops: the socket closed, every timer cancelled, the lock let go.  The durable state stays. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.abort.abort();
    for (const c of this.cancels) c();
    this.cancels.clear();
    this.unwake();
    const c = this.conn;
    if (c) {
      c.end("stopped");
      try { c.ws.close(1000, "stopped"); } catch {}
    }
    if (this.status.state !== "off") this.say({ ...this.status, state: "off" });
    this.dkFail(() => true, "ended", "sync stopped");
  }

  /** The person's action: a storage_full pause lifted, and every timer of this namespace ended. */
  async resume(): Promise<void> {
    const c = this.conn;
    if (!c) return;
    this.paused = null;
    await this.metaPut(key(c.ns, "paused"), undefined);
    for (const k of [...this.timers.keys()]) await this.timerOk(c.ns, k as Work);
    this.roomSince = this.clock.now();
    // (what waits for room is due, but still known to wait: the room is looked at before anything is downloaded)
    for (const x of this.w.noRooms.values()) x.next = 0;
    this.fetchKick(c);
    this.kick();
  }

  /** (tests) the in-memory cursor, and what is in flight */
  /**
   * The sealed index's document key declarations (sync-dockeys.ts), keyed by DocSync's document id: what a page's
   * document keys read and declare. Only with the sealing module. `current` and `exact` read the confirmed ledger;
   * `exact` on a miss waits for one catch-up (the log read to the end the server had when it was asked) and answers
   * null only after it. `declare` waits, offline too, until its record is confirmed, and answers the generation then
   * current for its document in its epoch (another device's, if it came first); a declare for a (document, keyEpoch)
   * already waiting joins it. Each rejects (DocKeyError) only on a definite outcome: "stale", "refused", "ended",
   * "halted".
   */
  docDeclarations(): DocDeclarations {
    if (!this.opts.e2e) throw new DocKeyError("invalid", "key declarations need the sealing module");
    const keys = this.opts.e2e.keys;
    return {
      current: async (doc, head) => {
        const ns = this.dkNs();
        let chain = await keys.chain(), e = chain.epochAt(head);
        if (e === null) {
          chain = await keys.chain(true);
          e = chain.epochAt(head);
        }
        if (e === null) throw new DocKeyError("unknown_head", "a head this device's verified chain doesn't hold");
        const epoch = e;
        return this.dkRead(ns, (meta, gen) => currentDecl(meta, gen, doc, epoch));
      },
      exact: async (doc, cekId, keyEpoch) => {
        const ns = this.dkNs();
        const hit = await this.dkRead(ns, (meta, gen) => exactDecl(meta, gen, doc, cekId, keyEpoch));
        if (hit) return hit;
        await this.dkCatchUp(ns);
        return this.dkRead(ns, (meta, gen) => exactDecl(meta, gen, doc, cekId, keyEpoch));
      },
      declare: (d) => {
        if (!isDeclaration(d)) return Promise.reject(new DocKeyError("invalid", "not a declaration this device can make"));
        let ns: string;
        try {
          ns = this.dkNs();
        } catch (e) {
          return Promise.reject(e);
        }
        const k = d.document + "\u0000" + d.keyEpoch;
        const had = this.dk.get(k);
        if (had && had.ns === ns) return had.p;
        if (this.haltIn(ns)) return Promise.reject(new DocKeyError("halted", `sync stopped here (${this.haltIn(ns)})`));
        let ok!: (x: KeyDeclaration) => void, no!: (e: Error) => void;
        const p = new Promise<KeyDeclaration>((a, b) => { ok = a; no = b; });
        // (no unhandled rejection when nobody awaits it any more)
        p.catch(() => {});
        const decl: KeyDeclaration = { document: d.document, cekId: d.cekId, keyEpoch: d.keyEpoch, wrappedCek: d.wrappedCek.slice(), head: d.head };
        this.dk.set(k, { k, ns, decl, p, ok, no });
        void this.dkAdmit();
        return p;
      },
    };
  }
  /** Why nothing goes on in `ns` here, if it is halted. */
  private haltIn(ns: string | undefined): string | undefined {
    return ns !== undefined && ns === this.aheadNs ? "ahead" : this.conn?.ns === ns ? this.conn?.halted : undefined;
  }
  /** (key declarations) the namespace sync runs in now, or "ended" */
  private dkNs(): string {
    const ns = this.conn?.ns ?? this.status.ns;
    if (this.stopped || !ns || this.status.state === "off") throw new DocKeyError("ended", "sync is off");
    return ns;
  }
  private async dkRead<T>(ns: string, f: (meta: IDBObjectStore, gen: string) => Promise<T>): Promise<T> {
    const gen = genPrefix(ns, (await this.metaGet<number>(genKey(ns))) ?? 0);
    return inTx(this.w.ws, META, "readonly", (tx) => f(tx.objectStore(META), gen));
  }
  /** One catch-up for every missed exact lookup that waits on it: the log read to its end (refresh), its pages applied.
   * Waits while there is no connection; rejected on a halt or when sync ends. */
  private dkCatchUp(ns: string): Promise<void> {
    if (this.haltIn(ns)) return Promise.reject(new DocKeyError("halted", `sync stopped here (${this.haltIn(ns)})`));
    if (this.dkCatch?.ns === ns) return this.dkCatch.p;
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const token = Array.from(bytes, (b) => "0123456789abcdefghijklmnopqrstuvwxyz"[b % 36]).join("");
    let ok!: () => void, no!: (e: Error) => void;
    const p = new Promise<void>((a, b) => { ok = a; no = b; });
    p.catch(() => {});
    const entry = { ns, token, p, ok: () => { if (this.dkCatch === entry) this.dkCatch = null; ok(); }, no: (e: Error) => { if (this.dkCatch === entry) this.dkCatch = null; no(e); } };
    this.dkCatch = entry;
    this.stats.dkCatchUps++;
    this.refresh(token);
    return p;
  }
  /** Each declare without a record yet given one, while there is a connection and the outbox has room. */
  private async dkAdmit() {
    const c = this.conn;
    if (this.dkAdmitting || !c?.welcomed || c.halted) return;
    this.dkAdmitting = true;
    try {
      let made = false;
      for (const w of [...this.dk.values()]) {
        if (w.dseq !== undefined || w.ns !== c.ns) continue;
        const dseq = await c.ob.addDocKey((n) => docKeyOp(n, Date.now(), "person", w.decl) as unknown as WireOp);
        if (dseq === null) break;
        w.dseq = dseq;
        made = true;
      }
      if (made) this.kick();
    } finally {
      this.dkAdmitting = false;
    }
  }
  /** Declares whose records are gone from the outbox after a page applied (confirmed: a refusal was told when it came):
   * each answered with its document's current generation in its epoch, from the ledger now. */
  private async dkSettle(c: Conn) {
    for (const w of [...this.dk.values()]) {
      if (w.dseq === undefined || w.ns !== c.ns) continue;
      if ((await c.ob.records(w.dseq, 1)).some((r) => r.dseq === w.dseq)) continue;
      const now = await this.dkRead(c.ns, (meta, gen) => currentDecl(meta, gen, w.decl.document, w.decl.keyEpoch));
      if (this.dk.get(w.k) !== w) continue;
      this.dk.delete(w.k);
      if (now) w.ok(now);
      else w.no(new DocKeyError("refused", "the declaration was confirmed but declares nothing"));
    }
    if (this.dk.size) void this.dkAdmit();
  }
  /** The waits `which` picks rejected with `code` (and the catch-up, unless it is a single declare's refusal). */
  private dkFail(which: (ns: string, w: DkWait | null) => boolean, code: "stale" | "refused" | "ended" | "halted", why: string) {
    for (const w of [...this.dk.values()]) {
      if (!which(w.ns, w)) continue;
      this.dk.delete(w.k);
      w.no(new DocKeyError(code, why));
    }
    if ((code === "ended" || code === "halted") && this.dkCatch && which(this.dkCatch.ns, null)) this.dkCatch.no(new DocKeyError(code, why));
  }

  /** Tests only (e2e PR 5d): release records for exactly `pairs`, as a current device that doesn't check them would
   * make them: what every other device's check of a release op is for. Their last dseq, or null. */
  async testRelease(pairs: RefPair[]): Promise<number | null> {
    for (let i = 0; i < 100 && !this.conn; i++) {
      this.kick();
      await new Promise((ok) => setTimeout(ok, 50));
    }
    const c = this.conn;
    if (!c) return null;
    const d = await c.ob.addReleases(pairs);
    this.kick();
    return d;
  }

  debug() {
    const c = this.conn;
    return { cursor: this.cursor, wakes: this.wakes.size, target: c?.target, pages: c?.pages, ns: c?.ns, inflight: c?.pending.size ?? 0, next: c?.next, writable: c?.writable, halted: this.haltIn(c?.ns ?? this.status.ns), paused: this.paused };
  }

  // ---- the namespace: the account and its generation (D1)

  private hashOf: { account: string; hash: string } | null = null;
  /** The namespace now, or null when sync is off or unavailable for this account (said in the status). */
  private async namespace(): Promise<string | null> {
    for (;;) {
      if (this.stopped) return null;
      await this.waitTimer(this.timerNs, "connect");
      if (this.stopped) return null;
      // (stopped ahead of the server: asked again under that status, which stays until the answer changes it)
      if (!(this.aheadNs && this.status.state === "paused" && this.status.ns === this.aheadNs)) this.say({ state: "connecting" });
      try {
        // (asked every time: the page's session may be another account's since the last connection, CORR-PR58-1;
        // and the socket and blob requests then carry the account and generation, which the server checks)
        {
          const me = await this.http("GET", "/api/share/me");
          if (me.status === 401) return this.offWith("sign in first");
          if (!me.ok) throw new Retry(me.retryAfter);
          const account = (me.body as { account_id?: unknown }).account_id;
          if (typeof account !== "string" || !account) throw new Retry();
          this.hashOf = { account, hash: await accountHash(account) };
        }
        const st = await this.http("GET", "/api/sync/v1/status");
        if (st.status === 401) return this.offWith("sign in first");
        if (!st.ok) throw new Retry(st.retryAfter);
        const b = st.body as { available?: boolean; reason?: string; message?: unknown; state?: string; generation?: number; retry_after?: number };
        if (!b.available) {
          if (b.reason === "plan_unavailable" || b.reason === "cocalc_unreachable") throw new Retry(isNat(b.retry_after) ? b.retry_after : undefined);
          return this.offWith(b.reason ?? "unavailable", typeof b.message === "string" ? b.message : undefined);
        }
        if (b.state === "off" || !isNat(b.generation) || b.generation < 1) return this.offWith("sync is off for this account");
        // (registering, deleting: not yet, or not now; asked again on the timer)
        if (b.state === "registering" || b.state === "deleting") {
          this.say({ state: "paused", reason: b.state });
          throw new Retry();
        }
        return `${this.hashOf.hash}:${b.generation}:${this.w.device}`;
      } catch (e) {
        if (this.stopped) return null;
        const ra = e instanceof Retry ? e.retryAfter : undefined;
        const at = await this.timerFail(this.timerNs, "connect", ra);
        if (this.status.state !== "paused") this.say({ state: "offline", reason: "can't reach the server", resumesAt: at });
      }
    }
  }
  private offWith(reason: string, message?: string): null {
    this.say({ state: "off", reason, ...(message ? { message: message.slice(0, 200) } : {}) });
    return null;
  }

  // ---- the lock, and connections under it

  private async locked(ns: string): Promise<End> {
    if (this.cursorNs !== ns) {
      // (another namespace: its own log, read from its start)
      this.cursor = 0;
      this.pullState = undefined;
      this.cursorNs = ns;
      this.paused = null;
    }
    if (this.aheadNs !== ns || this.status.state !== "paused") this.say({ state: "waiting", ns });
    try {
      return await sender(ns, async () => {
        try {
          // (holding the lock now: still eligible?)
          if (this.opts.lifecycle && !(await this.opts.lifecycle.fence())) return "fenced";
          await this.loadDurable(ns);
          // (one connection at a time; after one ends, the namespace is asked again, unless it ended for good)
          return await this.connection(ns);
        } finally {
          // (the lock goes with this callback's return: this page holds it no more, whatever comes next)
          this.opts.onRelease?.();
        }
      }, { signal: this.abort.signal });
    } catch (e) {
      if (this.stopped) return "stopped";
      throw e;
    }
  }

  /** messages in a row, in this namespace, whose first change the server didn't decide, with no refusal before it: what it
   * was sealed after isn't this device's newest op in the server's log.  At the second sync stops, until a reload */
  private unplaced: { ns: string; n: number } | null = null;
  /** how often in a row a blob's PUT was answered 400, by its path */
  private badPuts = new Map<string, number>();
  /** The namespace this device was found ahead of the server in (kept in `sync:<ns>:ahead`), and why its waits end. */
  private aheadNs: string | null = null;
  /** Ahead of the server (the server went back to older data, as after a restore from a backup): said, and no connection
   * made, so nothing is sent, read, rebuilt or downloaded in this namespace again.  Returns after CLIENT.aheadMs, for the
   * account's state to be asked again: a new generation is another namespace, which starts anew. */
  private async aheadStop(ns: string, ob: Outbox): Promise<End> {
    this.aheadNs = ns;
    this.dkFail((n) => n === ns, "halted", "sync stopped here (ahead)");
    this.say({ state: "paused", ns, waiting: (await ob.status()).count, reason: "the server has older data than this device, as after a restore from a backup. Download what you changed since then, then use Delete my synced data to start again" });
    await this.sleep(CLIENT.aheadMs);
    return this.stopped ? "stopped" : "ahead";
  }

  private async connection(ns: string): Promise<End> {
    await this.waitTimer(ns, "connect");
    if (this.stopped) return "stopped";
    let lease;
    try {
      // (with an owner: a renewal by compare-and-set, which an off or another epoch refuses; without one (tests, step 3
      // and 4's direct use): the lease taken as before)
      const lc = this.opts.lifecycle;
      if (lc && !(await lc.fence())) return "fenced";
      lease = lc ? await renewLease(this.w, ns, lc.epoch) : await switchTo(this.w, ns);
    } catch (e) {
      if (e instanceof Fenced) return "fenced";
      throw e;
    }
    this.opts.onLease?.(lease);
    const ob = new Outbox(this.w, lease);
    ob.sealing = !!this.opts.e2e;
    // (a sealed file goes in one PUT, its frame a little larger than the file: never in pieces (plan rule 7))
    // (said as the largest file that fits, not the largest PUT)
    if (this.opts.e2e) ob.over = (n) => {
      const size = this.opts.e2e!.kit.sealedSize;
      if (size(n) <= CLIENT.maxPut) return undefined;
      let fits = 0;
      for (let step = 2 ** 40; step >= 1; step /= 2) if (size(fits + step) <= CLIENT.maxPut) fits += step;
      return fits;
    };
    ob.behind = () => { const c = this.conn; return !!c && (!!c.reading || this.cursor < c.target); };
    if (this.aheadNs === ns || (await this.metaGet(key(ns, "ahead"))) !== undefined) return this.aheadStop(ns, ob);
    // (with the confirmed index: the first sync's adoption captured (the tree as of W1) before the socket opens (C3);
    // without it (step 3): the scan starts at the latest op)
    if (this.opts.onIndex) {
      try { await captureAdoption(this.w, ns, lease.gen); } catch (e) {
        if (e instanceof Fenced) return "fenced";
        throw e;
      }
      // (a first visit's notebook it left out: every tab's owner watches it from now on)
      tellKept(this.w);
    } else if ((await ob.status()).scanned === undefined) await ob.begin(await this.w.lastSeq());
    // (task #14: the namespace's ledger seeded once, after the adoption (its boundary then W1) and before anything
    // is scanned or sent; then this holder announced, with the ledger's revision, before any scan or ack of its own)
    await seedLedger(this.w, ns, (o, dseq) => wireOf(o, dseq));
    const epoch = (await this.metaGet<number>("sync:epoch")) ?? 0;
    // (it answers waits' hellos from now on, even before it sends: a wait on an unknown generation is confirmed by
    // that answer alone, CORR-PR128-6-R5)
    hubOf(this.w.ws).holding(ns, epoch, lease.gen);
    hubOf(this.w.ws).post({ t: "holder", ns, epoch, gen: lease.gen, rev: (await this.metaGet<number>(ledgerKeys(ns).rev)) ?? 0 });
    // (where the log is read from, and to: the records accepted and awaiting their echo, LIMIT-PR58-3)
    const awaiting = await this.awaitingEcho(ob);
    // (with the confirmed index (D5): `request_after` from its durable cursor `apply_after`, lowered to just before
    // the oldest record awaiting its echo; ops at or below apply_after only match echoes, never reduced again)
    // (without it (step 3): from just before the oldest awaiting its echo, else this run's cursor, as before)
    const place = this.opts.onIndex ? await cursorOf(this.w, ns) : this.cursor;
    const start = this.opts.onIndex
      ? Math.min(awaiting ? awaiting.lo - 1 : Infinity, place)
      : awaiting ? awaiting.lo - 1 : this.cursor;
    // (how far this device has read, an unfinished rebuild's own reading included: it is this namespace's place once done)
    const read = Math.max(place, awaiting?.hi ?? 0, this.opts.onIndex ? await passCursor(this.w, ns) : 0);
    // (what pull had verified, as of the durable cursor: read with it, never defaulted below it)
    if (this.opts.onIndex && this.opts.e2e) this.pullState = await this.metaGet(sealedPullKey(ns));
    // (stopped while this connection was being prepared: no socket is opened)
    if (this.stopped) return "stopped";
    const url = this.origin.replace(/^http/, "ws") + "/api/sync/v1/account";
    this.stats.connects++;
    const ws = new this.WS(url);
    return new Promise<End>((done) => {
      let ended = false;
      const c: Conn = {
        ns, heard: this.clock.now(), account: ns.split(":")[0], generation: Number(ns.split(":")[1]), ob, ws, epoch, welcomed: false, writable: false, resync: false, req: 0, pending: new Map(), pulling: false, target: awaiting?.hi ?? 0, read, pages: 0,
        have: new Set(), missing: new Set(), final: new Set(), gone: new Set(), chain: Promise.resolve(),
        end: (why) => {
          if (ended) return;
          ended = true;
          this.stats.ends[why] = (this.stats.ends[why] ?? 0) + 1;
          if (this.conn === c) this.conn = null;
          this.unwake();
          // (2c-3: document requests still waiting answered as a dropped connection: transient, sent again later)
          for (const [, p] of c.pending) if (p.kind === "doc") p.answer({ t: "error", code: "busy", detail: { message: "the connection ended" } });
          this.opts.docs?.disconnected();
          // (what was in flight on it is local again (task #14))
          hubOf(this.w.ws).reset(c.ns, c.epoch, c.ob.lease.gen);
          try { ws.close(1000, why); } catch {}
          void (async () => {
            // (the connection's end is always reported, even when its timer can't be kept (the database failing or
            // closing): an end never said would leave the loop waiting on this connection for good)
            try {
              if (why === "closed" && !this.stopped) {
                const at = await this.timerFail(ns, "connect");
                this.say({ state: "offline", ns, reason: "disconnected", resumesAt: at, waiting: this.status.waiting });
              }
            } catch (e) {
              console.warn("sync: the connection's end:", e);
            } finally {
              done(why);
            }
          })();
        },
      };
      this.conn = c;
      this.cursor = start;
      ws.onopen = () => {
        this.send(c, { t: "hello", v: VERSION, device: this.w.device, name: (this.opts.name ?? "browser").slice(0, 100), index_after: start, account: c.account, generation: c.generation });
      };
      ws.onmessage = (ev) => {
        c.heard = this.clock.now();
        c.chain = c.chain.then(async () => { await this.message(c, ev.data); this.room(c); }).catch(async (e) => {
          if (e instanceof Fenced) return c.end("fenced");
          if (this.conn !== c) return; // (it ended already: nothing of it reaches the connection after it)
          // (the key chain read again has something this version doesn't know: connecting again would end the same way.
          // The client ends, rather than halt: the lock is let go, so an updated tab of this browser can sync)
          if ((e as { code?: unknown })?.code === "unsupported_op") {
            const n = await c.ob.status().catch(() => null);
            if (this.conn !== c) return;
            this.dkFail((ns) => ns === c.ns, "ended", "this version can't read the account's key chain");
            this.say({ state: "paused", ns: c.ns, waiting: n?.count ?? this.status.waiting, reason: "this page can't read your account's encryption keys: reload the page, or update Sagebrush" });
            return c.end("outdated");
          }
          console.warn("sync:", e);
          c.end("closed");
        });
      };
      ws.onclose = (ev) => {
        // (4401: the session ended; 4410: the account's synced data is being deleted)
        c.chain = c.chain.then(() => c.end(ev.code === 4401 ? "revoked" : ev.code === 4410 ? "deleting" : "closed"));
      };
      ws.onerror = () => {};
    });
  }

  private send(c: Conn, m: Record<string, unknown>) {
    try {
      c.ws.send(JSON.stringify(m));
    } catch {
      c.end("closed");
    }
  }
  private ask(c: Conn, m: Record<string, unknown>, p: Pending): number {
    const r = ++c.req;
    c.pending.set(r, p);
    this.stats.maxInflight = Math.max(this.stats.maxInflight, c.pending.size);
    this.send(c, { ...m, req: r });
    return r;
  }

  // ---- what the server says

  private async message(c: Conn, raw: unknown) {
    if (this.conn !== c) return;
    if (typeof raw !== "string") return c.end("closed");
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw);
    } catch {
      return c.end("closed");
    }
    if (!m || typeof m !== "object") return c.end("closed");
    switch (m.t) {
      case "welcome":
        return this.welcome(c, m);
      case "index":
        return this.index(c, m);
      case "ack":
        return this.ack(c, m);
      case "error":
        return this.error(c, m);
      case "index_changed":
        return this.indexChanged(c, m);
      case "revoked":
        this.say({ state: "off", ns: c.ns, reason: "signed out" });
        return c.end("revoked");
      case "changed":
        return this.opts.docs?.changed(m);
      case "batches":
        return this.docAnswer(c, m);
      default:
        // (watching: slice 2's document sockets, not used yet)
        return;
    }
  }

  private async welcome(c: Conn, m: Record<string, unknown>) {
    if (m.v !== VERSION || !isNat(m.generation) || !isNat(m.next_dseq) || typeof m.state !== "string") return c.end("closed");
    // (another generation than the namespace's: a new namespace, read again from the status)
    if (m.generation !== c.generation) return c.end("generation");
    await this.timerOk(c.ns, "connect");
    // (this device has read, or had accepted, seqs the server's log doesn't reach: the server went back to older data, as
    // after a restore from a backup.  Seqs are given again there, so what others change now would be passed over here,
    // unseen, once the log is longer again: kept, so that this device stops for good and never says "synced".  Only
    // what was known before the hello is compared: another tab may have taken over since, and read further than the log
    // reached when this welcome was made.  The connection is ended before it counts as welcomed: nothing uses it)
    if (isNat(m.index_head) && c.read > m.index_head) {
      this.aheadNs = c.ns;
      await this.metaPut(key(c.ns, "ahead"), { read: c.read, head: m.index_head, at: this.clock.now() });
      return c.end("ahead");
    }
    c.welcomed = true;
    c.serverNext = m.next_dseq;
    // (step 4's confirmed index reads the whole log as it stood: up to the head welcome gives, no further)
    if (this.opts.onIndex && isNat(m.index_head)) c.target = Math.max(c.target, m.index_head);
    if (isNat(m.index_head)) c.unread = c.head = m.index_head;
    // (what had no place yet as this device was last connected: looked at again, at the end of a pull)
    if (this.opts.onIndex && (c.unplaced = await this.placesLeft(c.ns))) c.discover = true;
    // (a refresh asked for before this connection: read to the log's end on it)
    if (this.barriers.size) c.discover = true;
    // (declares made while there was no connection: their records made now)
    if (this.dk.size) void this.dkAdmit();
    c.writable = m.state === "active";
    // (storage_full lifts on a welcome with another generation or state than when it began)
    if (this.paused && (this.paused.generation !== m.generation || this.paused.state !== m.state)) {
      this.paused = null;
      await this.metaPut(key(c.ns, "paused"), undefined);
    }
    // (the server has decided dseqs this device never allocated: its log isn't this namespace's any more, as after
    // a restore of an older copy of the workspace; nothing more is sent until the rebuild, step 4)
    await c.ob.startedOver(m.next_dseq);
    const st = await c.ob.status();
    if (m.next_dseq > st.nextDseq) await this.halt(c, "diverged", `the server has decided up to dseq ${m.next_dseq - 1}; this device allocated up to ${st.nextDseq - 1}`);
    else {
      const rb = await this.metaGet<{ why: string }>(key(c.ns, "rebuild"));
      if (rb?.why === "invalid" || rb?.why === "diverged") c.halted = rb.why;
      else if (this.unplaced?.ns === c.ns) {
        // (stopped until a reload; or the connection ended before the log was read on, or the answer came)
        if (this.unplaced.n > 1) c.halted = "unplaced";
        else {
          c.follow = this.pullsAsked;
          c.discover = true;
        }
      }
    }
    if (this.paused?.until) this.wake(c, "unpause", this.paused.until, () => this.unpause(c));
    if (!c.writable) this.say({ state: "paused", ns: c.ns, reason: m.state === "readonly" ? "read-only" : String(m.state) });
    // (D11: a large move's rewrite or view left by a reload, resumed now, not at the next page (quiescence))
    if (this.opts.onIndex && !c.halted) this.largeKick(c);
    if (this.opts.onIndex) this.textsKick(c);
    this.armIdle(c);
    this.armLive(c);
    this.fetchKick(c);
    this.kick();
    // (2c-3: notebooks' contents on this connection, once it is writable and not halted)
    // (an end-to-end client never connects notebooks that would go unsealed: a DocSync made without keys is refused here,
    // the one place it is given a connection, before any patch is sent; its notebooks wait, said in the stats)
    if (this.opts.docs && this.opts.e2e && !this.opts.docs.sealed) {
      this.stats.docsRefused++;
      console.warn("sync: an end-to-end client was given notebooks' sync without keys: not connected");
    } else if (this.opts.docs && c.writable && !c.halted) void this.opts.docs.connected({
      owner: c.account,
      place: c.ns,
      reserve: () => ++c.req,
      kept: (id) => inTx(this.w.ws, KEPT_OUT, "readonly", (tx) => offAccount(tx, c.ns, id)),
      ask: (req, msg) => new Promise((answer) => {
        if (this.conn !== c || !c.writable || (c.halted && !DOCS_UNDER_HALT.has(c.halted))) return answer({ t: "error", code: "busy", detail: { message: "not connected" } });
        c.pending.set(req, { kind: "doc", answer });
        this.send(c, { ...msg, req });
      }),
    });
  }

  /** The server's notice that the log grew (D8, plan-sync-index-changed r1 §4): the target raised to its head, and a
   * pull through the usual pacing.  Advisory: a head that isn't a non-negative safe integer is ignored, and it moves
   * nothing but the target, a bound on pulling.  Without the confirmed index (step 3) it is ignored. */
  private indexChanged(c: Conn, m: Record<string, unknown>) {
    if (!this.opts.onIndex || !isNat(m.head) || m.head <= this.cursor) return;
    c.target = Math.max(c.target, m.head);
    this.pull(c);
  }

  /** The liveness check: a pull from the cursor (unless one is in flight), then anything heard on the socket within
   * CLIENT.liveMs proves it alive; nothing heard, it ends as `stale`, and the next connection starts at once.  One at a
   * time; nothing asked of a server that owes no answer (a rebuild's log under way, the requests in flight at the cap,
   * none sent) concludes nothing. */
  private live(c: Conn) {
    if (this.conn !== c || !c.welcomed || c.probing || this.stopped) return;
    // (after whatever the socket brought is handled, on its chain: a page being applied clears `pulling` before it
    // moves the cursor, and a pull asked from the cursor in between would be answered with ops the cursor has passed,
    // which ends the connection)
    c.probing = true;
    this.onChain(c, () => this.liveNow(c));
  }
  // (the check itself, begun when the chain reaches it: its deadline counts from then, not from when it was asked, so a
  // page that held the chain longer than CLIENT.liveMs never leaves it a deadline already past)
  private liveNow(c: Conn) {
    c.probing = false;
    if (this.conn !== c || this.stopped) return;
    const t0 = this.clock.now();
    // (a pull only where pull() itself would send one now: never under a halt, past the server's timer (retry_after),
    // the bucket, a slice's rest, a rebuild or its announce, a large move's halt, or the cap on requests in flight)
    const may = !c.halted && !c.pulling && !c.rebuilding && !c.largeHalt && !this.announcing(c) && c.pages < CLIENT.replayPages && c.pending.size < CLIENT.inflight && this.left(c.ns, "index") <= 0;
    if (may && this.pullBucket.take(1, t0) <= 0) {
      c.pulling = true;
      this.stats.pulls++;
      this.armIdle(c);
      this.ask(c, { t: "pull_index", after: this.cursor }, { kind: "index", n: ++this.pullsAsked, after: this.cursor });
    }
    if (!c.pending.size) return;
    c.probing = true;
    this.stats.liveChecks++;
    this.wake(c, "live", t0 + CLIENT.liveMs, () => {
      c.probing = false;
      if (this.conn !== c || c.heard >= t0) return;
      this.stats.liveFails++;
      c.end("stale");
    });
  }
  /** The periodic liveness check: while the page is visible and the socket has been silent CLIENT.liveEveryMs. */
  private armLive(c: Conn) {
    if (this.clock !== realClock && !this.opts.live) return;
    this.wake(c, "liveEvery", this.clock.now() + CLIENT.liveEveryMs, () => {
      if ((this.opts.net ?? browserNet).visible?.() !== false && this.clock.now() - c.heard >= CLIENT.liveEveryMs) this.live(c);
      this.armLive(c);
    });
  }

  /** The idle pull (D8b): re-armed after each page and each pull, ended with the connection and on stop(). */
  private armIdle(c: Conn) {
    if (!this.opts.onIndex) return;
    this.wake(c, "idle", this.clock.now() + CLIENT.idlePullMs, () => this.onChain(c, () => {
      c.discover = true;
      this.pull(c);
    }));
  }
  /** `f` on the connection's message chain, after whatever the socket brought is handled (nothing if the connection
   * has ended meanwhile).  A pull asked by a timer runs here: a page being applied clears `pulling` before it moves the
   * cursor, and a pull asked from the cursor in between would be answered with ops the cursor has passed, which ends
   * the connection. */
  private onChain(c: Conn, f: () => void) {
    c.chain = c.chain.then(() => { if (this.conn === c && !this.stopped) f(); }).catch((e) => console.warn("sync:", e));
  }

  /** `f` there too, and what it returns or throws, here (undefined if the connection has ended meanwhile). */
  private inChain<T>(c: Conn, f: () => Promise<T>): Promise<T | undefined> {
    const run = c.chain.then(() => (this.conn === c && !this.stopped ? f() : undefined));
    c.chain = run.then(() => {}, () => {});
    return run;
  }

  /** The sealed ops among `ops`, verified and opened in the log's order after `from` (none: the log's start), with the
   * state after each and each declaration's verdict; one that doesn't verify halts, said, and nothing is returned.  Those
   * at or before `from`'s last op are passed over: verified already.  Every op of an encrypted account's log is sealed: one that
   * isn't is nobody's this device can know, and halts too. */
  private async verified(c: Conn, ops: IndexOp[], from: unknown) {
    const { keys, kit } = this.opts.e2e!;
    const states = new Map<number, unknown>(), opened = new Map<number, WireOp>(), docKeys = new Map<number, DocKeyVerdict>();
    let state = (from ?? kit.PULL_START) as SealMod.PullState;
    for (const o of ops) {
      if (!sealedRow(o)) {
        await this.sealedHalt(c, `the server's op ${o.seq} isn't sealed`);
        return null;
      }
      if (o.seq <= state.seq) continue;
      try {
        const r = await kit.verifyRow(keys, c.generation, o as unknown as Record<string, unknown>, state);
        // (whose it is, beside it: with the devices' newest envelopes, that says which op is at this place)
        state = Object.freeze({ ...r.state, by: o.device } satisfies Verified);
        states.set(o.seq, state);
        opened.set(o.seq, r.op);
        // (a declaration's verdict, as this verification found it: carried to the page's ledger, never stored)
        if (r.docKey) docKeys.set(o.seq, r.docKey);
      } catch (e) {
        if (!(e instanceof kit.SealedHalt)) throw e;
        await this.sealedHalt(c, e.message);
        return null;
      }
    }
    return { state, states, opened, docKeys };
  }
  /** Stopped at an op of the log this device can't accept, in the pull or in a rebuild's reading back: the index stays as
   * it is, and a rebuild under way stays where it is (its index never put in place); the next connection reads it again. */
  private async sealedHalt(c: Conn, why: string, less = false) {
    c.halted = "sealed-halt";
    c.less = less;
    c.logMode = undefined;
    c.rebuilding = false;
    this.stats.sealedHalt = why.slice(0, 300);
    this.showWaiting(c, (await c.ob.status()).count);
  }
  /** An envelope's hash, or null for one past the largest the server takes, or that isn't base64: no envelope of this
   * device's. */
  private async envHash(env: string): Promise<string | null> {
    if (env.length > SEALED_ENV_B64_MAX) return null;
    try {
      return await this.opts.e2e!.kit.envHashOf(env);
    } catch {
      return null;
    }
  }

  private async index(c: Conn, m: Record<string, unknown>) {
    const asked = isNat(m.req) ? c.pending.get(m.req) : undefined;
    if (isNat(m.req)) {
      c.pending.delete(m.req);
      c.pulling = false;
      await this.timerOk(c.ns, "index");
    }
    if (!Array.isArray(m.ops) || typeof m.more !== "boolean") return c.end("closed");
    // (a page that says there is more but moves nothing: refused, rather than asked again for ever)
    if (m.more && m.ops.length === 0) return c.end("closed");
    // (a rebuild under way: only the pages its log asked for are read; the live index waits for its `done`)
    if (c.rebuilding) {
      if (!c.logMode || asked?.kind !== "index") return;
      // (and only from its own place: a live page asked for before it began has nothing of what comes before it)
      if (asked.after === this.cursor) return this.logPage(c, m.ops as Record<string, unknown>[], m.more);
      return this.pull(c);
    }
    // (asked for further on than the index is now, a rebuild having put it back: what comes between is asked for first)
    if (asked?.kind === "index" && asked.after > this.cursor) return this.pull(c);
    // (halted: nothing of a page applied, one asked for before the halt included; the index stays where it stopped.
    // Every halt notebooks go on under (a sealed op, the sealed log full) is set on this chain, so none is set while
    // a page is being applied)
    if (c.halted) return;
    c.pages++;
    this.stats.pages++;
    const ops: IndexOp[] = [];
    const after = this.cursor;
    let last = after;
    for (const o of m.ops as Record<string, unknown>[]) {
      // (what comes down is untrusted until checked: in order, past the cursor, with its seq, device and dseq)
      if (!o || typeof o !== "object" || !isNat(o.seq) || o.seq <= last || typeof o.device !== "string" || !isNat(o.dseq)) return c.end("closed");
      last = o.seq;
      ops.push(o as unknown as IndexOp);
    }
    // (sealed ops: none read without the sealing module; with it, every one verified and opened, in the log's order,
    // before anything of the page is applied (e2e PR 5c): one that doesn't verify stops the pull at it, the cursor where
    // it was, so every device reading this log against the same verified chain stops at the same op)
    let pullAfter: unknown = this.pullState;
    const pageStates = new Map<number, unknown>(), opened = new Map<number, WireOp>(), docKeys = new Map<number, DocKeyVerdict>();
    if (this.opts.e2e ? ops.length : ops.some(sealedRow)) {
      if (!this.opts.e2e) {
        c.halted = "sealed-unverified";
        this.showWaiting(c, (await c.ob.status()).count);
        return;
      }
      const v = await this.verified(c, ops, pullAfter);
      if (!v) return;
      pullAfter = v.state;
      for (const [seq, st] of v.states) pageStates.set(seq, st);
      for (const [seq, op] of v.opened) opened.set(seq, op);
      for (const [seq, d] of v.docKeys) docKeys.set(seq, d);
    }
    // (this device's echoes: their records confirmed, if each is the very op of its record; a sealed echo is its record's
    // if it is the envelope this device kept for that dseq, and goes on as the record's own op)
    const mine = ops.filter((o) => o.device === this.w.device);
    // (a sealed echo of this device's with no sealing module to check it by: not read, the pull stops, said)
    if (!this.opts.e2e && mine.some(sealedRow)) {
      c.halted = "sealed-unverified";
      this.showWaiting(c, (await c.ob.status()).count);
      return;
    }
    if (mine.length) {
      const lo = mine[0].dseq, hi = mine[mine.length - 1].dseq;
      // (what the log has of this device's is decided: a rebuild one of these begins takes the records up to there)
      c.serverNext = Math.max(c.serverNext ?? 1, hi + 1);
      const recs = new Map((await c.ob.records(lo, Math.max(1, hi - lo + 1))).map((r) => [r.dseq, r]));
      const kept = mine.some(sealedRow) ? await c.ob.sealed(mine.filter(sealedRow).map((o) => o.dseq)) : new Map();
      const ok: number[] = [], echoed = new Map<number, string>(), passed = new Set<number>(), seqs = new Map<number, number>();
      let sealedTop: Awaited<ReturnType<Outbox["sealedLast"]>>;
      for (const o of mine) {
        const r = recs.get(o.dseq);
        if (!r) {
          // (a sealed echo whose record is gone: one this device already confirmed, at or before its chain's last link;
          // any other is no op of this device's)
          if (sealedRow(o)) {
            if (sealedTop === undefined) sealedTop = await c.ob.sealedLast();
            if (o.dseq > (sealedTop?.dseq ?? 0)) {
              await this.diverged(c, `the server's sealed op ${o.seq} for dseq ${o.dseq} has no record here`);
              return;
            }
            // (read again from an earlier cursor, its page applied then: passed over.  One not verified before is of a
            // page that never was applied (the browser full, or the tab closed, after its record was confirmed): read, as
            // the op it opened to just now: signed by a device of this account and in its place in this device's chain of
            // envelopes, whose last link must be the one confirmed here)
            const op = opened.get(o.seq);
            if (!op) passed.add(o.seq);
            else if (o.dseq === sealedTop!.dseq && (await this.opts.e2e!.kit.envHashOf((o as unknown as { env: string }).env)) !== sealedTop!.hash) {
              await this.diverged(c, `the server's sealed op ${o.seq} for dseq ${o.dseq} isn't the envelope this device sealed`);
              return;
            } else ops[ops.indexOf(o)] = { ...op, seq: o.seq, device: o.device, dseq: o.dseq } as unknown as IndexOp;
          }
          continue;
        }
        if (sealedRow(o)) {
          const s = kept.get(o.dseq), env = (o as unknown as { env: string }).env;
          const h = await this.envHash(env);
          if (!s || h === null || h !== s.envHash) {
            await this.diverged(c, `the server's sealed op ${o.seq} for dseq ${o.dseq} isn't the envelope this device sealed`);
            return;
          }
          // (e2e PR 3b-2: a file op's blob address, from this device's own seal, the envelope the server holds being it)
          const own = r.op.kind === "file" && r.op.sha256 !== undefined && s.adds.length === 1 && A1.test(s.adds[0]) && Number.isSafeInteger(s.epoch) ? { address: s.adds[0], addressEpoch: s.epoch } : {};
          ops[ops.indexOf(o)] = { ...r.op, seq: o.seq, device: o.device, dseq: o.dseq, ...own } as unknown as IndexOp;
          ok.push(o.dseq);
          seqs.set(o.dseq, o.seq);
          echoed.set(o.dseq, h);
          continue;
        }
        if (!sameOp(r.op, o as unknown as Record<string, unknown>)) {
          await this.diverged(c, `the server's op ${o.seq} for dseq ${o.dseq} isn't this device's record`);
          return;
        }
        ok.push(o.dseq);
        seqs.set(o.dseq, o.seq);
      }
      if (passed.size) for (let i = ops.length - 1; i >= 0; i--) if (passed.has(ops[i].seq)) ops.splice(i, 1);
      if (ok.length) {
        try {
          await c.ob.confirmed(ok, echoed, seqs);
        } catch (e) {
          if (!(e instanceof SealedMismatch)) throw e;
          return this.otherOp(c, e.message);
        }
      }
    }
    // (another device's sealed ops go on as the ops they opened to, at their place in the log)
    for (let i = 0; i < ops.length; i++) {
      const op = opened.get(ops[i].seq);
      if (op && ops[i].device !== this.w.device) ops[i] = { ...op, seq: ops[i].seq, device: ops[i].device, dseq: ops[i].dseq } as unknown as IndexOp;
    }
    // (e2e PR 3b-2: each file op's blob address under its epoch, as verifyRow derived it or this device sealed it, kept by
    // the file's SHA-256 before anything of the page is applied: a download finds its blob there, and only there)
    if (this.opts.e2e) {
      const found = addressesOf(ops);
      if (found.length) await inTx(this.w.ws, META, "readwrite", async (tx) => {
        const meta = tx.objectStore(META);
        await underLease(meta, c.ns, c.ob.lease.gen);
        const gen = genPrefix(c.ns, ((await req(meta.get(genKey(c.ns)))) as number | undefined) ?? 0);
        for (const [sha, at] of found) meta.put(at, addrKey(gen, sha));
      });
    }
    c.reading = true;
    if (this.opts.onIndex && (ops.length || (!m.more && c.unplaced !== 0))) {
      try {
        // (with the sealing module, every page carries its map, empty or not: the index's references (e2e PR 5d) are kept
        // from every page alike, however the log was cut into pages)
        await this.opts.onIndex({ ns: c.ns, ops, after, more: m.more, ...(this.opts.e2e || pageStates.size ? { sealed: pageStates, docKeys } : {}) });
      } catch (e) {
        // (a release op this device can't accept (e2e PR 5d): stopped at it, as at a sealed op that doesn't verify)
        if (e instanceof ReleaseHalt) return this.sealedHalt(c, e.message);
        // (D11: a large move's rewrite stuck, or its view's replay stopped: the pages held (nothing past them is
        // read), sending goes on, the person told; a reload tries once more)
        if (e instanceof ReplayHalted || e instanceof Halt) {
          c.largeHalt = e.message;
          c.target = this.cursor;
          this.showWaiting(c, (await c.ob.status()).count);
          return;
        }
        throw e;
      }
    }
    if (!m.more && this.opts.onIndex) c.unplaced = await this.placesLeft(c.ns);
    // (declares whose records this page confirmed: answered from the ledger it just applied)
    if (this.dk.size) await this.dkSettle(c);
    // (the view may have queued fetches; and a page is a moment to look at the queue anyway)
    this.fetchKick(c);
    if (this.opts.onIndex && ops.length) { this.textsKick(c); void this.opts.docs?.listRead?.().catch(() => {}); }
    // (kept, but its connection is over: the place is the next one's)
    if (this.conn !== c) return;
    this.cursor = last;
    c.reading = m.more;
    this.pullState = pullAfter;
    // (an idle pull's discovery: each page raises the target; a page that ends the log ends it, D8b r2)
    if (c.discover) {
      c.target = Math.max(c.target, last);
      if (!m.more) c.discover = false;
    }
    // (no further than the target: past it, pages are another time's, LIMIT-PR58-3)
    if (!m.more && c.target > last) c.target = last;
    // (nor is there more to wait for, whatever head the welcome named)
    if (!m.more) c.unread = undefined;
    if (!m.more && c.fetchAtEnd) {
      c.fetchAtEnd = undefined;
      this.fetchKick(c);
    }
    // (what this device's next change follows, asked for after the server didn't place one.  A log without a change of this
    // device's that the server accepted is no log to go on from: halted, as a rebuild is, and nothing goes up after a gap)
    if (!m.more && c.follow !== undefined && this.opts.e2e) {
      if ((asked?.kind === "index" ? asked.n ?? 0 : 0) > c.follow) {
        const broken = await c.ob.follow((pullAfter as SealMod.PullState | undefined)?.devices[this.w.device]);
        if (broken) return this.sealedHalt(c, broken, true);
        c.follow = undefined;
      } else c.discover = true;
    }
    // (the log read to its end: a release refusal checked against it, or a sweep of the adds due; e2e PR 5d)
    if (!m.more && this.opts.e2e && this.opts.onIndex) {
      await this.releases(c);
      if (c.halted) return;
      // (and the scan, which waits at a "delete old versions" until the ledger has this device's own ops: e2e PR 5d)
      this.kick();
    }
    // (syncReady: the log's end, read by a pull asked after a token was given, its pages applied: that token answered;
    // a token given after this pull was asked: once more, to the end)
    if (!m.more && this.barriers.size) {
      const n = asked?.kind === "index" ? asked.n ?? 0 : 0;
      let any = false;
      for (const [token, given] of this.barriers) {
        if (n <= given) continue;
        this.barriers.delete(token);
        this.answered.push(token);
        any = true;
      }
      if (this.answered.length > READY.tokens) this.answered.splice(0, this.answered.length - READY.tokens);
      if (any) this.say({ ...this.status });
      if (this.barriers.size) c.discover = true;
    }
    this.armIdle(c);
    this.pull(c);
    this.kick();
  }

  /** (r5, CORR-D11-R4-1) Whether the rebuild's announce is pending on `c`: then nothing else is sent on it until it is
   * answered (its answer or refusal handled: settle()). */
  private announcing(c: Conn) {
    for (const p of c.pending.values()) if (p.kind === "rebuilt") return true;
    return false;
  }
  private defer(c: Conn, what: "pull" | "ops") {
    if (what === "pull") c.deferPull = true;
    else c.deferOps = true;
    this.stats.deferred++;
  }
  /** After each message: what found the requests in flight at their cap goes on, now that an answer made room.  Most of
   * those may be the notebooks' (a page with many asks for all of them as it connects), whose answers ask for nothing
   * here: without this, the log would be read on only at the next notice, or the idle pull. */
  private room(c: Conn) {
    if (this.conn !== c || c.pending.size >= CLIENT.inflight) return;
    const pull = c.fullPull, ops = c.fullOps;
    c.fullPull = c.fullOps = false;
    if (pull) this.pull(c);
    if (ops) this.kick();
  }
  /** The announce settled (answered, refused, or its handling threw): what waited for it runs, once. */
  private settle(c: Conn) {
    const pull = c.deferPull, ops = c.deferOps;
    c.deferPull = c.deferOps = false;
    if (this.conn !== c || this.announcing(c)) return;
    if (pull) {
      this.stats.resumed++;
      this.pull(c);
    }
    if (ops) {
      this.stats.resumed++;
      this.kick();
    }
  }

  /** The next page of the log, if the cursor is short of the target: one pull at a time, paced (a bucket), at
   * most CLIENT.replayPages pages a slice, then a rest of CLIENT.replayRestMs before the next slice. */
  private pull(c: Conn) {
    // (a halt, of any kind, freezes the index where it stopped: no page asked for, however the pull was asked (a notice,
    // the idle pull, a page, a catch-up), so what notebooks read under a sealed halt is what was verified before it.
    // A rebuild's own log, read under the halt that asked for it, is the one exception: it goes into the rebuild's own
    // index, and an op of it that doesn't verify ends that reading (sealedHalt), so it never reopens the live one)
    if (this.conn !== c || (c.halted && (!c.logMode || LOG_HALTS.has(c.halted))) || c.pulling || c.largeHalt || (this.cursor >= c.target && !c.discover)) return;
    // (nothing else is sent on this connection while the announce is pending: the pull waits for its answer, its
    // target and discovery kept (r5, CORR-D11-R4-1))
    if (this.announcing(c)) return this.defer(c, "pull");
    // (a slice's pages read: the rest of the way after a rest, on this connection (the hardening review's question 2 on
    // LIMIT-PR58-3); at most CLIENT.replayPages pages, 64 MiB, a rest and a slice)
    if (c.pages >= CLIENT.replayPages) {
      // (the first rest's end stands until the slice resumes: a pull asked for meanwhile (each ack asks) never moves
      // it later, the correctness review's narrowed CORR-PR58-4)
      if (this.wakes.has("replay")) return;
      return this.wake(c, "replay", this.clock.now() + CLIENT.replayRestMs, () => this.onChain(c, () => {
        c.pages = 0;
        this.pull(c);
      }));
    }
    if (c.pending.size >= CLIENT.inflight) return void (c.fullPull = true);
    // (the index timer, however the pull was asked for (a page, an ack, a reconnect): woken at its end, when the
    // timer is checked again, so a prolonged one waits on, CORR-PR58-3)
    const left = this.left(c.ns, "index");
    if (left > 0) return this.wake(c, "index", this.clock.now() + left, () => this.onChain(c, () => this.pull(c)));
    const wait = this.pullBucket.take(1, this.clock.now());
    if (wait > 0) return this.wake(c, "pull", this.clock.now() + wait, () => this.onChain(c, () => this.pull(c)));
    c.pulling = true;
    this.stats.pulls++;
    this.armIdle(c);
    this.ask(c, { t: "pull_index", after: this.cursor }, { kind: "index", n: ++this.pullsAsked, after: this.cursor });
  }

  /** The seqs of the records accepted and awaiting their echo, lowest and highest (read in pages: the outbox is
   * bounded, 10,000 records at most). */
  private async awaitingEcho(ob: Outbox): Promise<{ lo: number; hi: number } | null> {
    let lo = Infinity, hi = 0, at = 1;
    for (;;) {
      const page = await ob.records(at, 500);
      for (const r of page) if (r.accepted !== undefined) {
        lo = Math.min(lo, r.accepted);
        hi = Math.max(hi, r.accepted);
      }
      if (page.length < 500) break;
      at = page[page.length - 1].dseq + 1;
    }
    return hi > 0 ? { lo, hi } : null;
  }

  // (2c-3: an answer to a document request: handed to doc-sync.ts)
  private docAnswer(c: Conn, m: Record<string, unknown>): boolean {
    const p = isNat(m.req) ? c.pending.get(m.req) : undefined;
    if (p?.kind !== "doc") return false;
    c.pending.delete(m.req as number);
    p.answer(m);
    return true;
  }
  private async ack(c: Conn, m: Record<string, unknown>) {
    if (!isNat(m.req)) return;
    if (this.docAnswer(c, m)) return;
    const p = c.pending.get(m.req);
    if (p?.kind === "rebuilt") {
      // (the announce stays pending until its answer is recorded: a driver run meanwhile (a page, a wake) finds it
      // pending and sends nothing, so nothing else is sent until it is answered (r4: no second `rebuilt`))
      try {
        return await this.rebuiltAck(c, p.gen, m);
      } finally {
        c.pending.delete(m.req);
        this.settle(c);
      }
    }
    if (!p || p.kind !== "ops") return;
    // (sealed: in flight until it is kept, so nothing is read to be sent meanwhile: a refused one may move the others on)
    if (!this.opts.e2e) c.pending.delete(m.req);
    try {
      await this.opsAck(c, m, p.recs);
    } finally {
      if (c.pending.delete(m.req)) this.kick();
    }
  }
  private async opsAck(c: Conn, m: Record<string, unknown>, recs: OutboxRecord[]) {
    hubOf(this.w.ws).answered(c.ns, c.ob.lease.gen, recs.map(ownedSeq).filter((x): x is number => x !== undefined));
    if (!Array.isArray(m.ops)) return c.end("closed");
    const results = m.ops as ({ dseq: number; seq: number; env_sha256?: string } | { dseq: number; code: string } | { dseq: number; undecided: true })[];
    // (the server decides in dseq order with no gaps: its decided prefix, D6's server_next, follows each ack, so a
    // rebuild starting now, as one a mismatch below begins, knows which records it has decided; an undecided op isn't)
    for (const d of results) if (isNat(d?.dseq) && !("undecided" in d)) c.serverNext = Math.max(c.serverNext ?? 1, d.dseq + 1);
    // (a sealed file op refused for its blob, which couldn't be sent (sealedBlobsFor): its version stays here, not sent
    // again as it is.  Its bytes, if they were gone, looked for again when the file is next saved)
    // (`missing`, though all of it is here: the op goes once more, with its bytes if it names any, then is refused for good)
    const unsent = new Map<number, Unsent>(), again = new Set<number>(), lost = this.opts.e2e ? results.flatMap((d) => ("code" in d && d.code === "missing" ? [d.dseq] : [])) : [];
    if (lost.length) for (const [dseq, s] of await c.ob.sealed(lost)) {
      const at = s.adds[0], op = recs.find((r) => r.dseq === dseq)?.op.op;
      if (op === RELEASE || op === DOC_KEY_OP) continue;
      if (at === undefined || c.have.delete(at)) again.add(dseq);
      if (at !== undefined && (op === "create" || op === "write" || op === "adopt")) unsent.set(dseq, c.final.has(at) ? "large" : "gone");
      // (asked for again with a later version of the same bytes, or a limit raised since)
      c.gone.delete(at);
      c.final.delete(at);
    }
    let stay: Map<number, "stays" | "newer" | "again">;
    try {
      stay = await c.ob.acked(results, unsent, again, this.clock.now());
    } catch (e) {
      if (!(e instanceof SealedMismatch)) throw e;
      return this.otherOp(c, e.message);
    }
    if (this.opts.e2e && results.some((d) => "seq" in d)) await this.timerOk(c.ns, "diverged");
    // (one goes again under the next number, and those after it each under the one after its own: a declare's too)
    for (const [d, what] of stay) if (what === "again") for (const w of this.dk.values()) if (w.ns === c.ns && w.dseq !== undefined && w.dseq > d) w.dseq++;
    // (undecided ones, after a refusal in their message: sealed again, from the lowest, once nothing is in flight)
    const un = results.findIndex((d) => "undecided" in d);
    if (un >= 0 || stay.size) c.resync = true;
    // (undecided, and nothing refused before it: what it was sealed after isn't this device's newest op as the server has it.
    // The log is read to its end, the newest there taken, and all of it sealed after that and sent once more; the same
    // again, nothing decided between them: sync stops, said, rather than going round)
    if (results.some((d) => !("undecided" in d))) this.unplaced = null;
    if (un >= 0 && !results.slice(0, un).some((d) => "code" in d)) {
      this.unplaced = { ns: c.ns, n: this.unplaced?.ns === c.ns ? this.unplaced.n + 1 : 1 };
      if (this.unplaced.n > 1) {
        c.halted = "unplaced";
        this.showWaiting(c, (await c.ob.status()).count);
        return;
      }
      c.follow = this.pullsAsked;
      c.discover = true;
    }
    if (un !== 0) await this.timerOk(c.ns, "ops");
    const byDseq = new Map(recs.map((r) => [r.dseq, r]));
    const refused = results.filter((d): d is { dseq: number; code: string } => "code" in d);
    // (a refusal is final: the record is gone, noted for the panel; the index is rebuilt from the server's log and what is queued
    // (step 4): its obligation recorded with the refusal itself, in Outbox.acked's transaction: D7)
    // (accepted ones wait for their echo: the log is read on, to the newest of them, and no further)
    for (const d of results) if ("seq" in d && isNat(d.seq)) c.target = Math.max(c.target, d.seq);
    // (a release refused (e2e PR 5d): the log read to its end, where its check runs (releases))
    if (refused.some((d) => byDseq.get(d.dseq)?.op.op === RELEASE)) c.discover = true;
    // (a declaration refused: its declare told; the provider mints again)
    for (const d of refused) if (byDseq.get(d.dseq)?.op.op === DOC_KEY_OP) this.dkFail((_ns, w) => w.dseq === d.dseq, "refused", `the server refused the declaration (${String(d.code).slice(0, 64)})`);
    this.pull(c);
    this.kick();
  }

  private async error(c: Conn, m: Record<string, unknown>) {
    if (this.docAnswer(c, m)) return;
    const p = isNat(m.req) ? c.pending.get(m.req) : undefined;
    if (p?.kind !== "rebuilt") return this.errorOf(c, m);
    try {
      return await this.errorOf(c, m);
    } finally {
      c.pending.delete(m.req as number);
      this.settle(c);
    }
  }
  private async errorOf(c: Conn, m: Record<string, unknown>) {
    const code = String(m.code ?? "");
    const detail = (m.detail && typeof m.detail === "object" ? m.detail : {}) as { message?: string; retry_after?: number; next_dseq?: number; reason?: string; limit?: string };
    const ra = isNat(detail.retry_after) ? detail.retry_after : undefined;
    const p = isNat(m.req) ? c.pending.get(m.req) : undefined;
    // (an announce's refusal stays pending until it is handled, as its answer does (r4): deleted by error())
    if (isNat(m.req) && p?.kind !== "rebuilt") c.pending.delete(m.req);
    // (pushed by the server: the plan ended, or a deletion began)
    if (!isNat(m.req)) {
      if (code === "readonly" || code === "deleting") {
        c.writable = false;
        // (document sync stops writing on this connection too: told the link is gone, as at its end; the next writable
        // welcome connects it again (the correctness review's CORR-2C3-4))
        this.opts.docs?.disconnected();
        this.say({ state: "paused", ns: c.ns, reason: code === "readonly" ? "read-only" : "deleting" });
        return;
      }
      // (a refused hello: not this account's sync, not now; asked again on the timer)
      if (!c.welcomed) return c.end("closed");
      return;
    }
    if (p?.kind === "rebuilt") {
      // (rate: halted, retried at retry_after under its own timer; invalid (through >= next_dseq): server_next was
      // stale, so the pass ends and the next starts from a new connection's welcome (plan-sync-rebuilt r3 §4))
      // (a server without `rebuilt` answers "unknown message": it can't reset this device's refusals.  An obligation
      // that needs no reset (a refusal, a divergence) completes, with no new floor; the server's refusal limit
      // (`invalid`) can't be lifted without one, so it halts, stably and said, recorded against its counter so no
      // reconnect rebuilds or sends again (the correctness review's CORR-PR65-IMPL-2))
      if (code === "invalid" && /unknown message/.test(detail.message ?? "")) {
        const ob = await this.metaGet<{ why: string; n: number }>(key(c.ns, "rebuild"));
        if (ob?.why !== "invalid") return this.rebuiltAck(c, p.gen, { rebuilt: { floor: 0, count: 0 } });
        await this.metaPut(key(c.ns, "resetUnsupported"), { n: ob.n, at: this.clock.now() });
        return this.haltUnsupported(c);
      }
      if (code === "invalid") {
        await announceInvalid(this.w, c.ns, p.gen, c.ob.lease.gen);
        return c.end("closed");
      }
      const at = await this.timerFail(c.ns, "rebuilt", ra);
      this.say({ state: "paused", ns: c.ns, reason: "rebuilding sync: the server asks to wait", resumesAt: at });
      this.wake(c, "rebuilt", at, () => this.rebuildRun(c));
      return;
    }
    if (p?.kind === "index") {
      c.pulling = false;
      const at = await this.timerFail(c.ns, "index", ra);
      this.wake(c, "index", at, () => this.onChain(c, () => this.pull(c)));
      return;
    }
    if (p?.kind !== "ops") return;
    // (nothing top-level removes a record: they are sent again, from the lowest undecided, once nothing is in flight)
    c.resync = true;
    if (code === "invalid" && /rebuild/.test(detail.message ?? "")) {
      await this.halt(c, "invalid", detail.message ?? "rebuild");
      // (the rebuild starts from drain()'s obligation check: kicked here, so it starts now even when nothing else wakes
      // the sender (a refusal answered after the drain went idle waited for a reconnect: web-sync's "cap, no reset" flake))
      this.kick();
      return;
    }
    if (code === "readonly" || code === "deleting") {
      c.writable = false;
      this.say({ state: "paused", ns: c.ns, reason: code === "readonly" ? "read-only" : "deleting" });
    }
    // (an account whose index log is sealed takes no plaintext op: this client, sending plaintext, stops and says so,
    // its records kept, rather than trying again)
    if (code === "conflict" && detail.reason === "sealed_account") {
      c.halted = "sealed-account";
      this.showWaiting(c, (await c.ob.status()).count);
      return;
    }
    if (this.opts.e2e) {
      // (sealed: the key chain moved (or the server has none yet) for the whole message, so nothing new was decided: every
      // record the server hasn't decided is sealed again under the chain as it is now, with its dseq.  Those before the
      // server's next_dseq it decided earlier (their answers lost): they keep the sealed form it holds, and are sent
      // again as they were.  A server that doesn't say: all of them)
      if (code === "conflict" && (detail.reason === "stale_head" || detail.reason === "no_chain")) {
        await c.ob.dropSealed(isNat(detail.next_dseq) ? detail.next_dseq : 1);
        await this.opts.e2e.keys.chain(true);
      }
      // (the sealed log is full: no resend can fit, so it stops and says so, rather than trying again)
      if (code === "limit" && detail.limit === "sealed_log") {
        c.halted = "sealed-log-full";
        this.showWaiting(c, (await c.ob.status()).count);
        return;
      }
      // (a signature the server doesn't take: this device isn't a current device of the account's key chain)
      if (code === "forbidden") {
        c.halted = "not-a-device";
        this.showWaiting(c, (await c.ob.status()).count);
        return;
      }
    }
    if (code === "forbidden") return c.end("closed");
    // (order: a gap, after an earlier message failed; resent from the lowest, so no timer of its own beyond the first)
    if (code === "order") {
      const st = await c.ob.status();
      const first = (await this.undecided(c, 1, 1))[0];
      if (isNat(detail.next_dseq) && detail.next_dseq < (first?.dseq ?? st.nextDseq) && c.pending.size === 0) {
        // (the server waits for a dseq this device no longer has undecided: its records aren't the server's)
        const have = await c.ob.records(detail.next_dseq, 1);
        if (!have.length || have[0].dseq !== detail.next_dseq) {
          await this.diverged(c, `the server waits for dseq ${detail.next_dseq}, which this device has decided`);
          return;
        }
      }
    }
    await this.timerFail(c.ns, "ops", ra);
    this.kick();
  }

  // ---- sending

  /** The sender run again (now, or once the current run ends). */
  kick() {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    void (async () => {
      try {
        do {
          this.again = false;
          const c = this.conn;
          try {
            if (c) await this.drain(c);
          } catch (e) {
            // (only its own connection ends with it: one that ended already takes nothing along, and the connection after
            // it, whose kick waited for this run, is served next)
            if (this.conn !== c) continue;
            if (!(e instanceof Fenced)) console.warn("sync: sending", e);
            c?.end(e instanceof Fenced ? "fenced" : "closed");
          }
        } while (this.again && !this.stopped);
      } finally {
        this.running = false;
      }
    })();
  }

  private async drain(c: Conn) {
    if (this.conn !== c || !c.welcomed) return;
    // (D11 r8 N1: a large move's plan being made: nothing sent, scanned or drained until its publication; the replay
    // runs in this connection's message chain, so acks wait there meanwhile)
    if (SENDER_HOLD.has(c.ns)) return;
    // (an obligation recorded (a refusal, the server's invalid, a divergence): the rebuild runs before anything is
    // sent (D6); with the confirmed index only, step 3 has none)
    // (stopped at an op of the log that doesn't verify: a rebuild would read the same log to the same op)
    if (this.opts.onIndex && !c.rebuilding && c.halted !== "reset-unsupported" && !LOG_HALTS.has(c.halted ?? "")) {
      const ob = await this.metaGet<{ why: string; n: number }>(rebuildKey(c.ns));
      if (ob) {
        // (the refusal limit, already found unliftable on this server for this very obligation: halted, no rebuild)
        const un = await this.metaGet<{ n: number }>(key(c.ns, "resetUnsupported"));
        if (ob.why === "invalid" && un?.n === ob.n) return this.haltUnsupported(c);
        const left = ob.why === "diverged" ? this.left(c.ns, "diverged") : 0;
        if (left > 0) {
          const at = this.clock.now() + left;
          this.wake(c, "diverged", at, () => this.kick());
          return this.showWaiting(c, (await c.ob.status()).count, at);
        }
        c.rebuilding = true;
      }
    }
    if (c.halted === "reset-unsupported") return;
    if (c.rebuilding) {
      this.rebuildRun(c);
      this.showWaiting(c, (await c.ob.status()).count);
      return;
    }
    const st0 = await c.ob.status();
    c.full = !!st0.full;
    c.stays = st0.stays;
    c.draining = st0.journal;
    if (!c.writable || c.halted) {
      this.showWaiting(c, st0.count);
      return;
    }
    // (the server has changes of this device's, and nothing here says which envelope was the last, as a reset of this browser
    // leaves it: the next one must name it, so the log is read first.  Its last page kicks)
    if (this.opts.e2e && (c.serverNext ?? 1) > 1 && this.unread(c) && !(await c.ob.sealedLast())) return this.showWaiting(c, (await c.ob.status()).count);
    // (a committed journal first (a rebuild's reissue, C3/D6): drained into records as the outbox has room; the scan
    // stays idle until it has drained, so what it makes for ops after W1 comes after the journal's)
    // (one page a run, then what it made is sent: the drain goes on on the next run (kicked again below), so the
    // first records go up at once rather than after the outbox fills)
    const d = await c.ob.drainJournal(!this.opts.onIndex || !!c.largeHalt || !this.unread(c), !!this.opts.onIndex && !c.largeHalt);
    // (never "synced" while some of it is still to go, though nothing waits in the outbox just now)
    c.draining = d.more;
    // (one that waits for the index goes on after the page that ends it, which kicks)
    if (d.more && !d.full && !d.wait) this.again = true;
    // (the scan: local changes made into records, as the outbox has room)
    await c.ob.scan();
    if (c.follow !== undefined) return this.showWaiting(c, (await c.ob.status()).count);
    if (c.resync) {
      if (c.pending.size > 0 && [...c.pending.values()].some((p) => p.kind === "ops")) return;
      c.resync = false;
      c.next = undefined;
    }
    const left = this.left(c.ns, "ops");
    if (left > 0) {
      this.wake(c, "ops", this.clock.now() + left, () => this.kick());
      this.showWaiting(c, (await c.ob.status()).count, this.clock.now() + left);
      return;
    }
    for (;;) {
      if (this.conn !== c || c.resync || c.halted || !c.writable) return;
      if (this.announcing(c)) return this.defer(c, "ops");
      const opsInFlight = [...c.pending.values()].filter((p) => p.kind === "ops").length;
      if (c.pending.size >= CLIENT.inflight) {
        c.fullOps = true;
        return this.showWaiting(c, (await c.ob.status()).count);
      }
      // (sealed: one message at a time.  The first op of the next would name the last one's envelope, and if that op were
      // refused the server, which can't read the name, would take this one all the same: no device could verify the log
      // from there on.  The answer kicks)
      if (this.opts.e2e && opsInFlight > 0) return;
      let recs = await this.undecided(c, c.next ?? 1, CLIENT.opsPerMessage);
      // (and what the server has decided already, its answer lost, in a message of its own: one of those may be a refusal)
      if (this.opts.e2e && recs.length && recs[0].dseq < (c.serverNext ?? 1)) recs = recs.filter((r) => r.dseq < c.serverNext!);
      if (!recs.length) {
        const st = await c.ob.status();
        // (synced only once every op logged here is scanned: one logged since this run's scan is the next run's)
        const caughtUp = (st.scanned ?? 0) >= (await this.w.lastSeq());
        if (this.conn !== c) return;
        if (opsInFlight === 0 && st.count === 0 && caughtUp && !c.draining && c.unplaced !== 1 && !this.unread(c)) this.say({ state: "synced", ns: c.ns, waiting: 0, lastSynced: this.clock.now(), ...(st.stays ? { stays: st.stays } : {}) });
        else this.showWaiting(c, st.count);
        return;
      }
      this.showWaiting(c, (await c.ob.status()).count);
      // (sealed sends: each record's sealed form, kept before it first goes, then the same bytes on every resend; sealed
      // first (e2e PR 3b-2), so each file's blob goes up at the address its sealed op names, under the epoch it names)
      let sealedItems: unknown[] | null = null;
      if (this.opts.e2e) {
        sealedItems = await this.sealFor(c, recs);
        if (this.conn !== c || c.resync) return;
        if (!sealedItems) {
          this.again = true;
          return;
        }
      }
      const n = this.opts.e2e ? await this.sealedBlobsFor(c, recs) : await this.blobsFor(c, recs);
      if (this.conn !== c || c.resync) return;
      if (n === 0) {
        // (waiting on bytes: a pause or a timer an upload just set is said)
        this.showWaiting(c, (await c.ob.status()).count);
        return;
      }
      const batch = recs.slice(0, n);
      if (sealedItems) sealedItems = sealedItems.slice(0, n);
      const wait = this.bucket.take(batch.length, this.clock.now());
      if (wait === Infinity) throw new Error("sync: a message larger than the pace allows");
      if (wait > 0) {
        this.wake(c, "pace", this.clock.now() + wait, () => this.kick());
        return;
      }
      // (the run awaited since its check: the announce may be pending now (r5))
      if (this.announcing(c)) return this.defer(c, "ops");
      this.stats.opsMessages++;
      this.stats.opsSent += batch.length;
      this.stats.maxOps = Math.max(this.stats.maxOps, batch.length);
      this.ask(c, sealedItems ? { t: "sops", ops: sealedItems } : { t: "ops", ops: batch.map((r) => r.op) }, { kind: "ops", recs: batch });
      // (sent: in memory only, fenced by this connection's lease generation (task #14))
      hubOf(this.w.ws).sent(c.ns, c.epoch, c.ob.lease.gen, batch.map(ownedSeq).filter((x): x is number => x !== undefined));
      c.next = batch[batch.length - 1].dseq + 1;
      if (n < recs.length) return;
    }
  }

  /** At most `n` records not yet accepted, from dseq `from`, in order. */
  private async undecided(c: Conn, from: number, n: number): Promise<OutboxRecord[]> {
    const out: OutboxRecord[] = [];
    let at = from;
    for (;;) {
      const page = await c.ob.records(at, n);
      for (const r of page) if (r.accepted === undefined && out.length < n) out.push(r);
      if (out.length >= n || page.length < n) return out;
      at = page[page.length - 1].dseq + 1;
    }
  }

  /** The server holds other bytes at an address one of this device's records names (e2e PR 3a): nothing more is sent
   * on this connection, since an op naming that address would publish those bytes as this file's. */
  private async blobConflict(c: Conn) {
    this.stats.blobConflicts++;
    c.halted = "blob-conflict";
    this.showWaiting(c, (await c.ob.status()).count);
  }

  /** What the view couldn't put at its place here yet (sync-view.ts). */
  private placesLeft(ns: string) {
    return inTx(this.w.ws, META, "readwrite", (tx) => unplaced(tx.objectStore(META), ns));
  }
  /** Whether the log is still to be read up to the head the welcome named, or a page of it is being kept just now: what
   * other devices did isn't all here, and a page may not fit (#22928). */
  private unread(c: Conn) {
    return !!this.opts.onIndex && (!!c.reading || this.cursor < (c.unread ?? 0));
  }

  private showWaiting(c: Conn, count: number, resumesAt?: number) {
    // (a halt: the key declarations' waits rejected, never left waiting on a client that has stopped)
    if (c.halted) this.dkFail((ns) => ns === c.ns, "halted", `sync stopped here (${c.halted})`);
    // (the connection over meanwhile: "offline", "off" or the next one's status stands)
    if (this.conn !== c) return;
    if (!c.writable) return this.say({ ...this.status, ns: c.ns, waiting: count });
    if (c.halted === "reset-unsupported") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device's sync can't continue: the server can't reset its refused changes. Delete my synced data to start again" });
    if (c.halted === "sealed-unverified") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device can't verify another device's encrypted changes yet" });
    if (c.halted === "sealed-halt") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: c.less
      ? "the server answers with less of this account's change log than it had before. Your files here are safe. Reload the page to try again"
      : "this account's change log doesn't verify. Your files here are safe. To go on, choose Delete my synced data on one device, then turn sync on again" });
    if (c.halted === "sealed-account") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this account's sync is end-to-end encrypted, and this browser can't sync it in the clear" });
    if (c.halted === "sealed-log-full") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this account's encrypted change log is full" });
    if (c.halted === "not-a-device") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device isn't one of this account's encryption devices any more" });
    if (c.halted === "blob-conflict") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device's sync can't continue: the server holds other bytes for one of this device's files. Delete my synced data to start again" });
    if (c.halted === "unplaced") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "the server doesn't take this device's changes as the next ones after those it has. They are kept, and your files here are safe. Reload the page to try again" });
    if (c.halted === "stuck") return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device's queue can't continue here: Delete my synced data to start again" });
    if (c.rebuilding) return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "rebuilding sync", stuck: true });
    if (c.largeHalt) return this.say({ state: "paused", ns: c.ns, waiting: count, reason: c.largeHalt, stuck: true });
    if (c.halted === "diverged" && (this.timers.get("diverged")?.n ?? 0) >= OTHER_OP.most) return this.say({ state: "paused", ns: c.ns, waiting: count, ...(resumesAt ? { resumesAt } : {}), reason: "the server keeps answering for other changes than this device's. Your files here are safe. Sync tries again tomorrow" });
    if (c.halted) return this.say({ state: "paused", ns: c.ns, waiting: count, reason: c.halted === "diverged" ? "this device's changes need a rebuild" : "the server asks for a rebuild" });
    if (this.paused) return this.say({ state: "paused", ns: c.ns, waiting: count, reason: "storage full", ...(this.paused.until ? { resumesAt: this.paused.until } : {}) });
    const busy = count > 0 || c.draining || c.unplaced === 1 || this.unread(c);
    const stays = c.stays;
    this.say({ state: busy ? "syncing" : "synced", ns: c.ns, waiting: count, ...(resumesAt ? { resumesAt } : {}), ...(busy ? {} : { lastSynced: this.clock.now(), ...(stays ? { stays } : {}) }), ...(c.full ? { full: true } : {}) });
  }

  // ---- blobs (§5.4, L2, L4)

  /**
   * The bytes of `recs`' data files checked and uploaded, as far as can be now: returns how many of `recs`, from
   * the first, may be sent (every data file among them is held by the server, or can't ever be uploaded from
   * here: the server decides it).
   */
  private async blobsFor(c: Conn, recs: OutboxRecord[]): Promise<number> {
    const files = recs.filter((r) => r.op.kind === "file" && r.op.sha256 !== undefined);
    const known = (sha: string) => c.have.has(sha) || c.final.has(sha) || c.gone.has(sha);
    // (checked: what this connection hasn't asked about, in pages of at most 1,000)
    // (a blob's address and its bytes' SHA-256 are the same here: the bytes are stored as they are, until end-to-end
    // encryption (design/e2e-encryption.md §3.3), whose addresses are keyed and whose bytes are ciphertext)
    const ask: { address: string; ct_sha256: string; size: number }[] = [];
    const seen = new Set<string>();
    for (const r of files) {
      const sha = r.op.sha256!;
      if (known(sha) || c.missing.has(sha) || seen.has(sha)) continue;
      seen.add(sha);
      ask.push({ address: sha, ct_sha256: sha, size: r.op.size ?? 0 });
    }
    for (let i = 0; i < ask.length && this.conn === c; i += CLIENT.checkItems) {
      // (a check timer, persisted, maybe from before a reload: woken at its end, CORR-PR58-2)
      if (this.left(c.ns, "check") > 0) {
        this.wake(c, "check", this.clock.now() + this.left(c.ns, "check"), () => this.kick());
        break;
      }
      const page = ask.slice(i, i + CLIENT.checkItems);
      this.stats.checks++;
      const r = await this.http("POST", "/api/sync/v1/blobs/check", { blobs: page }, this.binding(c));
      if (this.conn !== c) break;
      if (!r.ok) {
        // (another account's session, or another generation: this connection ends, and the namespace is read again)
        if (r.status === 401 || r.status === 403 || (r.status === 409 && r.code === "conflict")) c.end("closed");
        else this.wake(c, "check", await this.timerFail(c.ns, "check", r.retryAfter), () => this.kick());
        break;
      }
      await this.timerOk(c.ns, "check");
      const missing = new Set(Array.isArray((r.body as { missing?: unknown }).missing) ? ((r.body as { missing: string[] }).missing) : []);
      // (held as other bytes than these: never "have", so no op naming that address is sent; this connection halts)
      const conflicts = Array.isArray((r.body as { conflicts?: unknown }).conflicts) ? (r.body as { conflicts: { sha256?: unknown }[] }).conflicts : [];
      if (conflicts.length) {
        await this.blobConflict(c);
        break;
      }
      for (const b of page) (missing.has(b.address) ? c.missing : c.have).add(b.address);
    }
    // (uploads: those missing, in the records' order, at most CLIENT.uploadsAtOnce at once)
    const todo: OutboxRecord[] = [];
    const queued = new Set<string>();
    for (const r of files) {
      const sha = r.op.sha256!;
      if (c.missing.has(sha) && !queued.has(sha)) {
        queued.add(sha);
        todo.push(r);
      }
    }
    let stop = false;
    const one = async (r: OutboxRecord) => {
      const sha = r.op.sha256!;
      const out = await this.upload(c, r);
      if (out === "wait") stop = true;
      else {
        c.missing.delete(sha);
        (out === "have" ? c.have : out === "gone" ? c.gone : c.final).add(sha);
      }
    };
    let at = 0;
    const lanes = Array.from({ length: Math.min(CLIENT.uploadsAtOnce, todo.length) }, async () => {
      while (!stop && at < todo.length && this.conn === c) await one(todo[at++]);
    });
    await Promise.all(lanes);
    let n = 0;
    for (const r of recs) {
      if (r.op.kind === "file" && r.op.sha256 !== undefined && !known(r.op.sha256)) break;
      n++;
    }
    return n;
  }

  /**
   * (e2e PR 3b-2) blobsFor for an end-to-end client: each data file's blob goes up sealed, at the address its kept
   * sealed op names, under that op's epoch (rules 1-2 of the plan); a file's plaintext SHA-256 is never asked about
   * or sent. No check first: the frame's own SHA-256 is known only once the file is read and sealed, and the PUT
   * answers "have" for bytes already held. Returns how many of `recs`, from the first, may be sent.
   */
  private async sealedBlobsFor(c: Conn, recs: OutboxRecord[]): Promise<number> {
    const kept = await c.ob.sealed(recs.map((r) => r.dseq));
    const at = (r: OutboxRecord): { address: string; epoch: number } | null => {
      const s = kept.get(r.dseq);
      return s && s.adds.length === 1 && A1.test(s.adds[0]) && Number.isSafeInteger(s.epoch) ? { address: s.adds[0], epoch: s.epoch! } : null;
    };
    const isFile = (r: OutboxRecord) => r.op.op !== "release" && r.op.kind === "file" && r.op.sha256 !== undefined;
    const known = (a: string) => c.have.has(a) || c.final.has(a) || c.gone.has(a);
    let n = 0;
    for (const r of recs) {
      if (!isFile(r)) { n++; continue; }
      const where = at(r);
      // (a file op sealed without its address and epoch: never sent from here as anything else)
      if (!where) throw new Error("sync: a sealed file op without its blob's address");
      if (!known(where.address)) {
        const out = await this.upload(c, r, where);
        if (out === "wait") break;
        (out === "have" ? c.have : out === "gone" ? c.gone : c.final).add(where.address);
      }
      if (this.conn !== c) break;
      n++;
    }
    return n;
  }

  /** One data file's bytes uploaded: "have" (the server holds them), "gone" (this device no longer has them),
   * "final" (the server will never take them: too large, or not these bytes), or "wait" (not now). `sealed`: an
   * end-to-end client's, the blob sealed under that epoch and sent at that address (e2e PR 3b-2). */
  private async upload(c: Conn, r: OutboxRecord, sealed?: { address: string; epoch: number }): Promise<"have" | "gone" | "final" | "wait"> {
    const size = r.op.size ?? 0;
    if (size > CLIENT.maxPut) return "final";
    // (a sealed file's frame is a little larger than the file: one over the largest PUT stays here, said by the server's
    // answer to its op, never sent in pieces (plan rule 7))
    if (sealed && this.opts.e2e!.kit.sealedSize(size) > CLIENT.maxPut) return "final";
    if (!c.writable) return "wait";
    // (a storage_full pause with an end: over once it has passed, durably; else woken at its end, CORR-PR58-2)
    if (this.paused?.until !== undefined && this.paused.until <= this.clock.now()) {
      this.paused = null;
      await this.metaPut(key(c.ns, "paused"), undefined);
    }
    if (this.paused) {
      if (this.paused.until !== undefined) this.wake(c, "unpause", this.paused.until, () => this.unpause(c));
      return "wait";
    }
    if (this.left(c.ns, "upload") > 0) {
      this.wake(c, "upload", this.clock.now() + this.left(c.ns, "upload"), () => this.kick());
      return "wait";
    }
    // (bytes found before not to be what their record says: never read again, LIMIT-PR58-2)
    if (await this.mismatched(c.ns, r.dseq)) return "gone";
    // (the reservation first, before any bytes are read, held until the request is done: L2.  It is the stored
    // size × COPIES: every writer of fileBytes and versionBytes stores a value in the same transaction as metadata
    // made from that value's own length, so they agree (api.ts: write, create, adopt's move, the migrator's move,
    // putVersion).  IndexedDB gives no value's length without reading it whole, so a value changed outside the
    // workspace's own verbs is found only by reading it: as the migrator's rule has it (the hardening review), that costs one
    // read past the reservation, once.  Here reads go one at a time, so at most one such value is held at once,
    // and the first found marks this workspace's stored bytes untrusted, durably: every upload's read after that
    // takes the largest reservation, LEGACY_MAX × COPIES, which has the page's reservation to itself.  So in a
    // workspace's whole life at most one value is ever held beyond what its reader reserved (LIMIT-PR58-2))
    let wide = await this.untrusted();
    for (;;) {
      const need = (wide ? Math.max(size, LEGACY_MAX) : size) * (sealed ? SEALED_COPIES : COPIES);
      const token = await reserve(need);
      try {
        if (this.conn !== c) return "wait";
        if (token.n < need) throw new Error("sync: a reservation that doesn't cover an upload");
        // (the flag checked again where reads go one at a time: one found meanwhile by another upload's read means
        // this one is read under the largest reservation, not the one it took before)
        const bytes = await this.oneRead(async () => {
          if (!wide && (await this.untrusted())) return "widen" as const;
          // (a narrow read is announced durably first: one that never ends (the page killed while it held the
          // value) leaves this mark, and the next start then reads wide, the hardening review's third round)
          if (!wide) await this.metaPut(READING, { ns: c.ns, dseq: r.dseq });
          return bytesFor(this.w, r, token, { mismatch: mismatchKey(c.ns, r.dseq), untrusted: UNTRUSTED, reading: READING, ns: c.ns, dseq: r.dseq });
        });
        if (bytes === "widen") {
          wide = true;
          continue;
        }
        if (wide) this.stats.wideReads++;
        if (bytes === "mismatch" || bytes === "length") {
          // (not this device's bytes for that record: sent all the same, as bytes gone are, and the server decides
          // (C1); the file's present state goes as its own write after, by the pending summary's successor path)
          this.stats.mismatches++;
          await this.noteMismatch(c, r.dseq);
          return "gone";
        }
        if (!bytes) return "gone";
        if (bytes.length !== size || bytes.length > CLIENT.maxPut) return "gone";
        // (the connection still the one these bytes are for: never sent under another lease, CORR-PR58-1)
        if (this.conn !== c) return "wait";
        // (sealed: the frame under the op's own epoch, which must give the address the op names; then it, never the file.
        // An address goes into the path as it is, never percent-encoded: the server's routes match the raw path, so
        // "a1%3A…" would be no address there (a 404))
        let path = `/api/sync/v1/blob/${r.op.sha256}`, body: Uint8Array = bytes, ct = r.op.sha256!;
        if (sealed) {
          const keys = await this.opts.e2e!.keys.epochKeys(sealed.epoch);
          if (!keys) throw new Error("sync: this device doesn't hold the keys of the epoch a file was sealed under");
          const f = await this.opts.e2e!.kit.sealFile(keys, shaBytes(r.op.sha256!), bytes);
          bytes.fill(0);
          if (f.address !== sealed.address) throw new Error("sync: a sealed file's address isn't the one its op names");
          path = `/api/sync/v1/blob/${f.address}`;
          body = f.body;
          ct = f.ctSha256;
        }
        if (this.conn !== c) return "wait";
        this.stats.puts++;
        this.stats.putsAtOnce++;
        this.stats.maxPutsAtOnce = Math.max(this.stats.maxPutsAtOnce, this.stats.putsAtOnce);
        let res;
        try {
          res = await this.http("PUT", path, body, { ...this.binding(c), "x-sb-ct-sha256": ct });
        } finally {
          this.stats.putsAtOnce--;
        }
        // (an answer for a connection that is no longer the current one changes nothing: no pause, timer, status or
        // wake-up of the next one, whatever it says, the correctness review's narrowed CORR-PR58-1)
        if (this.conn !== c) return "wait";
        if (res.ok) {
          await this.timerOk(c.ns, "upload");
          return "have";
        }
        if (res.status === 413) return "final";
        // (not taken as it came: sent again later, and after REFUSED_PUTS times the file is said not to have been sent)
        if (res.status === 400) {
          const at = path, n = (this.badPuts.get(at) ?? 0) + 1;
          if (n < REFUSED_PUTS) {
            this.badPuts.set(at, n);
            this.wake(c, "upload", await this.timerFail(c.ns, "upload", res.retryAfter), () => this.kick());
            return "wait";
          }
          this.badPuts.delete(at);
          return "gone";
        }
        if (res.status === 507) {
          this.paused = { why: "storage_full", at: this.clock.now(), generation: c.generation, state: "active", ...(res.retryAfter !== undefined ? { until: this.clock.now() + res.retryAfter } : {}) };
          await this.metaPut(key(c.ns, "paused"), this.paused);
          if (this.paused.until) this.wake(c, "unpause", this.paused.until, () => this.unpause(c));
          return "wait";
        }
        if (res.status === 409 && (res.code === "readonly" || res.code === "deleting")) {
          c.writable = false;
          this.say({ state: "paused", ns: c.ns, reason: res.code === "readonly" ? "read-only" : "deleting" });
          return "wait";
        }
        // (other bytes held at this address: never "have"; this connection halts, and nothing naming it is sent)
        if (res.status === 409 && res.code === "conflict" && (res.body as { held?: unknown })?.held !== undefined) {
          await this.blobConflict(c);
          return "wait";
        }
        if (res.status === 401 || res.status === 403 || (res.status === 409 && res.code === "conflict")) {
          c.end("closed");
          return "wait";
        }
        this.wake(c, "upload", await this.timerFail(c.ns, "upload", res.retryAfter), () => this.kick());
        return "wait";
      } finally {
        token();
      }
    }
  }

  // (records whose bytes weren't what they say: one durable mark each, `sync:<ns>:mismatch:<dseq>`, so each is read
  // at most once however long it stays undecided; the marks of records already decided (below the outbox's lowest
  // dseq) are deleted as new ones are made, so they number at most the outbox's records)
  private async mismatched(ns: string, dseq: number): Promise<boolean> {
    return (await this.metaGet(mismatchKey(ns, dseq))) !== undefined;
  }
  private async noteMismatch(c: Conn, dseq: number) {
    const low = (await c.ob.records(1, 1))[0]?.dseq ?? dseq;
    await inTx(this.w.ws, META, "readwrite", async (tx) => {
      const meta = tx.objectStore(META);
      await underLease(meta, c.ns, c.ob.lease.gen);
      meta.put(1, mismatchKey(c.ns, dseq));
      if (low > 1) meta.delete(IDBKeyRange.bound(mismatchKey(c.ns, 0), mismatchKey(c.ns, low), false, true));
    });
  }
  /** Whether the stored bytes are untrusted: one was found another length than its metadata, or a narrow read was
   * cut short (its mark left: it may have held such a value), which is made durable here. */
  private async untrusted(): Promise<boolean> {
    return inTx(this.w.ws, META, "readwrite", async (tx) => {
      const meta = tx.objectStore(META);
      if ((await req(meta.get(UNTRUSTED))) !== undefined) return true;
      // (while this page reads, the mark is its own read's, not one cut short)
      if (this.stats.readsAtOnce > 0) return false;
      const cut = await req(meta.get(READING));
      if (cut === undefined) return false;
      meta.put({ cut }, UNTRUSTED);
      meta.delete(READING);
      return true;
    });
  }
  /** `f`, the only upload read running: bytes read one value at a time (LIMIT-PR58-2). */
  private reading: Promise<unknown> = Promise.resolve();
  private oneRead<T>(f: () => Promise<T>): Promise<T> {
    const run = this.reading.then(async () => {
      this.stats.readsAtOnce++;
      this.stats.maxReadsAtOnce = Math.max(this.stats.maxReadsAtOnce, this.stats.readsAtOnce);
      try {
        return await f();
      } finally {
        this.stats.readsAtOnce--;
      }
    });
    this.reading = run.catch(() => {});
    return run;
  }

  private async unpause(c: Conn) {
    if (!this.paused?.until || this.paused.until > this.clock.now()) return;
    this.paused = null;
    await this.metaPut(key(c.ns, "paused"), undefined);
    this.kick();
  }

  // ---- downloads (C5, L1, L2, D9: sync-fetch.ts)

  /** What waited for room before this isn't waiting any more: the person asked to go on (resume). */
  private roomSince = 0;
  /** The fetch queue run: lanes of at most CLIENT.downloadsAtOnce, each item reserved first.  Asked for while it runs, it
   * runs once more after (#22869): the run going on may be a connection's that has ended, or end at another file's
   * failure, and then nothing else would start the queue for the files it left. */
  private fetchKick(c: Conn) {
    if (!this.opts.onIndex || this.conn !== c) return;
    if (this.fetching) {
      this.fetchAgain = true;
      return;
    }
    this.fetching = true;
    this.fetchAgain = false;
    void (async () => {
      let broke = false;
      try {
        await this.fetchQueue(c);
      } catch (e) {
        broke = true;
        if (!(e instanceof Fenced)) console.warn("sync: downloads:", e);
      } finally {
        this.fetching = false;
        // (whatever ended the run: what waits for room has its own time, but never one before the downloads' own wait or
        // pause ends, nor at once after a run that threw: nothing would be asked for, over and over)
        if (this.conn === c && this.w.noRooms.size) {
          const next = Math.min(...[...this.w.noRooms.values()].map((x) => x.next));
          this.wake(c, "fetchRoom", Math.max(next, this.wakes.get("fetch")?.at ?? 0, this.wakes.get("fetchPause")?.at ?? 0, broke ? this.clock.now() + CLIENT.roomMs : 0), () => this.fetchKick(c));
        } else if (this.conn === c) this.unwake("fetchRoom");
        if (this.fetchAgain && this.conn && !this.stopped) this.fetchKick(this.conn);
      }
    })();
  }

  private async fetchQueue(c: Conn) {
    for (;;) {
      if (this.conn !== c || this.stopped) return;
      // (the daily read budget spent: the whole queue paused, durably, until its end (L1))
      const pause = await this.metaGet<{ until: number }>(pauseKey(c.ns));
      if (pause && pause.until > this.clock.now()) return this.wake(c, "fetchPause", pause.until, () => this.fetchKick(c));
      if (pause) await this.metaPut(pauseKey(c.ns), undefined);
      const left = this.left(c.ns, "fetch");
      if (left > 0) return this.wake(c, "fetch", this.clock.now() + left, () => this.fetchKick(c));
      const items = await queued(this.w, c.ns, CLIENT.downloadsAtOnce * 4, this.w.noRooms, this.clock.now(), this.roomSince);
      if (!items.length) return;
      let at = 0, stop = false, fenced: Fenced | undefined;
      const lanes = Array.from({ length: Math.min(CLIENT.downloadsAtOnce, items.length) }, async () => {
        while (!stop && at < items.length && this.conn === c) {
          const it = items[at++];
          try {
            if ((await this.fetchOne(c, it)) === "wait") stop = true;
          } catch (e) {
            if (e instanceof NoRoom) {
              // (it waits by itself, said on its row; the others go on.  Each time twice as long, up to two hours: the browser
              // may say there is room, and one be downloaded only to find none)
              const n = Math.min(it.room ?? 0, 7), room = { n: n + 1, next: this.clock.now() + CLIENT.roomMs * 2 ** n };
              const why = "there is no room in this browser for both versions; it goes on once there is";
              this.w.noRooms.set(it.fid, { sha256: it.sha256, rev: it.rev, ...room, note: { why, at: Date.now(), room } });
              this.stats.noRoom++;
              await noteFetchFailed(this.w, c.ns, it, why, room).catch(() => {});
              continue;
            }
            // (a file that couldn't be stored fails as one that couldn't be read does: tried again under the timer.  Kept
            // in its lane: a run ends when every lane has, so two runs never add up to more lanes than the limit)
            stop = true;
            if (e instanceof Fenced) fenced = e;
            else {
              console.warn("sync: a download:", e);
              await this.fetchFail(c, it, undefined, "the download couldn't be stored in this browser").catch((x) => console.warn("sync: a download:", x));
            }
          }
        }
      });
      await Promise.all(lanes);
      if (fenced) throw fenced;
      if (stop) return;
    }
  }

  /** One item: "done" (installed, stale, or set apart for good), or "wait" (a timer or pause set; the queue stops). */
  private async fetchOne(c: Conn, it: FetchItem): Promise<"done" | "wait"> {
    // (D9: the size checked before any reservation or request: a non-negative safe integer, at most the workspace's
    // file limit and the largest PUT (nothing larger is ever uploaded); then size × COPIES, at most 190 MiB)
    const cap = Math.min(this.w.limits.maxFileBytes, CLIENT.maxPut);
    if (!Number.isSafeInteger(it.size) || it.size < 0 || it.size > cap) {
      await finalize(this.w, c.ns, it, "too large to sync");
      return "done";
    }
    // (e2e PR 3b-2: an end-to-end client downloads a file only from the address a verified op gave it, under that op's
    // epoch, and only as a sealed frame of exactly the file's sealed size; with no such address it is set apart, never
    // fetched by its plaintext SHA-256)
    let sealed: { address: string; epoch: number } | null = null;
    if (this.opts.e2e) {
      // (a build before this one kept them under the namespace alone)
      const kept = (at: string) => this.metaGet<{ address?: unknown; epoch?: unknown }>(addrKey(at, it.sha256));
      const find = async () => (await kept(genPrefix(c.ns, (await this.metaGet<number>(genKey(c.ns))) ?? 0))) ?? (await kept(c.ns));
      let at = await find();
      // (an address not here yet, while a rebuild is under way or the log isn't read to its end: a page that came during the
      // rebuild is in the index it replaced, and is read again after it.  Asked for again at the log's end)
      if (!at) {
        const rebuild = await this.metaGet(rebuildKey(c.ns));
        if (rebuild || c.rebuilding || c.discover || this.unread(c) || this.cursor < c.target) {
          c.fetchAtEnd = true;
          return "wait";
        }
        // (all read: it may have come between that look and this one)
        at = await find();
      }
      if (!at || typeof at.address !== "string" || !A1.test(at.address) || !Number.isSafeInteger(at.epoch)) {
        // (`at` there, and not one a verified op gives: set apart all the same)
        await finalize(this.w, c.ns, it, AWAY, at ? [] : [addrKey(genPrefix(c.ns, (await this.metaGet<number>(genKey(c.ns))) ?? 0), it.sha256), addrKey(c.ns, it.sha256)]);
        return "done";
      }
      sealed = { address: at.address, epoch: at.epoch as number };
    }
    const wire = sealed ? this.opts.e2e!.kit.sealedSize(it.size) : it.size;
    if (wire > CLIENT.maxPut) {
      await finalize(this.w, c.ns, it, "too large to sync");
      return "done";
    }
    // (and what this device has of it, which is read to be kept as a version before it is replaced)
    const need = (sealed ? wire * SEALED_COPIES : it.size * COPIES) + (it.had ?? 0) * COPIES;
    const token = await reserve(need);
    try {
      if (this.conn !== c) return "wait";
      if (token.n < need) throw new Error("sync: a reservation that doesn't cover a download");
      if (it.room) {
        await makeRoom(this.w, c.ns, it);
        if (this.conn !== c) return "wait";
      }
      this.stats.fetches++;
      this.stats.fetchesAtOnce++;
      this.stats.maxFetchesAtOnce = Math.max(this.stats.maxFetchesAtOnce, this.stats.fetchesAtOnce);
      let res: Response;
      const cached = it.url && it.exp !== undefined && it.exp - this.clock.now() > CLIENT.urlMarginMs;
      try {
        if (cached) res = await this.fetch(it.url!, { credentials: "omit" });
        else {
          // (asking for a URL debits the read budget: the 303 followed to the signed URL, which is kept (L1))
          this.stats.urls++;
          // (no binding headers: the server's GET reads none (it answers by the session alone), and the 303 takes a
          // request's headers across to the files origin, whose CORS allows none of them: every download failed there,
          // William's "on another device", Nov 1 2026)
          // (the address as it is in the path, never percent-encoded: the routes match the raw path)
          const path = `/api/sync/v1/blob/${sealed ? sealed.address : it.sha256}`;
          this.guard("GET", path);
          res = await this.fetch(this.origin + path, { credentials: "same-origin", redirect: "follow" });
          if (res.redirected && res.url) {
            const exp = Number(new URL(res.url).searchParams.get("exp"));
            // (a browser too full to keep it: asked for anew next time)
            if (Number.isSafeInteger(exp)) await keepUrl(this.w, c.ns, it, res.url, exp).catch(() => {});
          }
        }
      } catch {
        return this.fetchFail(c, it, undefined, "the download didn't go through (the network, or the files server refused it)");
      } finally {
        this.stats.fetchesAtOnce--;
      }
      if (this.conn !== c) return "wait";
      if (!res.ok) {
        const fromSite = !cached && !res.redirected;
        let body: { error?: unknown; retry_after?: unknown } = {};
        try { body = await res.json(); } catch {}
        const h = res.headers.get("retry-after");
        const ra = isNat(body.retry_after) ? body.retry_after : h && /^\d{1,7}$/.test(h) ? Number(h) * 1000 : undefined;
        // (the URL's request refused for the budget: the whole queue paused, durably (L1))
        if (fromSite && (res.status === 429 || body.error === "rate")) {
          const was = await this.metaGet<{ until: number }>(pauseKey(c.ns));
          const until = Math.max(was?.until ?? 0, this.clock.now() + (ra ?? CLIENT.budgetPauseMs));
          await this.metaPut(pauseKey(c.ns), { until });
          this.wake(c, "fetchPause", until, () => this.fetchKick(c));
          return "wait";
        }
        if (fromSite && (res.status === 401 || (res.status === 409 && body.error === "conflict"))) {
          c.end("closed");
          return "wait";
        }
        // (a signed URL refused (expired, or not valid): dropped, a fresh one asked for next time)
        if (!fromSite && res.status === 403) await keepUrl(this.w, c.ns, it, undefined, undefined);
        return this.fetchFail(c, it, ra, `the ${fromSite ? "site" : "files server"} answered ${res.status}`);
      }
      // (D9: the length declared canonically and equal to the size, before the body is read)
      const cl = res.headers.get("content-length");
      if (cl === null || !CANONICAL_LENGTH.test(cl) || Number(cl) !== wire) {
        try { await res.body?.cancel(); } catch {}
        return this.fetchFail(c, it, undefined, "the download wasn't the file's size");
      }
      const got = await this.readCapped(res, wire);
      if (!got) return this.fetchFail(c, it, undefined, "the download was cut short or too long");
      let bytes = got;
      if (sealed) {
        const keys = await this.opts.e2e!.keys.epochKeys(sealed.epoch);
        if (!keys) return this.fetchFail(c, it, undefined, "this device doesn't hold the keys this file was encrypted under");
        try {
          bytes = await this.opts.e2e!.kit.openFile(keys, shaBytes(it.sha256), sealed.address, got, { maxPlaintext: cap, maxCompressed: cap, maxRatio: 1 });
        } catch {
          return this.fetchFail(c, it, undefined, "the encrypted download didn't open as the file");
        }
      }
      const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)));
      if (sha !== it.sha256) return this.fetchFail(c, it, undefined, "the bytes downloaded weren't the file's");
      const out = await install(this.w, c.ns, it, bytes);
      // (there is room again: the others that wait for it, now)
      if (this.w.noRooms.delete(it.fid) || it.room) for (const x of this.w.noRooms.values()) x.next = 0;
      if (out === "installed") this.stats.installed++;
      else this.stats.stale++;
      await this.fetchOk(c.ns);
      return "done";
    } finally {
      token();
    }
  }

  /** A body read into one buffer of `size` bytes through a counting reader: null if it is longer (aborted at the
   * first byte past it) or shorter. */
  private async readCapped(res: Response, size: number): Promise<Uint8Array | null> {
    const out = new Uint8Array(size);
    if (!res.body) return size === 0 ? out : null;
    const r = res.body.getReader();
    let n = 0;
    try {
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        if (n + value.byteLength > size) {
          await r.cancel();
          return null;
        }
        out.set(value, n);
        n += value.byteLength;
      }
    } catch {
      return null;
    }
    return n === size ? out : null;
  }

  /** A download done: the retry timer ended, unless a failure beside it set one that is still to come (nothing is asked
   * for while one runs, so it is of this run): that wait stands, its next one starting over from the first step. */
  private async fetchOk(ns: string) {
    const t = ns === this.timerNs ? this.timers.get("fetch") : undefined;
    if (!t || t.at <= this.clock.now()) return this.timerOk(ns, "fetch");
    if (t.n === 1) return;
    const first = { ...t, n: 1 };
    this.timers.set("fetch", first);
    if (ns !== "-") await this.metaPut(key(ns, "retry:fetch"), first);
  }

  private async fetchFail(c: Conn, it: FetchItem, ra?: number, why?: string): Promise<"wait"> {
    this.stats.fetchFailed++;
    // (said on the file's row, B5: never "on another device" in silence while its downloads fail)
    if (why) await noteFetchFailed(this.w, c.ns, it, why).catch(() => {});
    // (the wait set also where the browser is too full to keep it)
    const at = await this.timerFail(c.ns, "fetch", ra).catch(() => this.timers.get("fetch")?.at ?? this.clock.now() + CLIENT.roomMs);
    this.wake(c, "fetch", at, () => this.fetchKick(c));
    return "wait";
  }

  // ---- the rebuild (D6; sync-rebuild.ts), driven here

  /** The rebuild's driver: its phases in order, from their durable positions, each page its own transaction with a
   * yield between; `log` reads pages through the usual pacing; `announce` waits for its ack. */
  private rebuildRun(c: Conn) {
    if (c.rebuildRunning || this.conn !== c) return;
    c.rebuildRunning = true;
    void (async () => {
      try {
        await this.rebuildPhases(c);
      } catch (e) {
        if (e instanceof Fenced) c.end("fenced");
        else {
          console.warn("sync: rebuild", e);
          this.stats.rebuildError = String((e as Error)?.stack ?? e).slice(0, 500);
          c.end("closed");
        }
      } finally {
        c.rebuildRunning = false;
      }
    })();
  }

  private async rebuildPhases(c: Conn) {
    const yieldNow = () => new Promise<void>((ok) => setTimeout(ok, 0));
    const gone = () => this.conn !== c || this.stopped;
    // (a live page being applied as it begins ends first: it moves the cursor and what is kept of the live index)
    await this.inChain(c, async () => {});
    // (its announce answered meanwhile: done)
    if (!c.rebuilding) return;
    // (sealed: what was sent before it is answered first, so the log it reads back has all this device was given a seq for,
    // and its envelope chain can go on from there (`done`))
    if (this.opts.e2e) while (!gone() && [...c.pending.values()].some((x) => x.kind === "ops")) await new Promise((ok) => setTimeout(ok, 20));
    for (;;) {
      // (halted while reading the log: an op of it doesn't verify)
      if (gone() || !c.rebuilding) return;
      let p = await passOf(this.w, c.ns);
      if (!p) {
        // (D11: a large move's rewrite and its view's replay finished first: `stage` waits for them (r4 §4, N6);
        // and a local large move's rewrite (its own driver, at most its 300 s))
        if (!(await this.largeWork(c))) return;
        for (;;) {
          const rw = await rewriting(this.w.ws);
          if (!rw || rw.kind !== "local" || rw.stuck || this.conn !== c) break;
          await new Promise((ok) => setTimeout(ok, 500));
        }
        while (await cleanStep(this.w, c.ns)) await yieldNow();
        // (`stage` records what this connection's welcome said)
        if (gone()) return;
        const r = await stage(this.w, c.ns, c.serverNext ?? 1, c.ob.lease.gen);
        if (r === "clean") continue;
        if (r === "none") {
          c.rebuilding = false;
          c.halted = undefined;
          c.resync = true;
          // (the pages that came meanwhile were left)
          this.onChain(c, () => this.pull(c));
          this.kick();
          return;
        }
        if (r === "halt") {
          c.halted = "stuck";
          this.showWaiting(c, (await c.ob.status()).count);
          return;
        }
        p = r;
        this.stats.rebuildPasses++;
      }
      this.stats.rebuildPhase = p.phase;
      if (REBUILD.before) await REBUILD.before(p.phase, c.ns);
      if (gone()) return;
      if (p.phase === "log") {
        // (the server's log from the pass's own cursor, through the usual pacing, every page to its end (discover))
        // (between two messages, as its pages move the cursor too; asked to run again meanwhile (each kick asks), it only
        // goes on; its last page read meanwhile, on to the next phase)
        if (await this.inChain(c, async () => {
          const q = await passOf(this.w, c.ns);
          if (q?.phase !== "log") return false;
          if (c.logMode !== q.gen) {
            const at = await passCursor(this.w, c.ns);
            if (this.conn !== c) return false;
            this.cursor = at;
            c.logMode = q.gen;
            c.discover = true;
          }
          this.pull(c);
          return true;
        })) return;
        continue;
      }
      if (p.phase === "capture") {
        while (!gone() && !(await captureStep(this.w, c.ns, p.gen, c.ob.lease.gen))) await yieldNow();
        continue;
      }
      if (p.phase === "done") {
        const r = await done(this.w, c.ns, p.gen, c.ob.lease.gen);
        if (r === "committed") this.stats.rebuildDoneAt = this.clock.now();
        // (an entries record pending (a local large move): waited for, then the compare-and-swap again (D11 r4 §4))
        if (r === "wait") await new Promise((ok) => setTimeout(ok, 500));
        continue;
      }
      if (p.phase === "view") {
        for (;;) {
          if (REBUILD.before) await REBUILD.before("view-page", c.ns);
          if (gone()) return;
          const v = await viewStep(this.w, c.ns, p.gen, c.ob.lease.gen);
          this.w.tell({ ops: v.ops });
          if (v.done) break;
          await yieldNow();
        }
        continue;
      }
      if (p.phase === "retire") {
        for (;;) {
          if (REBUILD.before) await REBUILD.before("retire-page", c.ns);
          if (gone()) return;
          if (await retireStep(this.w, c.ns, p.gen, c.ob.lease.gen)) break;
          await yieldNow();
        }
        continue;
      }
      if (p.phase === "announce") {
        // (recorded before it is sent (retire's last page); nothing else is sent on this connection until it is answered)
        const left = this.left(c.ns, "rebuilt");
        if (left > 0) return this.wake(c, "rebuilt", this.clock.now() + left, () => this.rebuildRun(c));
        if ([...c.pending.values()].some((x) => x.kind === "rebuilt")) return;
        this.ask(c, { t: "rebuilt", through: p.through! }, { kind: "rebuilt", gen: p.gen });
        return;
      }
    }
  }

  /** A log page of the rebuild: this device's echoes matched and staged; the ops reduced into the staging index with
   * the pass's cursor; the log's end moves the pass on to `capture`. */
  private async logPage(c: Conn, raw: Record<string, unknown>[], more: boolean) {
    const p = await passOf(this.w, c.ns);
    if (p?.phase !== "log" || p.gen !== c.logMode) {
      // (its last page was still being read on a connection before this one: on to the next phase; or this page is
      // another pass's: this one reads the log from its own start)
      c.logMode = undefined;
      c.discover = false;
      return this.rebuildRun(c);
    }
    const ops: IndexOp[] = [];
    let last = this.cursor;
    for (const o of raw) {
      if (!o || typeof o !== "object" || !isNat(o.seq) || o.seq <= last || typeof o.device !== "string" || !isNat(o.dseq)) return c.end("closed");
      last = o.seq;
      ops.push(o as unknown as IndexOp);
    }
    c.pages++;
    this.stats.pages++;
    // (sealed: every op verified and opened from the log's start, by the pass's own state, as the pull does by its own; one
    // that doesn't verify halts here as there, nothing of its page kept and the live index as it was)
    const sealed = this.opts.e2e ? ops.length > 0 : ops.some(sealedRow);
    if (sealed && !this.opts.e2e) {
      c.halted = "sealed-unverified";
      c.logMode = undefined;
      c.rebuilding = false;
      this.showWaiting(c, (await c.ob.status()).count);
      return;
    }
    const before = this.opts.e2e ? await this.metaGet<SealMod.PullState>(passSealedKey(c.ns)) : undefined;
    const v = sealed ? await this.verified(c, ops, before) : undefined;
    if (v === null) return;
    // (and the log must still be the one this device knows: one that lost some of it, or has something else in its place, each
    // op verifying after the one before it, would put older contents over newer ones.  Halted at its page, nothing of it
    // kept, so it is asked again on the next connection, and after a reload)
    if (this.opts.e2e) {
      const broken = logBroken({
        had: await this.metaGet<Verified>(sealedPullKey(c.ns)), prev: await c.ob.sealedLast(), device: this.w.device,
        before, after: v ? v.state : before, states: v?.states ?? new Map(), last, head: c.head ?? 0, ended: !more,
      });
      if (broken) return this.sealedHalt(c, broken, true);
    }
    const mine = ops.filter((o) => o.device === this.w.device);
    if (mine.length) {
      const lo = mine[0].dseq, hi = mine[mine.length - 1].dseq;
      const recs = new Map((await c.ob.records(lo, Math.max(1, hi - lo + 1))).map((r) => [r.dseq, r]));
      const kept = sealed ? await c.ob.sealed(mine.filter(sealedRow).map((o) => o.dseq)) : undefined;
      const staged: { dseq: number; seq: number }[] = [];
      for (const o of mine) {
        const r = recs.get(o.dseq);
        if (!r) continue;
        // (a sealed one is its record's if it is the envelope this device kept for it, as in the pull)
        if (sealedRow(o)) {
          const s = kept!.get(o.dseq);
          if (s && (await this.envHash((o as unknown as { env: string }).env)) === s.envHash) staged.push({ dseq: o.dseq, seq: o.seq });
          continue;
        }
        // (a match confirms its record, at retire; another op at that dseq (a restored older copy, whose records there
        // aren't the server's) confirms nothing: the record is in the replaced prefix, its identity reissued (D6))
        if (sameOp(r.op, o as unknown as Record<string, unknown>)) staged.push({ dseq: o.dseq, seq: o.seq });
      }
      await stageEchoes(this.w, c.ns, p, staged, c.ob.lease.gen);
    }
    if (v) for (let i = 0; i < ops.length; i++) {
      const op = v.opened.get(ops[i].seq);
      if (op) ops[i] = { ...op, seq: ops[i].seq, device: ops[i].device, dseq: ops[i].dseq } as unknown as IndexOp;
    }
    const held: number[] = [];
    try {
      if (ops.length) await applyOps(this.w, c.ns, ops as unknown as SyncOp[], {
        after: this.cursor, lease: c.ob.lease.gen, still: readsLog(c.ns, p.gen), prefix: genPrefix(c.ns, p.gen), cursorAt: `sync:${c.ns}:pass:cursor`,
        // (a page of another device's deletions for good by itself, as the pull has it: what each deleted is judged as it was)
        over: true, end: (at) => emptiedEnd(ops as unknown as SyncOp[], at, this.w.device),
        // (sealed: the references, declarations and blob addresses of the pass's own generation, and how far it verified,
        // with its rows and its cursor; put in place with its index, or cleaned with it)
        onPage: async (tx: IDBTransaction, _changed: string[], gen: string, _large?: unknown, taken: SyncOp[] = [], outcomes: Outcome[] = []) => {
          await goneSince(tx, gen, this.w.device, taken, outcomes);
          await stageSkipped(tx.objectStore(META), c.ns, this.w.device, taken, outcomes);
          if (v) {
            await sealedPage(tx, gen, taken, outcomes, { sealed: v.states, docKeys: v.docKeys, stateAt: passSealedKey(c.ns) });
            taken.forEach((o, i) => { if (o.device === this.w.device && outcomes[i]?.holder !== undefined) held.push(o.dseq); });
            for (const [sha, at] of addressesOf(taken)) tx.objectStore(META).put(at, addrKey(gen, sha));
          }
        },
      });
      await stageHeld(this.w, c.ns, p, held, c.ob.lease.gen);
    } catch (e) {
      if (e instanceof ReleaseHalt) return this.sealedHalt(c, e.message);
      throw e;
    }
    if (this.conn !== c) return;
    this.cursor = last;
    if (!more) {
      c.logMode = undefined;
      c.discover = false;
      c.unread = undefined;
      await logDone(this.w, c.ns, p.gen, c.ob.lease.gen);
      this.rebuildRun(c);
      return;
    }
    this.pull(c);
  }

  /** The announce's ack: the floor recorded, and the flag cleared only if its counter is still the pass's n0. */
  private async rebuiltAck(c: Conn, gen: number, m: Record<string, unknown>) {
    const rb = (m.rebuilt && typeof m.rebuilt === "object" ? m.rebuilt : {}) as { floor?: unknown; count?: unknown };
    if (!isNat(rb.floor) || !isNat(rb.count)) return c.end("closed");
    await this.timerOk(c.ns, "rebuilt");
    if (REBUILD.before) await REBUILD.before("rebuilt-ack", c.ns, () => this.rebuildRun(c));
    // (a count still at the limit after an idempotent ack: halted, said; it can't follow a fresh reset)
    if (rb.count >= 10_000) {
      c.halted = "invalid";
      this.showWaiting(c, (await c.ob.status()).count);
      return;
    }
    const r = await rebuiltAcked(this.w, c.ns, gen, rb.floor, c.ob.lease.gen);
    this.stats.rebuildResumedAt = this.clock.now();
    if (r === "resumed") {
      c.rebuilding = false;
      if (this.opts.e2e) c.discover = true;
      c.halted = undefined;
      c.resync = true;
      c.next = undefined;
      // (what this rebuild's view couldn't place or take away: now, for no page need come.  A local large move under way: at
      // the end of the pull that follows, then)
      if (this.opts.onIndex) {
        await placeAgain(this.w, c.ns).catch((e) => { if ((e as { code?: string })?.code !== "busy") throw e; c.discover = true; });
        c.unplaced = await this.placesLeft(c.ns);
      }
      // (the index goes on from where the rebuild's own reading ended: a pass taken up again on this connection read none
      // of it here, the pages that came meanwhile were left, and the live index it replaced may have read further)
      const at = await cursorOf(this.w, c.ns), was = this.cursor;
      const state = this.opts.e2e ? await this.metaGet(sealedPullKey(c.ns)) : undefined;
      if (this.conn !== c) return;
      this.cursor = at;
      if (this.opts.e2e) {
        // (what it verified, with it; and the log read to its end once more: the releases to make again, a refresh asked
        // for meanwhile and the declarations it holds wait for that)
        this.pullState = state;
      }
      // (then it isn't all read until it is there again)
      if (was > at) {
        c.target = Math.max(c.target, was);
        c.unread = Math.max(c.unread ?? 0, was);
      }
      // (and a live page with more to come, before the rebuild: the rebuild read that too; what came since is the pull's)
      c.reading = false;
      this.pull(c);
      // (the view's debts, if any, replayed now: no page need arrive for them (D11 r4 §4))
      this.largeKick(c);
      // (nor for the bytes of what the rebuild's view placed)
      this.fetchKick(c);
      this.kick();
    } else this.rebuildRun(c);
  }

  /** Halted for good on this server: its refusal limit needs a reset it doesn't support.  Said; nothing is sent and
   * no rebuild runs until the obligation changes (another reason recorded) or the person deletes the synced data. */
  private async haltUnsupported(c: Conn) {
    c.rebuilding = false;
    c.halted = "reset-unsupported";
    this.stats.resetUnsupported++;
    const { count } = await c.ob.status();
    if (this.conn !== c) return;
    this.say({ state: "paused", ns: c.ns, waiting: count, reason: "this device's sync can't continue: the server can't reset its refused changes. Delete my synced data to start again" });
  }

  // ---- large moves (D11): driven in the connection's message chain, as the pages that wait for them are

  private texting = false;
  private textsAgain = false;
  /** (#22928) The texts of this device's that a conflict had no name for, made files: at each connection and after each page;
   * what can't be yet (this browser or the workspace is full), again later, each time twice as long, up to about two hours. */
  private textsKick(c: Conn, n = 0) {
    if (this.conn !== c || this.stopped) return;
    if (this.texting) { this.textsAgain = true; return; }
    this.texting = true;
    this.textsAgain = false;
    void makeNoCopies(this.w).catch((e) => { console.warn("sync: a conflict's text:", e); return true; }).then((left) => {
      this.texting = false;
      if (this.textsAgain && this.conn && !this.stopped) this.textsKick(this.conn);
      else if (left && this.conn === c) this.wake(c, "texts", this.clock.now() + CLIENT.textsMs * 2 ** Math.min(n, 7), () => this.textsKick(c, n + 1));
    });
  }
  /** This namespace's pending large-move work (its confirmed rewrite, its view's replay) run in the message chain. */
  private largeKick(c: Conn) {
    c.chain = c.chain.then(async () => {
      if (this.conn !== c) return;
      // (what it kept to be made again goes up now)
      if (await this.largeWork(c)) this.kick();
    }).catch((e) => console.warn("sync: a large move:", e));
  }
  /** The pending large-move work run to its end: true; stopped (stuck, failed, late), the pages held and said: false. */
  private async largeWork(c: Conn): Promise<boolean> {
    try {
      const gen = genPrefix(c.ns, (await this.metaGet<number>(`sync:${c.ns}:indexGen`)) ?? 0);
      await drainConfirmed(this.w, gen);
      await runReplay(this.w, c.ns);
      return true;
    } catch (e) {
      if (e instanceof ReplayHalted || e instanceof Halt) {
        c.largeHalt = e.message;
        this.showWaiting(c, (await c.ob.status()).count);
        return false;
      }
      throw e;
    }
  }

  // ---- the rebuild's obligation

  private async flagRebuild(ns: string, why: "refused" | "invalid" | "diverged", detail?: string) {
    // (the obligation, its counter incremented in the same transaction (D7 r2); a halt is never lowered to a refusal)
    await inTx(this.w.ws, META, "readwrite", async (tx) => { await obligate(tx.objectStore(META), ns, why, detail); });
  }
  /** The `sops` items for `batch`: each record's kept sealed form, sealed and kept now for those that have none (in
   * runs, each chained from the record before it), or null if a sealing couldn't be kept (an ack or a drop came
   * meanwhile: sealed again on the next run). */
  private async sealFor(c: Conn, batch: OutboxRecord[]): Promise<unknown[] | null> {
    const { keys, kit } = this.opts.e2e!;
    const have = await c.ob.sealed(batch.map((r) => r.dseq));
    for (let i = 0; i < batch.length; ) {
      if (have.has(batch[i].dseq)) {
        i++;
        continue;
      }
      let j = i;
      while (j < batch.length && !have.has(batch[j].dseq)) j++;
      const prev = await c.ob.chainAfter(batch[i].dseq - 1);
      const fresh = await kit.sealOps(keys, c.generation, this.w.device, batch.slice(i, j).map((r) => r.op), prev);
      if (!(await c.ob.keepSealed(fresh, prev))) return null;
      // (a declaration sealed under a head of another epoch than its own (the chain moved on after it was made): it goes
      // up, its dseq taken, and declares nothing anywhere; its declare is told now, "stale", and the provider mints again)
      if (batch.slice(i, j).some((r) => r.op.op === DOC_KEY_OP)) {
        const now = await keys.chain();
        for (let k = i; k < j; k++) {
          const r = batch[k], f = fresh[k - i];
          if (r.op.op === DOC_KEY_OP && now.epochAt(f.head) !== r.op.keyEpoch) this.dkFail((_ns, w) => w.dseq === r.dseq, "stale", "the chain began another epoch before the declaration went up");
        }
      }
      for (const s of fresh) have.set(s.dseq, s);
      i = j;
    }
    return batch.map((r) => kit.sopsItem(have.get(r.dseq)!));
  }

  /**
   * The index's references (e2e PR 5d), once the log has been read to its end. A release refusal first: against this
   * newer verified prefix, each refused release's pairs are either ended now by another device's release (a race: the
   * pairs still live and still eligible are sent again, at fresh dseqs) or not one of them is (the log isn't what this
   * device verified: it stops, said); a pair still live but no longer eligible stops it too. Otherwise, at most every
   * SWEEP.everyMs (jittered, backing off after a race) and with no release in flight: a sweep of the adds due.
   */
  private async releases(c: Conn) {
    if (SWEEP.hold) return;
    const refused = await c.ob.releaseRefused();
    const gen = genPrefix(c.ns, (await this.metaGet<number>(genKey(c.ns))) ?? 0);
    if (refused.length) {
      // (each refusal not yet checked: each pair ended by a release after the cursor it was sent at (another device's, a
      // race), or how it is held now, or "gone": not live, and not ended since; then refusalVerdict decides)
      // (those to be made again, a rebuild's or left over for want of room: how each is held now)
      const held = await inTx(this.w.ws, [META, "syncIndex"], "readonly", async (tx) => {
        const meta = tx.objectStore(META), store = idbStore(tx, gen);
        const out: string[][] = [];
        for (const r of refused) {
          const h: string[] = [];
          for (const p of r.pairs) {
            const row = await addRow(meta, gen, p);
            h.push(!r.checked && row?.rel !== undefined && row.rel > r.at ? "ended" : ((await heldAs(meta, store, gen, p)) ?? "gone"));
          }
          out.push(h);
        }
        return out;
      });
      const resends: ReleaseResend[] = [];
      for (let i = 0; i < refused.length; i++) {
        const r = refused[i], h = held[i];
        // (made again as the log is now: one another device has released since is done, never a halt)
        if (r.checked) {
          const still = r.pairs.filter((_, k) => h[k] === "orphan" || h[k] === "forgotten" || (r.person && h[k] === "history"));
          this.stats.releasesDropped += r.pairs.length - still.length;
          resends.push({ pairs: still, retried: r.retried, person: r.person, at: r.at });
          continue;
        }
        const v = refusalVerdict(h, r.pairs, r.person, r.retried);
        if ("halt" in v) return this.sealedHalt(c, v.halt);
        this.stats.releasesDropped += v.dropped;
        resends.push({ pairs: v.resend, retried: true, person: r.person, at: r.at });
      }
      // (its transaction failing (storage, a crash's abort) leaves every refusal as it was, for the next read of the log
      // to its end: never an error out of the pull)
      try {
        await c.ob.releaseChecked(resends, refused.length);
      } catch (e) {
        if (e instanceof Fenced) throw e;
        this.stats.releaseCheckFailures++;
        console.warn("sync: a release refusal's check couldn't be kept; it runs again:", e);
        return;
      } finally {
        this.stats.releaseChecks++;
      }
      c.sweepBackoff = Math.min((c.sweepBackoff ?? 1) * 2, SWEEP.maxBackoff);
      this.kick();
      return;
    }
    const now = this.clock.now();
    if (now < (c.sweepAt ?? 0) || (await c.ob.releaseOut())) return;
    c.sweepAt = now + SWEEP.everyMs * (c.sweepBackoff ?? 1) + Math.floor(Math.random() * SWEEP.jitterMs);
    const due = await inTx(this.w.ws, [META, "syncIndex"], "readwrite", (tx) => duePairs(tx.objectStore(META), idbStore(tx, gen), gen, now, REFS.page));
    if (!due.length) {
      c.sweepBackoff = 1;
      return;
    }
    if ((await c.ob.addReleases(due)) !== null) this.kick();
  }

  /** The server answers for another op than the one this device sealed: a rebuild, at once the first time, then after longer
   * and longer waits, and after OTHER_OP.most in a row (none of its answers right between them) once a day. */
  private async otherOp(c: Conn, detail: string) {
    const n = (this.timers.get("diverged")?.n ?? 0) + 1;
    await this.timerFail(c.ns, "diverged", n === 1 ? 0 : n >= OTHER_OP.most ? OTHER_OP.restMs : undefined);
    await this.diverged(c, detail);
  }
  /** Stopped as "diverged", and its rebuild, or its wait, begun: in drain(), so the sender is woken now, not at the next
   * change or connection (a page of the log is often read after the sender's last run). */
  private async diverged(c: Conn, detail: string) {
    await this.halt(c, "diverged", detail);
    this.kick();
  }
  private async halt(c: Conn, why: "invalid" | "diverged", detail: string) {
    c.halted = why;
    // (tests: between the halt, in memory, and its flag's write: the window a crash can fall in)
    if (REBUILD.before) await REBUILD.before("halt", c.ns);
    await this.flagRebuild(c.ns, why, detail);
    this.showWaiting(c, (await c.ob.status()).count);
  }

  // ---- timers (L3), persisted

  private async loadDurable(ns: string) {
    const all = await inTx(this.w.ws, META, "readonly", async (tx) => {
      const meta = tx.objectStore(META);
      const prefix = key(ns, "retry:");
      const keys = (await req(meta.getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿")))) as string[];
      const out: [string, Timer][] = [];
      for (const k of keys) out.push([k.slice(prefix.length), (await req(meta.get(k))) as Timer]);
      const paused = (await req(meta.get(key(ns, "paused")))) as Paused | undefined;
      return { out, paused };
    });
    this.timers = new Map(all.out.filter(([, t]) => t && isNat(t.n) && typeof t.at === "number"));
    this.timerNs = ns;
    this.paused = all.paused ?? null;
    if (this.paused?.until !== undefined && this.paused.until <= this.clock.now()) this.paused = null;
  }
  /** ms left on `kind`'s timer. */
  private left(ns: string, kind: Work): number {
    if (ns !== this.timerNs) return 0;
    const t = this.timers.get(kind);
    return t ? Math.max(0, t.at - this.clock.now()) : 0;
  }
  private async waitTimer(ns: string, kind: Work) {
    const ms = this.left(ns, kind);
    if (ms <= 0) return;
    if (kind !== "connect") return this.sleep(ms);
    // (the connection's wait: ended by its time, by stop(), or by the network coming back (netBack); whichever ends it
    // cancels its timer, so a wait woken early leaves nothing pending)
    await new Promise<void>((ok) => {
      const done = () => {
        this.netWaits.delete(done);
        this.cancels.delete(done);
        cancel();
        ok();
      };
      const cancel = this.clock.after(ms, done);
      this.netWaits.add(done);
      this.cancels.add(done);
    });
  }
  /** (P0 #3) The network is back, or the page shown again: the connection's own wait ended at once (its timer due
   * now, here and in meta) and woken.  Its step is kept: a try that fails again goes on doubling from where it was,
   * so a server that is down isn't asked again at 1 s each time a tab is shown (sync-docs' RW-1); a welcome clears it
   * (timerOk).  A timer the server set (retry_after: 429, 503, plan_unavailable or cocalc_unreachable) is kept: the server asked for that
   * wait. */
  private async netBack() {
    if (this.stopped) return;
    const t = this.timers.get("connect");
    if (!t || t.server || t.at <= this.clock.now()) return;
    const due = { ...t, at: this.clock.now() };
    this.timers.set("connect", due);
    // (written before the wait is woken: the connection about to start reads its timers from meta (loadDurable), and
    // must find this one, not the wait it replaces)
    if (this.timerNs !== "-") await this.metaPut(key(this.timerNs, "retry:connect"), due).catch(() => {});
    for (const done of [...this.netWaits]) done();
  }
  /** `kind` failed: its timer set (retry_after, else the next step of its backoff), persisted; returns when it ends. */
  private async timerFail(ns: string, kind: Work, retryAfter?: number): Promise<number> {
    const prev = ns === this.timerNs ? this.timers.get(kind) : undefined;
    const n = (prev?.n ?? 0) + 1;
    const { min, max, jitter, onlineMax } = CLIENT.backoff;
    // (the connection's own backoff, while the browser says it is online: no longer than onlineMax, P0 #3)
    const cap = kind === "connect" && (this.opts.net ?? browserNet).online() ? Math.min(max, onlineMax) : max;
    const base = Math.min(cap, min * 2 ** (n - 1));
    const ms = retryAfter !== undefined ? retryAfter : Math.round(base * (1 + (this.clock.random() * 2 - 1) * jitter));
    let t: Timer = { at: this.clock.now() + ms, n, ...(retryAfter !== undefined ? { server: true as const } : {}) };
    // (downloads run side by side: one's failure never shortens the wait the server asked another for)
    if (kind === "fetch" && prev?.server && prev.at > t.at) t = { at: prev.at, n, server: true };
    if (ns === this.timerNs) {
      this.timers.set(kind, t);
      if (ns !== "-") await this.metaPut(key(ns, "retry:" + kind), t);
    }
    return t.at;
  }
  private async timerOk(ns: string, kind: Work) {
    if (ns !== this.timerNs || !this.timers.has(kind)) return;
    this.timers.delete(kind);
    this.unwake(kind);
    if (ns !== "-") await this.metaPut(key(ns, "retry:" + kind), undefined);
  }
  /** `f` at `at`, as the one wake-up of `kind`: one already set for the same time is kept, one for another time
   * replaced, so however often it is asked for (an edit during a backoff asks each time), at most one is pending
   * per kind (LIMIT-PR58-1).  Ended with the connection, on success of its kind, and by stop(). */
  private wake(c: Conn, kind: string, at: number, f: () => void) {
    // (only for the current connection: a late answer to an older one sets, replaces or cancels nothing of the
    // next one's, the correctness review's narrowed CORR-PR58-1)
    if (this.conn !== c) return;
    const cur = this.wakes.get(kind);
    if (cur && cur.at === at) return;
    cur?.cancel();
    const cancel = this.clock.after(Math.max(0, at - this.clock.now()), () => {
      if (this.wakes.get(kind)?.cancel !== cancel) return;
      this.wakes.delete(kind);
      this.stats.wakesFired++;
      if (!this.stopped) f();
    });
    this.wakes.set(kind, { at, cancel });
    this.stats.maxWakes = Math.max(this.stats.maxWakes, this.wakes.size);
  }
  private unwake(kind?: string) {
    for (const [k, w] of this.wakes) if (kind === undefined || k === kind) {
      w.cancel();
      this.wakes.delete(k);
    }
  }
  private sleep(ms: number): Promise<void> {
    return new Promise((ok) => {
      const cancel = this.clock.after(ms, () => {
        this.cancels.delete(stop);
        ok();
      });
      const stop = () => {
        cancel();
        ok();
      };
      this.cancels.add(stop);
    });
  }

  // ---- meta, and HTTP

  private async metaGet<T>(k: string): Promise<T | undefined> {
    return inTx(this.w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(k))) as Promise<T | undefined>;
  }
  private async metaPut(k: string, v: unknown) {
    await inTx(this.w.ws, META, "readwrite", async (tx) => {
      const meta = tx.objectStore(META);
      if (v === undefined) meta.delete(k);
      else meta.put(v, k);
    });
  }

  /** The headers that bind a blob request to a connection's account and generation (CORR-PR58-1). */
  private binding(c: Conn): Record<string, string> {
    return { "x-sync-account": c.account, "x-sync-generation": String(c.generation) };
  }

  /**
   * (e2e PR 3b-2, plan rule 6, D5) The one check every request to the sync API passes before it is made, from http()
   * and a download's GET: with `e2e`, a blob is named only by an a1: address (a path, a check's items, a PUT's ct being
   * its frame's), a PUT's body is a sealed frame, and the chunked files' routes aren't used. Anything else throws here,
   * before the request: a plaintext SHA-256 never leaves as a blob's name, and a plain file never as a body.
   */
  private guard(method: string, path: string, body?: unknown) {
    if (!this.opts.e2e) return;
    const bad = (why: string): never => { throw new Error(`sync: an end-to-end client never sends ${why}`); };
    // (checked as fetch will send it: the path resolved against the origin, with no query or fragment, and exactly its
    // own normalized form, so a "..", a "." or an encoded segment can't carry a request past these checks to a route)
    if (path.includes("?") || path.includes("#")) bad("a request with a query or fragment");
    let resolved: string;
    try {
      resolved = new URL(path, this.origin || "http://origin.invalid").pathname;
    } catch {
      return bad("a request to a path that isn't one");
    }
    if (resolved !== path) bad("a path that isn't its own normalized form");
    if (path.startsWith("/api/sync/v1/manifest")) bad("a chunked file's manifest");
    const m = path.match(/^\/api\/sync\/v1\/blob\/([^/?]*)$/);
    if (m && !A1.test(m[1])) bad("a blob named by anything but its keyed address");
    if (m && method === "PUT" && !(body instanceof Uint8Array && body.length >= 4 && body[0] === 0x53 && body[1] === 0x42 && body[2] === 0x42 && body[3] === 0x31)) bad("a file's bytes as they are");
    if (path === "/api/sync/v1/blobs/check") {
      const items = (body as { blobs?: unknown })?.blobs;
      if (!Array.isArray(items) || !items.every((b) => A1.test((b as { address?: unknown })?.address as string))) bad("a check naming anything but keyed addresses");
    }
  }
  private async http(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number; body: unknown; code?: string; retryAfter?: number }> {
    this.guard(method, path, body);
    let res: Response;
    try {
      const init: RequestInit = { method, credentials: "same-origin", headers: { ...headers } };
      if (body instanceof Uint8Array) {
        init.body = body as BodyInit;
        (init.headers as Record<string, string>)["content-type"] = "application/octet-stream";
      } else if (body !== undefined) {
        init.body = JSON.stringify(body);
        (init.headers as Record<string, string>)["content-type"] = "application/json";
      }
      res = await this.fetch(this.origin + path, init);
    } catch {
      return { ok: false, status: 0, body: null };
    }
    let b: unknown = null;
    try {
      b = await res.json();
    } catch {}
    const o = (b && typeof b === "object" ? b : {}) as { error?: unknown; retry_after?: unknown };
    const h = res.headers.get("retry-after");
    const ra = isNat(o.retry_after) ? o.retry_after : h && /^\d{1,7}$/.test(h) ? Number(h) * 1000 : undefined;
    return { ok: res.ok, status: res.status, body: b, ...(typeof o.error === "string" ? { code: o.error } : {}), ...(ra !== undefined ? { retryAfter: ra } : {}) };
  }
}

class Retry extends Error {
  constructor(readonly retryAfter?: number) { super("retry"); }
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
