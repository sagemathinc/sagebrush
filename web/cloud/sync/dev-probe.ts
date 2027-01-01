// The DEV databaseSize probe (plan-sync-dev-dbsize-probe r3, sync's hard gate
// before production sync): on real Cloudflare, each fixture of
// web/cloud/sync/size-fixture.mts run in a SyncDoc of its own, its SQLite size read
// against its charge after every step, then the object emptied.
//
// DEV only.  This module is imported by web/cloud/site/src/dev.ts (the dev entry)
// and web/cloud/sync/test-entry.ts, never by the production entry or server.ts; its
// class and namespace (SYNC_DOC_PROBE) are bound and exported only in the dev
// branches of web/cloud/site/cloudflare.config.ts.
//
// - The route, POST /api/sync/dev/size-probe, answers 404 with an empty body to
//   anything but a well-formed request with DEV's token: SHARE_DEV and
//   DEV_AUTH_TOKEN bound, the pre-authentication limit, a body of at most
//   1 KiB with exactly {op, token, fixture, run}, the token compared in
//   constant time.  The token never appears in an answer.
// - Each object is a SyncDoc named as SyncDoc.init requires,
//   doc:<owner_hash>:<doc>, for the fixtures' synthetic owner, with doc
//   derived from (fixture, run) alone (probeName); a fresh run id makes a
//   fresh object.
// - The object reaches nothing outside itself: SyncDoc gets an env with no
//   binding but SYNC_FENCE_SKEW_MS, so any outbound path throws, and its alarm
//   only deletes itself.
// - One operation at a time: `busy`, claimed before the first await and
//   released in that operation's finally.  A run refuses an object that still
//   holds fixture tables (`used`: what an interrupted run leaves); an object
//   emptied by a successful clean-up is empty again, and once-ever use is the
//   runner's guarantee (web/cloud/sync/dev-dbsize-probe.mjs).
import { SyncDoc, type RetireOut } from "./doc.ts";
import type { SyncEnv } from "../../sync/env.ts";
import { accountHash, attemptAsync, same } from "../../sync-protocol/protocol.ts";
import { OWNER, SPECS, isFixture, runFixture, type FixtureName, type FixtureRecord, type Readout, type SizeDoc } from "./size-fixture.mts";

export const PROBE_PATH = "/api/sync/dev/size-probe";
/** The purge canary's clients: one clients row each, more than one purge page (RETIRE_ROWS, 1,000) deletes. */
const CANARY_CLIENTS = 1500;
/** The largest request body read, in bytes. */
export const PROBE_BODY_BYTES = 1024;
const RUN = /^[0-9a-f]{16}$/;
// (purge-canary and purge-poll: a probe object deleted by the real alarm-driven pages, 2b-5)
// (version: which deployment answers, for the runner's wait before its first fixture; it reaches no object)
const OPS = new Set(["version", "run", "check", "cleanup", "purge-canary", "purge-poll"]);

const sha256Hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
/** The probe object of (fixture, run): its owner hash, its doc id, and the object's name SyncDoc.init accepts. */
export async function probeName(fixture: FixtureName, run: string): Promise<{ owner_hash: string; doc: string; name: string }> {
  const owner_hash = await accountHash(OWNER);
  const doc = (await sha256Hex(`sagebrush-size-probe\n${fixture}\n${run}`)).slice(0, 12);
  return { owner_hash, doc, name: `doc:${owner_hash}:${doc}` };
}
/** The sha256 of the fixtures' specs: which driver a record came from. */
export const driverHash = () => sha256Hex(JSON.stringify(SPECS));

/** What a probe object's storage holds: its own tables and indexes, and the runtime's (_cf_*, sqlite_*). */
export interface Inventory {
  tables: string[];
  runtime_tables: string[];
  databaseSize: number;
}
export interface Attempt {
  step: "purge" | "deleteAlarm" | "deleteAll";
  ok: boolean;
  error?: string;
}
const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 300);

export class SyncDocProbe extends SyncDoc {
  /** The probe's own fixtures are never floored (census r3 §1, M7): DEV only, its own namespace, and no D1 binding */
  protected override floorsOn(): boolean {
    return false;
  }
  /** The fixtures measure a retired epoch. The message that makes one is refused here as everywhere (SyncDoc's clear), so a fixture ends
   * its own epoch: on a probe's object, which holds nobody's document. */
  async endEpoch(a: Parameters<SyncDoc["clear"]>[0]) {
    return attemptAsync(() => this.clearNow(a));
  }
  private busy: { op: string; since: number } | null = null;

  constructor(ctx: ConstructorParameters<typeof SyncDoc>[0], env: SyncEnv) {
    // (nothing outside the object: no account, document, D1, R2 or key binding reaches SyncDoc)
    super(ctx, { SYNC_FENCE_SKEW_MS: env.SYNC_FENCE_SKEW_MS });
  }
  /**
   * No claim caps on a probe object (its own namespace, never a document): the fixtures claim their thousands of
   * clients, faster than 8 a minute and with more than 64 unused at once (2b-3).
   */
  protected claimCaps(): { unused: number; perMinute: number } {
    return { unused: Number.MAX_SAFE_INTEGER, perMinute: Number.MAX_SAFE_INTEGER };
  }
  /** No snapshot cadence on a probe object: the fixtures register their snapshots back to back (2b-7). */
  protected snapshotCadence(): { batches: number; bytes: number; everyMs: number } {
    return { batches: 0, bytes: 0, everyMs: 0 };
  }
  /**
   * No release drain, no totals report: the alarm only deletes itself (it is not a clean-up); except on a purge
   * canary's object, deleted, whose alarm runs the real pages (SyncDoc's purgeAlarm, which calls nothing outside),
   * each one logged here: the rows before and after it.
   */
  async alarm(): Promise<void> {
    if (!this.purging()) return void (await this.ctx.storage.deleteAlarm());
    const before = this.purgeRowsLeft();
    await super.alarm();
    this.pages.push({ at: Date.now(), before, after: this.hasStorage() ? this.purgeRowsLeft() : 0, storage: this.hasStorage() });
  }
  private pages: { at: number; before: number; after: number; storage: boolean }[] = [];
  protected inventory(): Inventory {
    const rows = this.sql.exec("SELECT type, name FROM sqlite_master").toArray() as { type: string; name: string }[];
    const runtime = (n: string) => n.startsWith("_cf_") || n.startsWith("sqlite_");
    return {
      tables: rows.filter((r) => !runtime(r.name)).map((r) => `${r.type}:${r.name}`).sort(),
      runtime_tables: rows.filter((r) => runtime(r.name)).map((r) => `${r.type}:${r.name}`).sort(),
      databaseSize: this.sql.databaseSize,
    };
  }
  /** The size fixture's v2 seed and migration steps (size-fixture.mts SizeDoc), on this object. */
  async seedV2(a: { n: number }): Promise<void> {
    this.seedV2Rows(a.n);
  }
  async migratePages(a: { pages: number }): Promise<{ done: boolean; phase: string | null }> {
    return this.migratePagesNow(a.pages);
  }
  async setHeadSeq(a: { seq: number }): Promise<void> {
    this.setHeadSeqNow(a.seq);
  }
  /** The size fixture's deletion steps (2b-4), on this object: its alarm already does nothing, so holding it is a no-op. */
  async holdAlarm(): Promise<void> {}
  async retireSteps(a: { steps: number }): Promise<RetireOut> {
    return this.retireStepsNow(a.steps);
  }
  async dropReleases(a: { n: number }): Promise<number> {
    return this.dropReleasesNow(a.n);
  }
  protected readout(): Readout {
    return { databaseSize: this.sql.databaseSize, do_bytes: this.doBytes(), recount: this.recount(), counted: this.counted(), legacy: this.legacy() };
  }
  /** Every clean-up step, each attempted whatever the one before did, each one's error kept. */
  protected async cleanupChain(): Promise<Attempt[]> {
    const out: Attempt[] = [];
    const steps: [Attempt["step"], () => Promise<unknown>][] = [
      // (purge marks it deleted and closes its sockets; deleteAll then wipes it at once: the probe takes no pages)
      ["purge", () => this.purge({ expires: Date.now() + 60_000 })],
      ["deleteAlarm", () => this.ctx.storage.deleteAlarm()],
      ["deleteAll", () => this.ctx.storage.deleteAll()],
    ];
    for (const [step, f] of steps) {
      try {
        await f();
        out.push({ step, ok: true });
      } catch (e) {
        out.push({ step, ok: false, error: message(e) });
      }
    }
    return out;
  }

  /** Run one fixture on this object, if it is free and holds no fixture storage; then empty it. */
  async probeRun(a: { fixture: FixtureName; owner_hash: string; doc: string }): Promise<
    | { busy: { op: string; since: number } }
    | { used: true; inventory: Inventory }
    | { baseline: Inventory; record: FixtureRecord | null; error: string | null; cleanup: Attempt[]; after: Inventory | null }
  > {
    if (this.busy) return { busy: this.busy };
    this.busy = { op: "run", since: Date.now() };
    try {
      // (before any write: the runtime's own empty state, and the durable refusal of partial storage)
      const baseline = this.inventory();
      if (baseline.tables.length) return { used: true, inventory: baseline };
      const spec = SPECS[a.fixture];
      if (spec.legacy) this.legacyInit = true;
      if (spec.v2) this.v2Init = true;
      let record: FixtureRecord | null = null, error: string | null = null;
      try {
        record = await runFixture(this as unknown as SizeDoc, async () => this.readout(), { owner_hash: a.owner_hash, doc: a.doc, spec });
      } catch (e) {
        error = message(e);
      }
      const cleanup = await this.cleanupChain();
      let after: Inventory | null = null;
      try {
        after = this.inventory();
      } catch (e) {
        cleanup.push({ step: "deleteAll", ok: false, error: "inventory after: " + message(e) });
      }
      return { baseline, record, error, cleanup, after };
    } finally {
      this.busy = null;
    }
  }
  /** Read-only: what the object's storage holds, and its alarm.  Calls nothing that could make schema. */
  async probeCheck(): Promise<{ busy: { op: string; since: number } } | (Inventory & { alarm: number | null })> {
    if (this.busy) return { busy: this.busy };
    this.busy = { op: "check", since: Date.now() };
    try {
      const inv = this.inventory();
      return { ...inv, alarm: await this.ctx.storage.getAlarm() };
    } finally {
      this.busy = null;
    }
  }
  /**
   * The purge canary (2b-5, a reviewer's DEV gate): on an object holding nothing, a document made with CANARY_CLIENTS
   * claimed clients (more rows than one page deletes), then purged: `deleting`, its alarm armed.  Its alarm then
   * deletes it in pages (logged), and purge-poll watches it to the end.
   */
  async probePurgeCanary(a: { owner_hash: string; doc: string }): Promise<{ busy: { op: string; since: number } } | { used: true; inventory: Inventory } | { made: unknown; claimed: number; rows: number; purge: unknown; error: string | null }> {
    if (this.busy) return { busy: this.busy };
    this.busy = { op: "purge-canary", since: Date.now() };
    try {
      const baseline = this.inventory();
      if (baseline.tables.length) return { used: true, inventory: baseline };
      let error: string | null = null, claimed = 0, made: unknown = null, purge: unknown = null;
      try {
        made = await this.init({ owner_account: OWNER, owner_hash: a.owner_hash, doc: a.doc, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 });
        for (let i = 0; i < CANARY_CLIENTS; i++) {
          const r = await this.claim({ account: OWNER, writer: "session:canary", epoch: 1, client: `canary${i}`, claims_unused: 64, expires: Date.now() + 60_000 });
          if (r && typeof r === "object" && "ok" in r) claimed++;
        }
      } catch (e) {
        error = message(e);
      }
      const rows = this.purgeRowsLeft();
      try {
        purge = await this.purge({ expires: Date.now() + 60_000 });
      } catch (e) {
        error ??= message(e);
      }
      return { made, claimed, rows, purge, error };
    } finally {
      this.busy = null;
    }
  }
  /** Read-only: a purge canary's progress: its storage, the rows left, the pages its alarm logged, and its alarm. */
  async probePurgePoll(): Promise<Inventory & { purging: boolean; rows: number; pages: { at: number; before: number; after: number; storage: boolean }[]; alarm: number | null }> {
    const inv = this.inventory();
    const purging = inv.tables.length > 0 && this.purging();
    return { ...inv, purging, rows: purging ? this.purgeRowsLeft() : 0, pages: [...this.pages], alarm: await this.ctx.storage.getAlarm() };
  }
  /** The clean-up chain on its own, for a run whose outcome the runner doesn't know. */
  async probeCleanup(): Promise<{ busy: { op: string; since: number } } | { attempts: Attempt[] }> {
    if (this.busy) return { busy: this.busy };
    this.busy = { op: "cleanup", since: Date.now() };
    try {
      return { attempts: await this.cleanupChain() };
    } finally {
      this.busy = null;
    }
  }
}

interface Namespace<T> {
  idFromName(name: string): unknown;
  get(id: unknown): T;
}
export interface ProbeEnv {
  SHARE_DEV?: string;
  DEV_AUTH_TOKEN?: string;
  SYNC_DOC_PROBE?: Namespace<SyncDocProbe>;
  SYNC_PREAUTH?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** the deployed version (a version-metadata binding) */
  CF_VERSION_METADATA?: { id: string; tag?: string };
}

/** At most `max` bytes of the body, or null if there are more. */
export async function boundedText(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const buf = new Uint8Array(max);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > max) {
      await reader.cancel();
      return null;
    }
    buf.set(value, n);
    n += value.length;
  }
  return new TextDecoder().decode(buf.subarray(0, n));
}

/** The probe's route: null for any other path; 404 with an empty body for anything not allowed. */
export async function handleSizeProbe(req: Request, env: ProbeEnv): Promise<Response | null> {
  if (new URL(req.url).pathname !== PROBE_PATH) return null;
  const no = () => new Response(null, { status: 404 });
  if (env.SHARE_DEV !== "1" || !env.DEV_AUTH_TOKEN || !env.SYNC_DOC_PROBE || !env.SYNC_PREAUTH || req.method !== "POST") return no();
  if (!(await env.SYNC_PREAUTH.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success) return no();
  const text = await boundedText(req, PROBE_BODY_BYTES);
  if (text === null) return no();
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(text);
  } catch {
    return no();
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) return no();
  const keys = Object.keys(b).sort();
  if (keys.join(",") !== "fixture,op,run,token") return no();
  const { op, token, fixture, run } = b;
  if (typeof op !== "string" || !OPS.has(op) || typeof token !== "string" || !isFixture(fixture) || typeof run !== "string" || !RUN.test(run)) return no();
  if (!same(token, env.DEV_AUTH_TOKEN)) return no();
  const at = await probeName(fixture, run);
  const answer = async (result: unknown) =>
    Response.json({ op, fixture, run, name: at.name, version: env.CF_VERSION_METADATA?.id ?? null, driver: await driverHash(), result }, { headers: { "x-content-type-options": "nosniff" } });
  if (op === "version") return answer(null);
  const stub = env.SYNC_DOC_PROBE.get(env.SYNC_DOC_PROBE.idFromName(at.name));
  const result = op === "run" ? await stub.probeRun({ fixture, owner_hash: at.owner_hash, doc: at.doc })
    : op === "check" ? await stub.probeCheck()
      : op === "purge-canary" ? await stub.probePurgeCanary({ owner_hash: at.owner_hash, doc: at.doc })
        : op === "purge-poll" ? await stub.probePurgePoll()
          : await stub.probeCleanup();
  return answer(result);
}
