// One Durable Object instance on one node: its SQLite database, its input
// gate and its output gate, with the Workers runtime's concurrency semantics
// so the same server classes run unchanged on both.
//
// The contract:
// - Events start in receipt order.  An event runs until it awaits; only then
//   may the next one start.  Nothing interleaves inside synchronous code or a
//   transactionSync.  Nothing starts while the object is being constructed or
//   inside a blockConcurrencyWhile.
// - Writes go into one transaction, begun at the first statement after the
//   last commit and committed (synchronous=FULL, WAL) at the next turn of the
//   event loop: every write made meanwhile, by any event, shares that one
//   durable commit (group commit).
// - Output gate: every reply, socket frame and close, and every OUTBOUND call
//   (D1, another object, fetch), waits for the durable commit of all earlier
//   writes.  An outbound call commits first, so no transaction spans it.
// - transactionSync nests as a SAVEPOINT: its own failure rolls back only its
//   writes.  Writes outside it commit even when their event throws, as on
//   Workers.
// - Failures:
//   - A transaction that SQLite ended before COMMIT (a clean rollback) resets
//     the object as Workers does: events in flight fail as retryable, its
//     sockets close (1013), and a fresh instance is constructed.  Statements
//     and outputs from the old instance are refused.
//   - A COMMIT or BEGIN that fails with anything but a clean lock conflict,
//     and any disk error, is ambiguous: the whole site stops (disk-gate.ts:
//     recorded durably, every statement and request refused, no database
//     closed) until a reboot and an integrity check.  Other failures to open
//     or construct refuse the object alone, recorded durably; a restart
//     refuses it again until an operator clears it.  If a record can't be
//     written, the process stops at once (SIGKILL: an exit would close, and
//     so checkpoint, every database).
//   - Construction (its blockConcurrencyWhile included) commits as one unit
//     or not at all: a constructor that throws is rolled back and refused.

import { Refused } from "./disk-gate";
import { Database } from "bun:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { PortableSqlStorage, type Row } from "./sql";
import { DiskPoisoned, emptyLog, gate, isDiskError, openDatabase } from "./disk-gate";
import { writeAll } from "./write-all";

/** Connections dropped by a refusal: never closed (closing checkpoints), kept from the collector until the process ends */
const kept: Database[] = [];

/** The object and event the current code runs for (one context for the process: calls between objects nest). */
const CURRENT = new AsyncLocalStorage<{ actor: PortableActor; ev: unknown }>();

/** The instance whose code is running now, if any: its generation's outbound gate. */
export function currentInstance(): { actor: PortableActor; gen: number } | undefined {
  const c = CURRENT.getStore();
  return c ? { actor: c.actor, gen: (c.ev as { gen: number }).gen } : undefined;
}

let fetchGated = false;
/**
 * Global fetch is outbound too: inside an object's code, every earlier write is durable before the request
 * leaves, as Workers' output gate holds it.  Installed once per process.
 */
export function installFetchGate(): void {
  if (fetchGated) return;
  fetchGated = true;
  const native = globalThis.fetch;
  const gated = ((input: RequestInfo | URL, init?: RequestInit) => {
    const c = currentInstance();
    if (c) {
      const what = `fetch ${typeof input === "string" ? input : input instanceof URL ? input.href : input.url}`;
      try {
        c.actor.beforeOutbound(c.gen, what);
      } catch (e) {
        return Promise.reject(e);
      }
      return native(input, init).then((r) => (c.actor.afterOutbound(what), r));
    }
    return native(input, init);
  }) as typeof fetch;
  globalThis.fetch = Object.assign(gated, native);
}

export type FaultPhase = "before-begin" | "after-mutation" | "after-index" | "after-commit" | "after-reply" | "before-outbound" | "after-outbound";

export interface GroupInfo {
  actor: string;
  /** the kinds of the events whose statements ran in this transaction */
  kinds: string[];
  /** how many events ran statements in it */
  events: number;
  /** an outbound call's description (its first statement), for the outbound phases */
  what?: string;
  /** whether the transaction changed the alarm */
  alarm?: boolean;
}

/** Tests only: fault seams.  Production passes no hooks. */
export interface RuntimeHooks {
  fault?(phase: FaultPhase, group: GroupInfo): void;
  /** called before each BEGIN; may throw an error carrying a SQLite `code`, as a failing BEGIN would */
  beforeBegin?(): void;
}

/** An object that can't take requests now; the client may retry later. */
export class ActorRefused extends Refused {
  constructor(
    readonly actor: string,
    readonly reason: string,
  ) {
    super(`${actor} is refused: ${reason}`);
  }
}

/** A clean, retryable failure: a lock conflict, or an event of an instance that was reset. */
export class ActorRetry extends Refused {}

/** What the transport gives the runtime for one connected socket. */
export interface RawSocket {
  /** false: the transport dropped the message (too much was waiting already) */
  send(data: string | ArrayBuffer | Uint8Array): boolean | void;
  /** the bytes sent that wait for the peer to read */
  buffered?(): number;
  /** ends the connection at once, with no closing handshake */
  terminate?(): void;
  close(code?: number, reason?: string): void;
}

type Event = {
  kind: string;
  run: () => unknown;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  gen: number;
  settled?: boolean;
};

type Txn = { kinds: Set<string>; events: Set<Event>; outputs: Array<() => void>; begun: number; alarm: boolean; awaiting: Set<Event>; changes: number };

export interface ActorOptions {
  /** The object's name, as idFromName was given it. */
  name: string;
  /** Its SQLite file, on local block storage; null: in memory, for an object that has nothing to keep past its sockets. */
  file: string | null;
  /** The runtime's state directory, where refusals are recorded. */
  stateDir: string;
  /** Make the server class's instance, given its state (called again after a reset). */
  construct: (state: PortableState) => object;
  hooks?: RuntimeHooks;
  /** SQLite's wait for a lock before BEGIN reports a conflict (ms). */
  busyTimeoutMs?: number;
  /** Called when the process must stop because a refusal couldn't be recorded (default: exit 70). */
  failStop?: (why: string) => never;
  /**
   * The runtime's alarm index, in two phases, so it always holds every object whose alarm may be due:
   * - "widen", BEFORE a COMMIT that changes the alarm: the index may only gain or move earlier (a throw refuses the
   *   object), so a crash before the COMMIT leaves both the old alarm and the new one covered;
   * - "exact", AFTER that COMMIT, and after every open: the stored alarm exactly (null: none).  A failure here leaves
   *   the widened entry, which is safe: a stale entry only wakes the object, which reads its own alarm.
   */
  onAlarm?: (at: number | null, phase: "widen" | "exact") => void;
  /**
   * Group commit (default on): the open transaction commits at the next turn of the event loop, shared by every
   * event meanwhile.  Off (benchmarks' comparison): it also commits as each event finishes, so events share a
   * commit only while they overlap; still one durable commit before each reply.
   */
  groupCommit?: boolean;
  /** count the commits that changed rows (two total_changes() reads per transaction; benchmarks only) */
  countWrites?: boolean;
  /** its last socket is gone */
  onSocketsGone?: () => void;
}

export type ActorState = "opening" | "ready" | "refused" | "closed";

const markerName = (name: string) => `refused-${Buffer.from(name).toString("hex")}.json`;
const isLockConflict = (e: unknown) => /^SQLITE_(BUSY|LOCKED)/.test(String((e as { code?: string })?.code ?? ""));

function fsyncPath(path: string, dir = false): void {
  const fd = openSync(path, dir ? "r" : "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * The runtime's own table in each object's database (its alarm) is `_cf_portable_alarm`.  The server classes leave out
 * the tables named `_cf_…`, Workers' own, where they list what they hold: SyncAccount drops every other table when an
 * account's synced data is deleted.  Builds before December 23, 2026 called it `_portable_alarm`: renamed here, on
 * opening.  Both are there after such a build ran again on a newer one's data; the alarm it left is the later one.
 */
function renameAlarm(db: Database): void {
  const has = (t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!has("_portable_alarm")) return;
  if (!has("_cf_portable_alarm")) return void db.run("ALTER TABLE _portable_alarm RENAME TO _cf_portable_alarm");
  db.transaction(() => {
    db.run("INSERT OR REPLACE INTO _cf_portable_alarm (id, at, retries) SELECT id, at, retries FROM _portable_alarm");
    db.run("DROP TABLE _portable_alarm");
  })();
}

export class PortableActor {
  readonly name: string;
  state: ActorState = "opening";
  reason = "";
  instance: object | null = null;
  /** the instance's generation: a reset retires every statement and output of the one before */
  generation = 0;
  stateObject: PortableState;
  private db: Database | null = null;
  private txn: Txn | null = null;
  private commitScheduled = false;
  private savepoints = 0;
  /** events received while nothing may start (opening, construction, blockConcurrencyWhile) */
  private queue: Event[] = [];
  private blockers = 0;
  /** blockConcurrencyWhile barriers in progress, each of the generation that set it (a retired one's count for nothing) */
  private barriers = new Set<{ gen: number }>();
  /** construction in progress: ordinary commits wait for it (only an outbound call commits during it) */
  private constructing = false;
  private readonly active = new Set<Event>();
  /** the event of this object that the current code runs for, if any */
  private currentEvent(): Event | undefined {
    const c = CURRENT.getStore();
    return c?.actor === this ? (c.ev as Event) : undefined;
  }
  readonly sockets = new Set<PortableWebSocket>();
  readonly metrics = { events: 0, commits: 0, writeCommits: 0, emptyCommits: 0, resets: 0, lastCommitAt: 0, maxInflight: 0, alarmRuns: 0, alarmFailures: 0, groupSizes: [] as number[] };
  pragmas: { journal_mode: string; synchronous: number } | null = null;

  constructor(private opts: ActorOptions) {
    this.name = opts.name;
    this.stateObject = new PortableState(this, 0);
  }

  // ---- open barrier

  async open(): Promise<void> {
    const marker = join(this.opts.stateDir, markerName(this.name));
    if (existsSync(marker)) {
      let why = "recorded refusal";
      try {
        why = (JSON.parse(readFileSync(marker, "utf8")) as { reason?: string }).reason ?? why;
      } catch {}
      this.state = "refused";
      this.reason = `refused before this start: ${why}`;
      this.failQueued();
      return;
    }
    this.blockers++;
    try {
      const file = this.opts.file;
      if (file === null) {
        // (in memory: nothing reaches a disk, so neither the disk gate nor a pragma about durability has a part in it)
        this.db = new Database(":memory:");
        this.db.run("CREATE TABLE _cf_portable_alarm (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, retries INTEGER NOT NULL DEFAULT 0)");
        await this.construct();
        return;
      }
      // (the site's record armed before anything is created or made durable: the open barrier writes too)
      gate()?.enter("statement", `open ${this.name}`);
      mkdirSync(dirname(file), { recursive: true });
      // (what a dead writer may have left in the page cache is made durable, or refused, before anything reads it)
      for (const f of [file + "-wal", file]) if (existsSync(f)) fsyncPath(f);
      fsyncPath(dirname(file), true);
      const db = openDatabase(file);
      this.db = db;
      db.run("PRAGMA journal_mode=WAL");
      db.run("PRAGMA synchronous=FULL");
      // (what is deleted is overwritten with zeros in the file, not left in its free pages: a deleted notebook's words)
      db.run("PRAGMA secure_delete=ON");
      db.run(`PRAGMA busy_timeout=${this.opts.busyTimeoutMs ?? 250}`);
      const journal = String((db.query("PRAGMA journal_mode").get() as Row).journal_mode);
      const synchronous = Number((db.query("PRAGMA synchronous").get() as Row).synchronous);
      this.pragmas = { journal_mode: journal, synchronous };
      if (journal !== "wal" || synchronous !== 2) throw new Error(`pragmas not in effect: ${journal}/${synchronous}`);
      renameAlarm(db);
      db.run("CREATE TABLE IF NOT EXISTS _cf_portable_alarm (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, retries INTEGER NOT NULL DEFAULT 0)");
      if (!(db.query("PRAGMA table_info(_cf_portable_alarm)").all() as Row[]).some((c) => c.name === "retries")) db.run("ALTER TABLE _cf_portable_alarm ADD COLUMN retries INTEGER NOT NULL DEFAULT 0");
      fsyncPath(dirname(file), true);
    } catch (e) {
      // (anything may have been written by now: the refusal is recorded, never only remembered)
      this.blockers--;
      if (isDiskError(e)) gate()?.poison(`${this.name}: open failed: ${(e as Error).message}`, e);
      this.refuse(`open failed: ${(e as Error).message}`);
      return;
    }
    await this.construct();
  }

  /** Construct the class (again after a reset) as one unit: committed whole, or rolled back and refused. */
  private async construct(): Promise<void> {
    if (this.state === "refused" || this.state === "closed") return;
    this.state = "opening";
    const state = (this.stateObject = new PortableState(this, this.generation));
    const ev: Event = { kind: "construct", run: () => undefined, resolve: () => {}, reject: () => {}, gen: this.generation };
    this.constructing = true;
    try {
      await CURRENT.run({ actor: this, ev }, async () => {
        this.instance = this.opts.construct(state);
        await state.blocked();
      });
      this.constructing = false;
      if (!this.commitNow()) return;
    } catch (e) {
      this.constructing = false;
      if (this.state === "refused") return;
      try {
        if (this.db?.inTransaction) this.db.run("ROLLBACK");
      } catch {}
      this.txn = null;
      this.instance = null;
      this.refuse(`construction failed: ${(e as Error).message}`);
      return;
    } finally {
      if (this.blockers > 0) this.blockers--;
    }
    try {
      this.opts.onAlarm?.(this.alarmRow()?.at ?? null, "exact");
    } catch (e) {
      this.refuse(`alarm index failed: ${(e as Error).message}`);
      return;
    }
    this.state = "ready";
    this.startQueued();
  }

  // ---- the input gate

  /** Admit an event; its result is released after the durable commit of every write before it. */
  submit<T>(kind: string, run: () => T | Promise<T>): Promise<T> {
    if (gate()?.poisoned) return Promise.reject(new DiskPoisoned(gate()!.reason));
    if (this.state === "refused" || this.state === "closed") return Promise.reject(new ActorRefused(this.name, this.reason || this.state));
    return new Promise<T>((resolve, reject) => {
      const ev: Event = { kind, run, resolve: resolve as (v: unknown) => void, reject, gen: this.generation };
      if (this.state !== "ready" || this.blocked || this.queue.length > 0) this.queue.push(ev);
      else this.start(ev);
    });
  }

  private start(ev: Event): void {
    ev.gen = this.generation;
    this.active.add(ev);
    this.metrics.events++;
    this.metrics.maxInflight = Math.max(this.metrics.maxInflight, this.active.size);
    let out: unknown;
    try {
      out = CURRENT.run({ actor: this, ev }, ev.run);
    } catch (e) {
      this.finish(ev, false, e);
      return;
    }
    Promise.resolve(out).then((v) => this.finish(ev, true, v), (e) => this.finish(ev, false, e));
  }

  private finish(ev: Event, ok: boolean, v: unknown): void {
    this.active.delete(ev);
    if (ev.settled) return;
    if (ev.gen !== this.generation) {
      ev.settled = true;
      ev.reject(this.state === "refused" ? new ActorRefused(this.name, this.reason) : new ActorRetry(`${this.name} was reset`));
      return;
    }
    // (a result waiting on a commit that then fails, or a reset, is rejected with it: never left unsettled)
    this.txn?.awaiting.add(ev);
    if (this.opts.groupCommit === false && this.txn && !this.constructing) {
      this.output(() => {
        if (ev.settled) return;
        ev.settled = true;
        if (ok) ev.resolve(v);
        else ev.reject(v);
      }, ev.gen);
      this.commitNow();
      return;
    }
    this.output(() => {
      if (ev.settled) return;
      ev.settled = true;
      if (ok) ev.resolve(v);
      else ev.reject(v);
    }, ev.gen);
  }

  /** Start what waited, in receipt order, while nothing blocks; each runs until its first await. */
  private startQueued(): void {
    while (this.queue.length > 0 && this.state === "ready" && !this.blocked) this.start(this.queue.shift()!);
  }

  private get blocked(): boolean {
    return this.blockers > 0 || this.barriers.size > 0;
  }

  private failQueued(): void {
    for (const ev of this.queue.splice(0)) {
      ev.settled = true;
      ev.reject(new ActorRefused(this.name, this.reason || this.state));
    }
  }

  // ---- the transaction and its commit

  /** The open transaction, begun now if there is none (a lock conflict is a retryable error; anything else refuses). */
  private ensureTxn(): Txn {
    if (this.txn) return this.txn;
    const db = this.database;
    this.opts.hooks?.fault?.("before-begin", { actor: this.name, kinds: [this.currentEvent()?.kind ?? ""], events: 0 });
    try {
      this.opts.hooks?.beforeBegin?.();
      db.run("BEGIN IMMEDIATE");
    } catch (e) {
      if (isLockConflict(e)) throw new ActorRetry(`${this.name}: its database is locked; try again`);
      const g = gate();
      if (g) {
        const p = e instanceof DiskPoisoned ? e : g.poison(`${this.name}: begin failed: ${(e as Error).message}`, e);
        this.refuse(p.message);
        throw p;
      }
      this.refuse(`begin failed: ${(e as Error).message}`);
      throw new ActorRefused(this.name, this.reason);
    }
    this.txn = { kinds: new Set(), events: new Set(), outputs: [], begun: performance.now(), alarm: false, awaiting: new Set(), changes: this.opts.countWrites ? Number((db.query("SELECT total_changes() AS n").get() as Row).n) : 0 };
    if (!this.commitScheduled) {
      this.commitScheduled = true;
      setImmediate(() => {
        this.commitScheduled = false;
        // (during construction nothing commits but an outbound call: construct() commits when its barriers settle)
        if (!this.constructing) this.commitNow();
      });
    }
    return this.txn;
  }

  /** COMMIT the open transaction and release what waited on it; false when the object was reset or refused instead. */
  private commitNow(): boolean {
    const txn = this.txn;
    if (!txn || !this.db) return this.state !== "refused";
    const db = this.db;
    if (!db.inTransaction) {
      this.reset(`${this.name}: its transaction ended before its commit`);
      return false;
    }
    const info = { actor: this.name, kinds: [...txn.kinds], events: txn.events.size, alarm: txn.alarm };
    this.opts.hooks?.fault?.("after-mutation", info);
    let alarmAt: number | null | undefined;
    if (txn.alarm && this.opts.onAlarm) {
      try {
        // (read in here too: this runs from the event loop, where an error of one object's would end the whole server)
        alarmAt = this.alarmRow()?.at ?? null;
        this.opts.onAlarm(alarmAt, "widen");
      } catch (e) {
        this.refuse(`alarm index failed: ${(e as Error).message}`);
        return false;
      }
      this.opts.hooks?.fault?.("after-index", info);
    }
    try {
      db.run("COMMIT");
    } catch (e) {
      gate()?.poison(`${this.name}: commit failed: ${(e as Error).message}`, e);
      this.refuse(`commit failed: ${(e as Error).message}`);
      return false;
    }
    this.txn = null;
    this.metrics.commits++;
    // (a commit that changed rows is the one that syncs the WAL; one that only read doesn't)
    if (this.opts.countWrites && Number((db.query("SELECT total_changes() AS n").get() as Row).n) > txn.changes) this.metrics.writeCommits++;
    if (txn.events.size === 0) this.metrics.emptyCommits++;
    this.metrics.lastCommitAt = Date.now();
    if (this.metrics.groupSizes.length < 10_000) this.metrics.groupSizes.push(txn.events.size);
    this.opts.hooks?.fault?.("after-commit", info);
    if (alarmAt !== undefined) {
      try {
        this.opts.onAlarm!(alarmAt, "exact");
      } catch {}
    }
    for (const out of txn.outputs) {
      try {
        out();
      } catch {}
    }
    this.opts.hooks?.fault?.("after-reply", info);
    return true;
  }

  /** Before a statement: this instance is current and its transaction is open (begun now if needed). */
  statement(gen: number): void {
    if (this.state === "refused") throw new ActorRefused(this.name, this.reason);
    if (gen !== this.generation) throw new ActorRetry(`${this.name}: this instance was reset`);
    const txn = this.ensureTxn();
    if (!this.database.inTransaction) {
      this.reset(`${this.name}: its transaction ended before its commit`);
      throw new ActorRetry(`${this.name} was reset`);
    }
    const ev = this.currentEvent();
    if (ev) {
      txn.kinds.add(ev.kind);
      txn.events.add(ev);
    }
  }

  /** The output gate: now when nothing is uncommitted, else after the commit (dropped if it never commits). */
  output(f: () => void, gen: number): void {
    if (gen !== this.generation) return;
    if (this.txn) this.txn.outputs.push(f);
    else f();
  }

  /** Before an outbound call (D1, another object, fetch): every earlier write is durable first. */
  beforeOutbound(gen: number, what = ""): void {
    if (this.state === "refused") throw new ActorRefused(this.name, this.reason);
    if (gen !== this.generation) throw new ActorRetry(`${this.name}: this instance was reset`);
    if (this.savepoints > 0) throw new Error("an outbound call can't start inside transactionSync");
    if (this.txn && !this.commitNow()) throw this.state === "refused" ? new ActorRefused(this.name, this.reason) : new ActorRetry(`${this.name} was reset`);
    this.opts.hooks?.fault?.("before-outbound", { actor: this.name, kinds: [this.currentEvent()?.kind ?? ""], events: 0, what });
  }

  /** After an outbound call answered (tests' fault phase only). */
  afterOutbound(what = ""): void {
    this.opts.hooks?.fault?.("after-outbound", { actor: this.name, kinds: [this.currentEvent()?.kind ?? ""], events: 0, what });
  }

  // ---- alarms

  /** The stored alarm, read on this connection. */
  alarmRow(): { at: number; retries: number } | null {
    if (!this.db) return null;
    const r = this.db.query("SELECT at, retries FROM _cf_portable_alarm WHERE id = 1").get() as Row | null;
    return r ? { at: Number(r.at), retries: Number(r.retries) } : null;
  }

  /** A write to the alarm row in the open transaction (the index hears of it before the COMMIT). */
  noteAlarm(): void {
    if (this.txn) this.txn.alarm = true;
  }

  private alarmRunning = false;

  /**
   * Run the alarm if it is due: an event like any other.  Deleted only after the handler succeeds (unless it set a new
   * one); a failure stores the next attempt (2 s doubling, at most 1 h; never dropped) in the same durable way.
   */
  async runAlarm(): Promise<"ran" | "failed" | "none" | "later" | "busy"> {
    if (this.state !== "ready") return "busy";
    if (this.alarmRunning) return "busy";
    const row = this.alarmRow();
    if (!row) return "none";
    if (row.at > Date.now()) return "later";
    this.alarmRunning = true;
    try {
      await this.submit("alarm", async () => {
        const gen = this.generation;
        const inst = this.instance as { alarm?: (info: { retryCount: number; isRetry: boolean }) => Promise<void> } | null;
        try {
          await inst?.alarm?.({ retryCount: row.retries, isRetry: row.retries > 0 });
        } catch (e) {
          this.metrics.alarmFailures++;
          this.lastAlarmError = String((e as Error)?.message ?? e);
          this.statement(gen);
          const next = Date.now() + Math.min(2000 * 2 ** row.retries, 3_600_000);
          this.database.query("UPDATE _cf_portable_alarm SET at = ?, retries = ? WHERE id = 1 AND at = ? AND retries = ?").run(next, row.retries + 1, row.at, row.retries);
          this.noteAlarm();
          throw e;
        }
        this.statement(gen);
        this.database.query("DELETE FROM _cf_portable_alarm WHERE id = 1 AND at = ? AND retries = ?").run(row.at, row.retries);
        this.noteAlarm();
        this.metrics.alarmRuns++;
      });
      return "ran";
    } catch {
      return "failed";
    } finally {
      this.alarmRunning = false;
    }
  }
  lastAlarmError = "";

  transactionSync<T>(f: () => T, gen: number): T {
    this.statement(gen);
    const db = this.database;
    const sp = `portable_sp_${++this.savepoints}`;
    db.run(`SAVEPOINT ${sp}`);
    try {
      const out = f();
      if (out instanceof Promise) throw new Error("transactionSync's callback must not be async");
      db.run(`RELEASE ${sp}`);
      return out;
    } catch (e) {
      if (db.inTransaction) {
        db.run(`ROLLBACK TO ${sp}`);
        db.run(`RELEASE ${sp}`);
      }
      throw e;
    } finally {
      this.savepoints--;
    }
  }

  /** storage.sync(): the writes so far are durable when it resolves. */
  syncNow(gen: number): void {
    this.beforeOutbound(gen);
  }

  blockWhile<T>(f: () => Promise<T>, gen: number): Promise<T> {
    if (gen !== this.generation) return Promise.reject(new ActorRetry(`${this.name}: this instance was reset`));
    const token = { gen };
    this.barriers.add(token);
    return Promise.resolve()
      .then(f)
      .finally(() => {
        // (a retired generation's barrier was dropped with it: it releases nothing now)
        if (this.barriers.delete(token) && this.state === "ready") this.startQueued();
      });
  }

  get database(): Database {
    if (!this.db) throw new ActorRefused(this.name, this.reason || this.state);
    return this.db;
  }

  // ---- reset and refusal

  /** As Workers resets a broken object: the instance is retired, its events fail retryably, a new one is made. */
  private reset(why: string): void {
    // (after a disk error nothing is rolled back or reopened: the site is stopped)
    if (gate()?.poisoned) return this.refuse(gate()!.reason);
    this.metrics.resets++;
    try {
      if (this.db?.inTransaction) this.db.run("ROLLBACK");
    } catch {}
    this.dropTxn(new ActorRetry(why));
    this.retire(new ActorRetry(why));
    // (through the whole open barrier again, on a fresh connection)
    try {
      this.db?.close(false);
    } catch {}
    this.db = null;
    this.state = "opening";
    void this.open();
  }

  /** The instance, its events in flight and its sockets go; its queued events wait for the next one. */
  private retire(err: Error): void {
    this.generation++;
    this.barriers.clear();
    this.constructing = false;
    this.instance = null;
    for (const ev of this.active) {
      if (!ev.settled) {
        ev.settled = true;
        ev.reject(err);
      }
    }
    this.active.clear();
    for (const s of this.sockets) s.closeNow(1013, "try again");
    this.sockets.clear();
  }

  /** Ambiguous: recorded durably first, then the connection dropped without a checkpoint. */
  refuse(reason: string): void {
    if (this.state === "refused") return;
    this.state = "refused";
    this.reason = reason;
    // (the site's own record says it all after a disk error: no marker of the object's, which a reboot couldn't clear)
    if (gate()?.poisoned) {
      if (this.db) kept.push(this.db);
      this.db = null;
      this.dropTxn(new DiskPoisoned(reason));
      this.retire(new DiskPoisoned(reason));
      this.failQueued();
      return;
    }
    try {
      mkdirSync(this.opts.stateDir, { recursive: true });
      const marker = join(this.opts.stateDir, markerName(this.name));
      const tmp = marker + ".tmp";
      const fd = openSync(tmp, "w");
      try {
        writeAll(fd, JSON.stringify({ actor: this.name, file: this.opts.file, reason, at: new Date().toISOString() }) + "\n");
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, marker);
      fsyncPath(this.opts.stateDir, true);
    } catch (e) {
      (this.opts.failStop ?? defaultFailStop)(`${this.name}: refusal could not be recorded (${(e as Error).message}) after: ${reason}`);
    }
    this.dropTxn(new ActorRefused(this.name, reason));
    // (never closed: what the failure left is decided by nobody, so nothing is checkpointed)
    if (this.db) kept.push(this.db);
    this.db = null;
    this.retire(new ActorRefused(this.name, reason));
    this.failQueued();
  }

  /** The open transaction is gone without its commit: its outputs are dropped, the results waiting on it rejected. */
  private dropTxn(err: Error): void {
    const txn = this.txn;
    this.txn = null;
    if (!txn) return;
    for (const ev of txn.awaiting) {
      if (!ev.settled) {
        ev.settled = true;
        ev.reject(err);
      }
    }
  }

  /** One of this object's sockets is gone. */
  dropSocket(ws: PortableWebSocket): void {
    this.sockets.delete(ws);
    if (this.sockets.size === 0) this.opts.onSocketsGone?.();
  }
  /** Nothing is connected, running, waiting or uncommitted. */
  get idle(): boolean {
    return this.state === "ready" && this.sockets.size === 0 && this.active.size === 0 && this.queue.length === 0 && this.txn === null;
  }

  health() {
    return {
      name: this.name,
      state: this.state,
      reason: this.reason,
      generation: this.generation,
      inflight: this.active.size,
      inflightKinds: [...this.active].map((e) => e.kind),
      queued: this.queue.length,
      txnOpen: this.txn !== null,
      pendingOutputs: this.txn?.outputs.length ?? 0,
      sockets: this.sockets.size,
      pragmas: this.pragmas,
      events: this.metrics.events,
      commits: this.metrics.commits,
      emptyCommits: this.metrics.emptyCommits,
      resets: this.metrics.resets,
      maxInflight: this.metrics.maxInflight,
      lastCommitAt: this.metrics.lastCommitAt,
      alarm: this.state === "ready" ? this.alarmRow() : null,
      alarmRunning: this.alarmRunning,
      alarmRuns: this.metrics.alarmRuns,
      alarmFailures: this.metrics.alarmFailures,
      lastAlarmError: this.lastAlarmError,
    };
  }

  /** Where its database is (null: in memory) */
  get file(): string | null { return this.opts.file; }
  /** Its database's log emptied (disk-gate.ts emptyLog); false: not now.  A refused object's files stay as they are. */
  emptyLog(): boolean {
    return this.state === "refused" || this.state === "closed" || (this.state === "ready" && !!this.db && emptyLog(this.db));
  }

  /** A clean shutdown: what is uncommitted commits; queued events are refused. */
  close(): void {
    if (this.state === "ready") this.commitNow();
    this.state = "closed";
    this.failQueued();
    try {
      this.db?.close(false);
    } catch {}
    this.db = null;
  }
}

function defaultFailStop(why: string): never {
  console.error(`portable runtime: fail-stop: ${why}`);
  // (SIGKILL, not exit: an exit closes every database, and closing checkpoints)
  process.kill(process.pid, "SIGKILL");
  throw new Error("unreachable");
}

// ---- the server class's ctx

export class PortableWebSocket {
  readyState = 1;
  /** the connection is gone and the object is hearing of it (webSocketClose) */
  leaving = false;
  private attachment: unknown = null;
  gen: number;
  /** raw operations released before the transport attached the connection (a WebSocketPair's server end) */
  private pending: Array<(raw: RawSocket) => void> = [];
  constructor(
    private actor: PortableActor | null,
    private raw: RawSocket | null,
    readonly tags: string[] = [],
  ) {
    this.gen = actor?.generation ?? -1;
  }
  /** acceptWebSocket: this socket belongs to `actor`'s instance of generation `gen`. */
  bind(actor: PortableActor, gen: number): void {
    this.actor = actor;
    this.gen = gen;
  }
  /** The transport's connection, once upgraded. */
  attachRaw(raw: RawSocket): void {
    this.raw = raw;
    for (const f of this.pending.splice(0)) f(raw);
  }
  get owner(): PortableActor | null {
    return this.actor;
  }
  private rawDo(f: (raw: RawSocket) => void): void {
    if (this.raw) f(this.raw);
    else this.pending.push(f);
  }
  /** bytes sent that still wait on a commit (or on the connection) */
  private unsent = 0;
  private dropped = false;
  /**
   * The bytes sent that wait for the peer to read, Infinity once the transport dropped a message.  A Worker's
   * WebSocket has no such property (there it's undefined): code that runs on both must allow for that.
   */
  get bufferedAmount(): number {
    return this.dropped ? Infinity : this.unsent + (this.raw?.buffered?.() ?? 0);
  }
  send(data: string | ArrayBuffer | Uint8Array): void {
    if (this.readyState !== 1) throw new Error("WebSocket is not open");
    if (!this.actor) throw new Error("WebSocket is not accepted");
    const n = Buffer.byteLength(data as string);
    this.unsent += n;
    this.actor.output(() => this.rawDo((r) => {
      this.unsent -= n;
      if (r.send(data) === false) this.dropped = true;
    }), this.gen);
  }
  close(code?: number, reason?: string): void {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    if (!this.actor) return this.closeRaw(code, reason);
    this.actor.output(() => this.closeRaw(code, reason), this.gen);
  }
  /**
   * The runtime's own close (refusal, reset): not gated, nothing is revealed.  It goes through even when the class
   * already asked for a close that is still waiting on a commit (CLOSING is not closed).
   */
  closeNow(code: number, reason: string): void {
    this.readyState = 2;
    this.closeRaw(code, reason);
  }
  /** Let go of the connection at once: a peer that never answers a close would keep it, and what it had sent of an
   *  unfinished message, for some seconds more.  The peer sees 1006, not a reason. */
  dropNow(): void {
    this.readyState = 2;
    this.closeRaw(1006, "", true);
  }
  /** whether the underlying socket was closed: once only */
  private rawClosed = false;
  private closeRaw(code?: number, reason?: string, drop = false): void {
    if (this.rawClosed) return;
    this.rawClosed = true;
    this.readyState = 3;
    this.rawDo((r) => {
      try {
        if (drop && r.terminate) r.terminate();
        else r.close(code, reason);
      } catch {}
    });
  }
  serializeAttachment(v: unknown): void {
    this.attachment = structuredClone(v);
  }
  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment);
  }
}

export class PortableState {
  readonly id: { name: string; toString(): string; equals(o: { toString(): string }): boolean };
  readonly storage: PortableStorage;
  private barriers: Promise<unknown>[] = [];
  private background = new Set<Promise<unknown>>();
  constructor(
    private actor: PortableActor,
    readonly gen: number,
  ) {
    const name = actor.name;
    this.id = { name, toString: () => name, equals: (o) => o.toString() === name };
    this.storage = new PortableStorage(actor, gen);
  }
  blockConcurrencyWhile<T>(f: () => Promise<T>): Promise<T> {
    const p = this.actor.blockWhile(f, this.gen);
    this.barriers.push(p);
    return p;
  }
  /** The constructor's barriers, awaited by construction. */
  async blocked(): Promise<void> {
    while (this.barriers.length) await this.barriers.shift();
  }
  /** This instance's outbound gate, for its bindings (D1, other objects, fetch): fails once the instance is retired. */
  beforeOutbound(what = ""): void {
    this.actor.beforeOutbound(this.gen, what);
  }
  afterOutbound(what = ""): void {
    this.actor.afterOutbound(what);
  }
  waitUntil(p: Promise<unknown>): void {
    this.background.add(p);
    p.catch((e) => console.error(`${this.actor.name}: background task failed`, e)).finally(() => this.background.delete(p));
  }
  acceptWebSocket(ws: PortableWebSocket, tags: string[] = []): void {
    if (!(ws instanceof PortableWebSocket)) throw new Error("acceptWebSocket: not a portable socket");
    if (ws.owner === null) ws.bind(this.actor, this.gen);
    ws.tags.push(...tags);
    this.actor.sockets.add(ws);
  }
  /** The open sockets, and those whose close event is being handled (as on Workers: webSocketClose finds its own here) */
  getWebSockets(tag?: string): PortableWebSocket[] {
    return [...this.actor.sockets].filter((s) => (s.readyState <= 1 || s.leaving) && (!tag || s.tags.includes(tag)));
  }
  getTags(ws: PortableWebSocket): string[] {
    return ws.tags.slice();
  }
  abort(reason?: string): never {
    throw new Error(`abort: ${reason ?? ""}`);
  }
}

const kvValue = (r: Row): unknown => {
  if (r.json !== null) return JSON.parse(String(r.json));
  const b = r.bytes as Uint8Array;
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

export class PortableStorage {
  readonly sql: PortableSqlStorage;
  constructor(
    private actor: PortableActor,
    private gen: number,
  ) {
    this.sql = new PortableSqlStorage(() => actor.database, () => actor.statement(gen));
  }
  transactionSync<T>(f: () => T): T {
    return this.actor.transactionSync(f, this.gen);
  }
  async transaction<T>(f: (txn: unknown) => Promise<T>): Promise<T> {
    return f(this);
  }
  async sync(): Promise<void> {
    this.actor.syncNow(this.gen);
  }
  async getAlarm(): Promise<number | null> {
    this.actor.statement(this.gen);
    const row = this.actor.database.query("SELECT at FROM _cf_portable_alarm WHERE id = 1").get() as Row | null;
    return row ? Number(row.at) : null;
  }
  setAlarm(at: number | Date): Promise<void> {
    this.actor.statement(this.gen);
    const t = typeof at === "number" ? at : at.getTime();
    this.actor.database.query("INSERT INTO _cf_portable_alarm (id, at, retries) VALUES (1, ?, 0) ON CONFLICT(id) DO UPDATE SET at = excluded.at, retries = 0").run(t);
    this.actor.noteAlarm();
    return Promise.resolve();
  }
  deleteAlarm(): Promise<void> {
    this.actor.statement(this.gen);
    this.actor.database.run("DELETE FROM _cf_portable_alarm WHERE id = 1");
    this.actor.noteAlarm();
    return Promise.resolve();
  }
  // (the key-value calls of a SQLite-backed Durable Object, as far as the server classes here use them: a value is JSON or
  // an ArrayBuffer, a list is by prefix, in key order.  Each settles without giving the event loop a turn, so no other
  // event comes between one and what follows it, as Workers' input gate has it)
  private kv() {
    this.actor.statement(this.gen);
    const db = this.actor.database;
    db.run("CREATE TABLE IF NOT EXISTS _portable_kv (key TEXT PRIMARY KEY, json TEXT, bytes BLOB) WITHOUT ROWID");
    return db;
  }
  async get<T = unknown>(key: string): Promise<T | undefined> {
    const r = this.kv().query("SELECT json, bytes FROM _portable_kv WHERE key = ?").get(key) as Row | null;
    return r ? (kvValue(r) as T) : undefined;
  }
  put(entries: Record<string, unknown>): Promise<void>;
  put(key: string, value: unknown): Promise<void>;
  async put(a: string | Record<string, unknown>, value?: unknown): Promise<void> {
    const q = this.kv().query("INSERT INTO _portable_kv (key, json, bytes) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json, bytes = excluded.bytes");
    for (const [k, v] of typeof a === "string" ? [[a, value] as const] : Object.entries(a)) {
      if (v instanceof ArrayBuffer) q.run(k, null, new Uint8Array(v));
      else {
        const json = JSON.stringify(v);
        if (json === undefined || ArrayBuffer.isView(v)) throw new TypeError(`storage.put(${k}): a JSON value or an ArrayBuffer`);
        q.run(k, json, null);
      }
    }
  }
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  async delete(a: string | string[]): Promise<boolean | number> {
    const q = this.kv().query("DELETE FROM _portable_kv WHERE key = ?");
    if (typeof a === "string") return q.run(a).changes > 0;
    let n = 0;
    for (const k of a) n += q.run(k).changes;
    return n;
  }
  async list<T = unknown>({ prefix = "", ...rest }: { prefix?: string } = {}): Promise<Map<string, T>> {
    if (Object.keys(rest).length) throw new Error(`storage.list: only a prefix here, not ${Object.keys(rest)}`);
    const rows = this.kv().query("SELECT key, json, bytes FROM _portable_kv WHERE key >= ?1 AND substr(key, 1, length(?1)) = ?1 ORDER BY key").all(prefix) as Row[];
    return new Map(rows.map((r) => [String(r.key), kvValue(r) as T]));
  }
  async deleteAll(): Promise<void> {
    this.actor.statement(this.gen);
    const db = this.actor.database;
    const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_cf_portable_alarm'").all() as Row[]).map((r) => String(r.name));
    for (const t of tables) db.run(`DROP TABLE IF EXISTS "${t.replace(/"/g, '""')}"`);
    db.run("DELETE FROM _cf_portable_alarm");
    this.actor.noteAlarm();
  }
}
