// The force-reload floors on the cloud server (plan force-reload r7.2 §2; cloud PR A census r3 §1-§5): the reload
// floor R and the compat floor C, read from D1's `client_floor` (web/share/migrations/0007_client_floor.sql), cached
// for at most 25 s of LOCAL time per isolate and per object, and checked against a writer's release.
//
// - The cache entry is {r, c, epoch, state, set_at, q}: q is performance.now() read IMMEDIATELY BEFORE its query is
//   issued, so a measured age is never less than the real one.  An entry is usable while its age is under 25 000 ms;
//   a result that arrives at an age of 25 s or more is discarded on arrival; a result never replaces an entry with a
//   larger q or a larger epoch.  Only local durations are compared: no Worker clock is compared with D1's.
// - Admission is two stages at every authoritative write (census r3 §1): `ensureFresh()` awaited before the commit's
//   transaction, then `check()` as that transaction's FIRST statement, synchronous.  An entry gone stale between the
//   two throws `FloorExpired` out of the transaction (nothing written); the object retries with a fresh fill at most
//   RETRIES times, then answers the internal `FloorRefresh`, which every boundary turns into a known transient `busy`
//   (§3): `floor_refresh` is never on the wire.
// - Failure is closed (DATA-CA2): any failure to read the floors (no binding, no table, a missing or malformed row,
//   a value out of range, a D1 error or timeout) is `FloorUnavailable`, answered as `busy`; never an implicit zero.
// - The bound is max(min(R, served), C) (protocol.ts admissionBound): `served` is the n of the release this Worker
//   was built as (build-release.sh's RELEASE; 0 for any other build), so R is inert where nothing is served.
import type { D1 } from "../share/server.ts";
import { NO_RELEASE, SyncError, admissionBound, checkRelease, releaseRefusal, type Floors, type Release } from "../../sync-protocol/protocol.ts";
import { testMode, type SyncEnv } from "../../sync/env.ts";
import RELEASES from "./releases.json";

/** An entry's local lifetime (plan r7.2 §2, K1): usable while its age is under this */
export const FRESH_MS = 25_000;
/** A write's server retries after its entry went stale between the stages (H4): then FloorRefresh */
export const RETRIES = 2;
/** The ONE statement the caches read (one row, D1's primary) */
export const FLOOR_SQL = "SELECT (SELECT c FROM client_floor WHERE kind = 'reload') AS r, c, epoch, state, set_at FROM client_floor WHERE kind = 'compat'";
const MAX = 2 ** 31 - 1;

/** The release registry bundled with this Worker: n -> core sha (the frozen releases.json, then every master commit the release build adds: web/cloud/deploy/release-id.mjs registry) */
let REGISTRY: ReadonlyMap<number, string> = new Map((RELEASES as { n: number; core: string }[]).map((e) => [e.n, e.core]));
export const registry = () => REGISTRY;
/** Tests only (test mode): another registry, and another served release (the bundled ones otherwise) */
export function setTestRegistry(env: SyncEnv, pairs: [number, string][] | null): void {
  if (!testMode(env)) return;
  REGISTRY = new Map(pairs ?? (RELEASES as { n: number; core: string }[]).map((e) => [e.n, e.core]));
}
export function setTestServed(env: SyncEnv, r: { n: number; core: string } | null): void {
  if (!testMode(env)) return;
  SERVED = Object.freeze(r ?? { n: 0, core: "" });
}

/** The compat floor's publication (plan r7.2 §2, K3 and H2): a strict Raise (pending, no stamp, the epoch bumped) and
 * the idempotent Finalize of exactly the pending epoch, stamped by D1's own clock in SECONDS.  No production code runs
 * them in this PR (Raise is dormant: the admin endpoint answers 503; T16, T24): they are here for the tests and for the
 * reviewed activation step that will use them. */
export const RAISE_SQL = "UPDATE client_floor SET c = ?1, epoch = epoch + 1, state = 'pending', set_at = NULL WHERE kind = 'compat' AND c < ?1 RETURNING epoch";
export const FINALIZE_SQL = "UPDATE client_floor SET state = 'final', set_at = unixepoch('subsec') WHERE kind = 'compat' AND epoch = ?1 AND state = 'pending'";
export const COMPAT_SQL = "SELECT c, epoch, state, set_at, unixepoch('subsec') AS d1now FROM client_floor WHERE kind = 'compat'";
/** The margin compatConfirmed waits past a Finalize, in SECONDS (plan r7.2 §2: a margin, not a proof) */
export const CONFIRM_S = 600;
/** compatConfirmed's decision from one compat read (plan r7.2 §2, T11; its caller is core PR C's client, never
 * production code here, T24): C is final, at least `b` (b >= 1), and D1's own clock is CONFIRM_S past its stamp.
 * Anything else, a malformed read included, is false (fail closed). */
export function compatConfirmedFrom(row: unknown, b: number): boolean {
  const o = row as { compat?: unknown; state?: unknown; set_at?: unknown; d1now?: unknown } | null;
  if (!o || !Number.isSafeInteger(b) || b < 1) return false;
  if (!Number.isSafeInteger(o.compat) || (o.compat as number) < b || o.state !== "final") return false;
  if (typeof o.set_at !== "number" || typeof o.d1now !== "number" || !Number.isFinite(o.set_at) || !Number.isFinite(o.d1now)) return false;
  return o.d1now - o.set_at >= CONFIRM_S;
}

/** The release this Worker serves: set once by the site's entry from build-release.sh's RELEASE; none (n 0) otherwise */
let SERVED: Release = Object.freeze({ n: 0, core: "" });
export function setServed(r: unknown): void {
  const o = r as { n?: unknown; core?: unknown } | null;
  if (o && Number.isSafeInteger(o.n) && (o.n as number) >= 1 && (o.n as number) <= MAX && typeof o.core === "string" && /^[0-9a-f]{40}$/.test(o.core) && REGISTRY.get(o.n as number) === o.core) {
    SERVED = Object.freeze({ n: o.n as number, core: o.core });
  }
}
export const served = (): Release => SERVED;

/** The entry stale between the stages: thrown out of the transaction (nothing written), and retried */
export class FloorExpired extends Error {}
/** The floors couldn't be read (fail closed): answered as `busy` */
export class FloorUnavailable extends Error {}
/** A write's retries spent: answered as `busy` with reason floor_refresh, never as its own code (census r3 §3) */
export class FloorRefresh extends Error {}

interface Entry { r: number; c: number; epoch: number; state: "pending" | "final"; set_at: number | null; q: number }

const nat = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= MAX;
/** A row as the statement answers it, or null for anything else (a missing row, a wrong type, a value out of range) */
export function parseFloorRow(row: unknown): Omit<Entry, "q"> | null {
  if (!row || typeof row !== "object") return null;
  const o = row as Record<string, unknown>;
  if (!nat(o.r) || !nat(o.c) || !nat(o.epoch) || (o.state !== "pending" && o.state !== "final")) return null;
  if (!(o.set_at === null || (typeof o.set_at === "number" && Number.isFinite(o.set_at) && o.set_at >= 0))) return null;
  return { r: o.r as number, c: o.c as number, epoch: o.epoch as number, state: o.state, set_at: o.set_at as number | null };
}

/** The clock caches measure ages with: performance.now(), plus a test's offset (test mode only) */
let offsetMs = 0;
const clockNow = (): number => performance.now() + offsetMs;
/** Tests only: move the caches' clock by `ms` (never backwards) */
export function testAdvance(env: SyncEnv, ms: number): void {
  if (!testMode(env) || !(ms >= 0)) return;
  offsetMs += ms;
}
/** Tests only: once, after the next fill's query answers and before its result is taken, move the clock by `ms` (a
 * late read, G6) */
let lateNext = 0;
export function testLateNext(env: SyncEnv, ms: number): void {
  if (!testMode(env) || !(ms >= 0)) return;
  lateNext = ms;
}
/** Tests only: the next `n` checks find their entry stale (as a turn lag of 25 s or more would), so a write's
 * stages retry and, past RETRIES, end in FloorRefresh (P0-fr) */
let staleChecks = 0;
export function testStaleChecks(env: SyncEnv, n: number): void {
  if (!testMode(env) || !(n >= 0)) return;
  staleChecks = n;
}
/** Tests only: the next fill's read answers `ms` later, as a slow D1 would (a fill held across a call's expiry) */
let slowNext = 0;
export function testSlowNext(env: SyncEnv, ms: number): void {
  if (!testMode(env) || !(ms >= 0)) return;
  slowNext = ms;
}
/** Tests only: this isolate's floor caches' counts */
export const floorStats = { fills: 0, discarded: 0 };

/** One cache of the floors: per isolate (the Worker's), or per object (each SyncAccount, each SyncDoc) */
export class FloorCache {
  private entry: Entry | null = null;
  /** fills that arrived too late and were discarded (tests read it) */
  discarded = 0;
  private age(e: Entry) { return clockNow() - e.q; }
  usable(): boolean { return this.entry !== null && this.age(this.entry) < FRESH_MS; }
  /** The entry, if usable (tests and the read endpoints) */
  now(): Entry | null { return this.usable() ? this.entry : null; }

  /** Fill if missing or unusable: one statement, q stamped before it is issued; throws FloorUnavailable */
  async ensureFresh(db: D1 | undefined): Promise<void> {
    if (this.usable()) return;
    if (!db) throw new FloorUnavailable("no D1 binding");
    const q = clockNow();
    let row: unknown;
    const slow = slowNext;
    slowNext = 0;
    try {
      row = await db.prepare(FLOOR_SQL).first();
      if (slow) await new Promise((ok) => setTimeout(ok, slow));
    } catch (e) {
      throw new FloorUnavailable(`the floors' read failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`);
    }
    if (lateNext) { offsetMs += lateNext; lateNext = 0; }
    floorStats.fills++;
    const p = parseFloorRow(row);
    if (!p) throw new FloorUnavailable("the floors' row is missing or malformed");
    // (a result that arrives too old is discarded on arrival; one never replaces a newer read or a later epoch)
    if (clockNow() - q >= FRESH_MS) { this.discarded++; floorStats.discarded++; return; }
    if (this.entry && (this.entry.q > q || this.entry.epoch > p.epoch)) return;
    this.entry = { ...p, q };
  }

  /**
   * The commit turn's check, synchronous, as the transaction's first statement: throws FloorExpired if the entry is
   * no longer usable, a SyncError `stale_build` if the release is below the bound or isn't a registered pair; else
   * returns (admitted).
   */
  check(release: Release): void {
    if (staleChecks > 0) { staleChecks--; throw new FloorExpired(); }
    const e = this.entry;
    if (!e || this.age(e) >= FRESH_MS) throw new FloorExpired();
    const refusal = releaseRefusal(release, this.floors(e), REGISTRY);
    if (refusal) throw refusal;
  }
  /** The bound now (the check's), for an answer's detail */
  floors(e = this.entry!): Floors { return { reload: e.r, compat: e.c, served: SERVED.n }; }
}

/**
 * A write's two stages, with the bounded retry (H4): `ensureFresh` awaited, then `commit()`, whose transaction calls
 * `cache.check(release)` first.  FloorExpired (the entry stale between the stages) retries with a fresh fill, at most
 * RETRIES times, then FloorRefresh.  Returns commit()'s value; a stale_build refusal or FloorUnavailable is thrown.
 */
export async function admitted<T>(cache: FloorCache, db: D1 | undefined, commit: () => T): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await cache.ensureFresh(db);
    try {
      return commit();
    } catch (e) {
      if (!(e instanceof FloorExpired)) throw e;
      if (attempt >= RETRIES) throw new FloorRefresh("the floors went stale between the stages; send again");
    }
  }
}

/** Whether a thrown value is this module's, and how it goes on the wire: a socket's error frame or an HTTP answer.
 * Never `floor_refresh` (an old front maps unknown codes to final): FloorRefresh and FloorUnavailable are `busy`. */
export function floorWire(e: unknown): { code: "busy"; detail: { message: string; retry_after: number; reason: string } } | null {
  if (e instanceof FloorRefresh) return { code: "busy", detail: { message: "try again", retry_after: 1000, reason: "floor_refresh" } };
  if (e instanceof FloorUnavailable) return { code: "busy", detail: { message: "try again", retry_after: 1000, reason: "floor_unavailable" } };
  return null;
}
export const isStaleBuild = (e: unknown): e is SyncError => e instanceof SyncError && e.code === "stale_build";
export { admissionBound };
/** A floor failure (or a stale_build refusal) as a Result's error, for an object's answer over RPC: stale_build keeps
 * its code (the receiving socket pushes it without a req and closes 4426); the sentinels become `busy` */
export function floorResult(e: unknown): { error: { code: string; message: string; detail?: Record<string, unknown> } } | null {
  if (isStaleBuild(e)) return { error: { code: "stale_build", message: e.message, detail: e.detail } };
  const w = floorWire(e);
  return w ? { error: { code: w.code, message: w.detail.message, detail: { retry_after: w.detail.retry_after, reason: w.detail.reason } } } : null;
}
/** A socket's (or a call's) release, checked again: a legacy, absent or malformed one is no release, n 0 */
export function releaseOf(att: { release?: unknown } | null | undefined): Release {
  try {
    return att?.release === undefined || att?.release === null ? NO_RELEASE : checkRelease(att.release);
  } catch {
    return NO_RELEASE;
  }
}
