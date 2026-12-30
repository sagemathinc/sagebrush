// The objects of one portable server process: each named object opened once,
// on first use, from its own SQLite file; and the alarm index, through which
// alarms that came due while the process was down run at startup without any
// request waking their object.
//
// The index (runtime.sqlite in the state directory, synchronous=FULL) is a
// superset, kept in two phases.  Before an object's COMMIT that changes its
// alarm, the index is only widened: an entry is added or moved earlier, never
// deleted or moved later, so whether the COMMIT happens or not, the alarm
// that is then stored is covered.  After the COMMIT, and after every open, the
// entry is set exactly.  So an entry may be stale (early, or for an alarm that
// is gone) but never missing; a stale one wakes its object, which then reads
// its own alarm.
//
// Its table is `object_alarms`.  Builds before December 23, 2026 kept theirs in
// `alarms`.  They can't see an alarm a newer build stored (actor.ts,
// renameAlarm), so when one ran again on newer data it removed the entry of
// each such object it opened.  `object_alarms` is a table they don't know:
// nothing of it is lost, and after the next upgrade those alarms run.  What
// `alarms` holds is taken in at every start, and an entry leaves it once this
// build has opened its object.

import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PortableActor, type ActorOptions, type PortableState, type RuntimeHooks } from "./actor";
import { emptyLog, fsyncPath, gate, openDatabase, syncNew } from "./disk-gate";

export interface ClassDef {
  /** Construct the server class for one object, given its state (and its object, for gated bindings). */
  construct: (state: PortableState, actor: PortableActor) => object;
  /**
   * Its objects live in memory only: no file, no alarm in the index, and each is let go once nothing is connected to it.
   * For a class whose state is about its sockets (the relay's HostRelay): they end with the process, and so does it.
   * Whoever asks for such an object by a name of their own choosing costs the site no file and no disk write.
   */
  memory?: boolean;
}

export interface RuntimeOptions {
  dataDir: string;
  stateDir: string;
  classes: Record<string, ClassDef>;
  hooks?: RuntimeHooks;
  busyTimeoutMs?: number;
  groupCommit?: boolean;
  countWrites?: boolean;
}

const digest = (name: string) => createHash("sha256").update(name).digest("hex");
const MAX_TIMER_MS = 3_600_000;
/** The index couldn't be read: looked at again after this long */
const INDEX_RETRY_MS = 5000;

export class PortableRuntime {
  readonly index: Database;
  private actors = new Map<string, Promise<PortableActor>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerAt = Infinity;
  private firing = false;
  private closed = false;
  /** objects refused in this process: their index entries stay, for after an operator's clearance and a restart */
  private parked = new Set<string>();
  readonly alarmLog: Array<{ actor: string; at: number; ran: number; outcome: string }> = [];

  constructor(private opts: RuntimeOptions) {
    mkdirSync(opts.stateDir, { recursive: true });
    this.index = openDatabase(join(opts.stateDir, "runtime.sqlite"));
    this.index.run("PRAGMA journal_mode=WAL");
    syncNew(join(opts.stateDir, "runtime.sqlite"));
    this.index.run("PRAGMA synchronous=FULL");
    {
      const r = this.index.query("SELECT * FROM pragma_journal_mode(), pragma_synchronous()").get() as { journal_mode: string; synchronous: number };
      if (r.journal_mode !== "wal" || Number(r.synchronous) !== 2) throw new Error(`runtime.sqlite: pragmas not in effect: ${JSON.stringify(r)}`);
    }
    for (const t of ["object_alarms", "alarms"]) this.index.run(`CREATE TABLE IF NOT EXISTS ${t} (class TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (class, name))`);
    this.index.run("INSERT INTO object_alarms (class, name, at) SELECT class, name, at FROM alarms WHERE true ON CONFLICT (class, name) DO UPDATE SET at = min(at, excluded.at)");
  }

  /** Where an object's database lives: by class and a digest of its name. */
  file(cls: string, name: string): string {
    return join(this.opts.dataDir, "objects", cls, digest(name) + ".sqlite");
  }

  /** The object, opened (once) on first use. */
  get(cls: string, name: string): Promise<PortableActor> {
    const key = `${cls}\u0000${name}`;
    let p = this.actors.get(key);
    if (!p) {
      const def = this.opts.classes[cls];
      if (!def) throw new Error(`no class ${cls}`);
      const options: ActorOptions = {
        name,
        file: def.memory ? null : this.file(cls, name),
        stateDir: this.opts.stateDir,
        hooks: this.opts.hooks,
        busyTimeoutMs: this.opts.busyTimeoutMs,
        groupCommit: this.opts.groupCommit,
        countWrites: this.opts.countWrites,
        construct: (state) => def.construct(state, actor),
        onAlarm: def.memory
          ? (at, phase) => (phase === "exact" ? this.memoryAlarm(actor, at) : undefined)
          : (at, phase) => (phase === "widen" ? this.widenAlarm(cls, name, at) : this.indexAlarm(cls, name, at)),
        onSocketsGone: def.memory ? () => this.letGo(key, actor) : undefined,
      };
      const actor = new PortableActor(options);
      this.opened.add(actor);
      p = actor.open().then(() => actor);
      this.actors.set(key, p);
    }
    return p;
  }

  /** The timers of the memory classes' alarms (none is in the index: it's for what a restart must still run) */
  private timers = new Map<PortableActor, ReturnType<typeof setTimeout>>();
  private memoryAlarm(actor: PortableActor, at: number | null, minDelay = 0): void {
    clearTimeout(this.timers.get(actor));
    this.timers.delete(actor);
    if (at === null || actor.state === "closed" || actor.state === "refused") return;
    this.timers.set(actor, setTimeout(async () => {
      this.timers.delete(actor);
      const outcome = await actor.runAlarm();
      // (run, or failed: its commit has set the next one; early, or an alarm running already: looked at again)
      if ((outcome === "later" || outcome === "busy") && !this.timers.has(actor)) this.memoryAlarm(actor, actor.alarmRow()?.at ?? null, outcome === "busy" ? 1000 : 0);
    }, Math.min(MAX_TIMER_MS, Math.max(minDelay, at - Date.now()))));
  }
  /** A memory class's object with nothing connected goes, a moment later (what is still running finishes first). */
  private letGo(key: string, actor: PortableActor): void {
    setTimeout(() => {
      if (actor.sockets.size > 0 || !this.opened.has(actor)) return;
      if (actor.state === "opening" || (actor.state === "ready" && !actor.idle)) return this.letGo(key, actor);
      this.actors.delete(key);
      this.opened.delete(actor);
      this.memoryAlarm(actor, null);
      actor.close();
    }, 100);
  }

  /** Run `f` on every open object of a class, one event each. */
  async each(cls: string, f: (instance: object) => unknown): Promise<void> {
    await Promise.all([...this.actors].filter(([k]) => k.startsWith(`${cls}\u0000`)).map(async ([, p]) => {
      const actor = await p;
      if (actor.state === "ready") await actor.submit("rpc", () => f(actor.instance!));
    }));
  }

  /** Before a COMMIT: the index gains `at`, or keeps an earlier entry; nothing is deleted or moved later. */
  private widenAlarm(cls: string, name: string, at: number | null): void {
    if (at === null) return;
    this.index.query("INSERT INTO object_alarms (class, name, at) VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = min(at, excluded.at)").run(cls, name, at);
    if (at < this.timerAt) this.schedule();
  }

  /** Record an object's alarm in the index exactly, durably (null: none): after its COMMIT, or after an open. */
  private indexAlarm(cls: string, name: string, at: number | null): void {
    if (at === null) this.index.query("DELETE FROM object_alarms WHERE class = ? AND name = ?").run(cls, name);
    else this.index.query("INSERT INTO object_alarms (class, name, at) VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = excluded.at").run(cls, name, at);
    // (an older build's entry, now covered above; without one nothing is written)
    this.index.query("DELETE FROM alarms WHERE class = ? AND name = ?").run(cls, name);
    if (at !== null && at < this.timerAt) this.schedule();
  }

  /** Start dispatching: every alarm in the index, the overdue ones at once. */
  start(): void {
    this.schedule();
  }

  private schedule(minDelay = 0): void {
    const rows = this.index.query("SELECT class, name, at FROM object_alarms ORDER BY at").all() as { class: string; name: string; at: number }[];
    const next = rows.find((r) => !this.parked.has(`${r.class}\u0000${r.name}`));
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerAt = Infinity;
    if (!next) return;
    const at = Math.max(next.at, Date.now() + minDelay);
    this.timerAt = at;
    this.timer = setTimeout(() => void this.fire(), Math.min(MAX_TIMER_MS, Math.max(0, at - Date.now())));
  }

  /** Run every due alarm; each object's own stored alarm decides, the index only points at it. */
  private async fire(): Promise<void> {
    this.timer = null;
    this.timerAt = Infinity;
    if (this.firing) return;
    this.firing = true;
    try {
      const due = (this.index.query("SELECT class, name, at FROM object_alarms WHERE at <= ? ORDER BY at").all(Date.now()) as { class: string; name: string; at: number }[]).filter((d) => !this.parked.has(`${d.class}\u0000${d.name}`));
      await Promise.all(due.map(async (d) => {
        let outcome = "refused";
        try {
          const actor = await this.get(d.class, d.name);
          outcome = await actor.runAlarm();
          // (the index again from the object's own alarm: none, a later one, or the next retry)
          if (actor.state === "ready") this.indexAlarm(d.class, d.name, actor.alarmRow()?.at ?? null);
          else if (actor.state === "refused" || actor.state === "closed") {
            this.parked.add(`${d.class}\u0000${d.name}`);
            outcome = `${actor.state}: ${actor.reason}`;
          } else if (outcome === "busy") outcome = `busy (${actor.state})`;
        } catch (e) {
          outcome = `error: ${(e as Error).message}`;
        }
        if (this.alarmLog.length < 1000) this.alarmLog.push({ actor: d.name, at: d.at, ran: Date.now(), outcome });
      }));
      this.firing = false;
      // (an alarm still due here was busy, already running or its object opening: looked at again in a second, never in a loop)
      this.schedule(1000);
    } catch (e) {
      this.firing = false;
      this.indexFailed(e);
    }
  }

  /** The timer's own read of the index failed, and nobody is waiting for it: an error left to itself would end the
   * process.  After a disk error the site is stopped as it is (disk-gate.ts); else the alarms are looked at again */
  private indexFailed(e: unknown): void {
    if (this.closed || gate()?.poisoned) return;
    console.error(`sagebrush: the alarms' index couldn't be read (${(e as Error)?.message ?? e}): tried again in ${INDEX_RETRY_MS / 1000} seconds`);
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = Date.now() + INDEX_RETRY_MS;
    this.timer = setTimeout(() => void this.fire(), INDEX_RETRY_MS);
  }

  /** Totals over the objects open now (cheap: no per-object detail). */
  async totals() {
    const t = { objects: 0, ready: 0, refused: 0, commits: 0, writeCommits: 0, emptyCommits: 0, events: 0, resets: 0, sockets: 0, inflight: 0 };
    for (const p of this.actors.values()) {
      const a = await p.catch(() => null);
      if (!a) continue;
      t.objects++;
      if (a.state === "ready") t.ready++;
      if (a.state === "refused") t.refused++;
      t.commits += a.metrics.commits;
      t.writeCommits += a.metrics.writeCommits;
      t.emptyCommits += a.metrics.emptyCommits;
      t.events += a.metrics.events;
      t.resets += a.metrics.resets;
      t.sockets += a.sockets.size;
      t.inflight += a.health().inflight;
    }
    return t;
  }

  async health() {
    const actors = await Promise.all([...this.actors.values()].map((p) => p.then((a) => a.health(), (e) => ({ error: String(e) }))));
    const alarms = this.index.query("SELECT class, name, at FROM object_alarms ORDER BY at").all() as { class: string; name: string; at: number }[];
    const now = Date.now();
    return {
      actors,
      alarms: { indexed: alarms.length, overdue: alarms.filter((a) => a.at <= now).length, parked: this.parked.size, next: alarms[0]?.at ?? null, entries: alarms.slice(0, 20) },
      alarmLog: this.alarmLog.slice(-50),
      green: actors.every((a) => (a as { state?: string }).state === "ready"),
    };
  }

  /**
   * A stub for an object, as `namespace.get(id)` gives it: each method call is one RPC event on the object, its
   * arguments and answer structured-cloned (no shared references cross); `fetch(request)` is one fetch event, whose
   * Response (a socket upgrade included) comes back as it is.  Called from inside another object (`caller`), the call
   * is outbound for the caller: its earlier writes are durable before the call starts.
   */
  stub(cls: string, name: string, caller?: OutboundGate): Record<string, unknown> {
    const call = async (method: string, args: unknown[]): Promise<unknown> => {
      const what = `${cls}.${method}`;
      caller?.beforeOutbound(what);
      const actor = await this.get(cls, name);
      const isFetch = method === "fetch";
      const input = isFetch ? [args[0] instanceof Request ? args[0] : new Request(args[0] as string, args[1] as RequestInit)] : structuredClone(args);
      const out = await actor.submit(isFetch ? "fetch" : "rpc", () => {
        const inst = actor.instance as Record<string, unknown> | null;
        const f = inst?.[method];
        if (typeof f !== "function") throw new TypeError(`${cls} has no method ${method}`);
        return (f as (...a: unknown[]) => unknown).apply(inst, input);
      });
      caller?.afterOutbound(what);
      // (asked something without a socket, as a revoke is)
      if (this.opts.classes[cls].memory && actor.sockets.size === 0) this.letGo(`${cls}\u0000${name}`, actor);
      return isFetch ? out : structuredClone(out);
    };
    const id = portableId(name);
    return new Proxy({} as Record<string, unknown>, {
      get(_, k) {
        if (k === "then" || typeof k === "symbol") return undefined;
        if (k === "id") return id;
        if (k === "name") return name;
        return (...args: unknown[]) => call(k, args);
      },
    });
  }

  /** A Durable Object namespace binding for class `cls`; `caller`: the object whose code will use it. */
  namespace(cls: string, caller?: OutboundGate): PortableNamespace {
    return new PortableNamespace(this, cls, caller);
  }

  /**
   * Every object's log emptied (disk-gate.ts emptyLog), also one's that a server killed before left and nothing has opened
   * since: how many aren't, now.  A refused object's files are left as they are, for the operator, and not counted.
   */
  emptyLogs(): number {
    const open = new Map([...this.opened].filter((a) => a.file).map((a) => [a.file!, a])), root = join(this.opts.dataDir, "objects");
    const refused = new Set(readdirSync(this.opts.stateDir).filter((f) => /^refused-[0-9a-f]+\.json$/.test(f)).map((f) => digest(Buffer.from(f.slice(8, -5), "hex").toString())));
    let left = 0;
    for (const cls of existsSync(root) ? readdirSync(root) : []) for (const f of readdirSync(join(root, cls))) {
      if (!f.endsWith(".sqlite-wal") || statSync(join(root, cls, f)).size === 0) continue;
      const file = join(root, cls, f.slice(0, -4)), actor = open.get(file);
      if (actor) { if (!actor.emptyLog()) left++; continue; }
      if (refused.has(f.slice(0, -11)) || !existsSync(file)) continue;
      // (as an object opens: what a dead writer may have left in the page cache is made durable before anything reads it)
      try {
        for (const p of [file + "-wal", file]) fsyncPath(p);
        const db = openDatabase(file);
        try {
          db.run("PRAGMA synchronous=FULL");
          if (!emptyLog(db)) left++;
        } finally {
          db.close();
        }
      } catch (e) {
        // (one that can't be read holds up nobody's deletion: said, and left as it is)
        if (gate()?.poisoned) throw e;
        console.error(`sagebrush: ${cls}/${f}: its log couldn't be emptied: ${(e as Error).message}`);
      }
    }
    return left;
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const t of this.timers.values()) clearTimeout(t);
    this.index.close();
  }

  /** A clean shutdown (SIGTERM): every object's pending group commit committed, its database closed; then the index's */
  closeAll(): void {
    for (const a of this.opened) a.close();
    this.close();
  }
  private opened = new Set<PortableActor>();
}

/** What gates an object's outbound calls (its PortableState). */
export interface OutboundGate {
  beforeOutbound(what: string): void;
  afterOutbound(what: string): void;
}

export function portableId(name: string): { name: string; toString(): string; equals(o: { toString(): string }): boolean } {
  return { name, toString: () => name, equals: (o) => o.toString() === name };
}

export class PortableNamespace {
  constructor(
    private readonly rt: PortableRuntime,
    readonly cls: string,
    private readonly caller?: OutboundGate,
  ) {}
  idFromName(name: string) {
    return portableId(name);
  }
  idFromString(s: string) {
    return portableId(s);
  }
  newUniqueId() {
    return portableId(randomBytes(32).toString("hex"));
  }
  get(id: { toString(): string }) {
    return this.rt.stub(this.cls, id.toString(), this.caller);
  }
  getByName(name: string) {
    return this.get(portableId(name));
  }
}
