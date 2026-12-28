// The site's disk gate: one per server process (one site).  After a write whose outcome on disk is unknown, nothing is
// read or written again until the machine has rebooted and every database has passed integrity_check.
//
// - The record, state/disk-state.json (written whole: temp file, fsync, rename, directory fsync), says "clean",
//   "armed" or "poisoned", with the boot it was written in.  A server starts only on a readable record that says
//   "clean" (recovery() below): a missing or unreadable one counts as unclean, so deleting it clears nothing.
// - Armed before the first statement after idle (any statement on any of the site's databases, and any bucket write):
//   if a process dies while armed, a write may have been in flight.  Cleared ("clean") after 2 s with no statement and
//   no open transaction.  If the record can't be armed, the statement doesn't run.
// - Poisoned on a disk error: SQLite's I/O, full, corrupt and not-a-database results, a failed fsync, ENOSPC, EDQUOT,
//   EIO, EROFS; and on any BEGIN or COMMIT failure but a lock conflict (actor.ts).  From then on every statement and
//   every request is refused, and no database is closed, rolled back or checkpointed: the handles stay open in
//   `held` until the process ends, which it does by SIGKILL (an exit would close them, and SQLite checkpoints on
//   close: measured with Bun 1.4.4).  A full disk first gives back state/reserve (made at init), so the record fits.
// - recovery(): a record that isn't "clean" is accepted in a later boot (/proc/sys/kernel/random/boot_id), after every
//   database passes PRAGMA integrity_check in a child process (cli.ts integrity).  In the same boot only an "armed" one
//   (a server killed while writing, no disk error seen) can be, and only once every file on the disk has been compared
//   with the kernel's cache too (disk-compare.ts), so that the check sees what it would see after a reboot.
import { Database, type Statement } from "bun:sqlite";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isProbe, uptime, type Armed, type Compared } from "./disk-compare.ts";
import { writeAll } from "./write-all.ts";

export type DiskState = "clean" | "armed" | "poisoned";
export interface DiskRecord {
  state: DiskState;
  boot_id: string;
  at: string;
  /** "armed": how long the machine had been up then (s): whether the clock was set back since (disk-compare.ts).  Left
   * out once a server saw the clock earlier than `at`: a file's time then says nothing, even if the clock is right again */
  up?: number;
  reason?: string;
}

/** Work refused before it ran, by the stopped site or by one of its objects (actor.ts: ActorRefused, ActorRetry) */
export class Refused extends Error {
  readonly retryable = true;
}

/** The site stopped after a disk error: every request is refused (503) until a reboot and a clean integrity check. */
export class DiskPoisoned extends Refused {
  constructor(readonly reason: string) {
    super(`the site stopped after a disk error: ${reason}`);
  }
}

const RESERVE_BYTES = 1 << 20;
const IDLE_MS = 2000;
/** The clock this much earlier than the record's time: files written now may look older than it (less is in the margin
 * the comparison keeps, disk-compare.ts) */
const CLOCK_BACK_MS = 5 * 60_000;
// (SQLite's primary result codes: SQLITE_IOERR, SQLITE_CORRUPT, SQLITE_FULL, SQLITE_NOTADB)
const SQLITE_DISK = new Set([10, 11, 13, 26]);
const ERRNO_DISK = new Set(["ENOSPC", "EDQUOT", "EIO", "EROFS"]);
const FULL = /^(SQLITE_FULL|ENOSPC|EDQUOT)/;

/** Whether an error is the disk's: its outcome on disk unknown, so the site must stop */
export function isDiskError(e: unknown): boolean {
  const x = e as { code?: unknown; errno?: unknown; syscall?: unknown };
  if (typeof x?.code === "string") {
    if (/^SQLITE_(IOERR|CORRUPT|FULL|NOTADB)/.test(x.code)) return true;
    if (ERRNO_DISK.has(x.code)) return true;
    if (x.syscall === "fsync" || x.syscall === "fdatasync") return true;
  }
  return typeof x?.errno === "number" && typeof x?.code === "string" && x.code.startsWith("SQLITE_") && SQLITE_DISK.has(x.errno & 0xff);
}

/** This boot's id; tests may set another, but only from source, never in the compiled server */
export function bootId(): string {
  const test = process.env.SAGEBRUSH_TEST_BOOT_ID;
  if (test && !Bun.main.startsWith("/$bunfs/")) return test;
  return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
}

export function fsyncPath(path: string): void {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Written whole: temp file, fsync, rename, directory fsync */
export function writeRecord(stateDir: string, r: DiskRecord): void {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = join(stateDir, "disk-state.json");
  const tmp = file + ".tmp";
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeAll(fd, JSON.stringify(r) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, file);
  fsyncPath(stateDir);
}

/** The record, or null if there is none or it can't be read */
export function readRecord(stateDir: string): DiskRecord | null {
  try {
    const r = JSON.parse(readFileSync(join(stateDir, "disk-state.json"), "utf8")) as DiskRecord;
    return r && ["clean", "armed", "poisoned"].includes(r.state) && typeof r.boot_id === "string" ? r : null;
  } catch {
    return null;
  }
}

/** The space a full disk gives back for the record: made at init (and at start if missing), zeros, fsynced */
export function makeReserve(stateDir: string): void {
  const file = join(stateDir, "reserve");
  if (existsSync(file)) return;
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const fd = openSync(file + ".tmp", "w", 0o600);
  try {
    writeAll(fd, new Uint8Array(RESERVE_BYTES));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(file + ".tmp", file);
  fsyncPath(stateDir);
}

/** The record while init makes the databases: "armed", as any server's that is writing.  An init that is cut short leaves
 * it so, and what is there is checked before it is served */
export function siteBegun(stateDir: string): void {
  makeReserve(stateDir);
  writeRecord(stateDir, { state: "armed", boot_id: bootId(), at: new Date().toISOString(), up: uptime() ?? undefined });
}

/** A fresh site's record ("clean", this boot) and reserve: init, and a start on a directory with no database yet */
export function freshSite(stateDir: string): void {
  makeReserve(stateDir);
  writeRecord(stateDir, { state: "clean", boot_id: bootId(), at: new Date().toISOString() });
}

export interface GateTestHooks {
  /** before a statement or a bucket write: may throw an error, as the disk would (tests only) */
  fault?(where: "statement" | "bucket" | "record", sql?: string): void;
  /** the clock (tests only) */
  now?(): number;
  /** instead of the SIGKILL that ends a poisoned or failed process (tests in-process) */
  kill?(why: string): void;
}

export class DiskGate {
  state: DiskState = "clean";
  reason = "";
  /** every database the site opened: held until the process ends, never collected (or closed) once poisoned */
  readonly held: Database[] = [];
  private last = 0;
  /** the armed record's time, null once it says that the clock was set back */
  private armedAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  readonly metrics = { arms: 0, clears: 0 };

  constructor(
    readonly stateDir: string,
    readonly hooks: GateTestHooks = {},
  ) {}

  get poisoned(): boolean {
    return this.state === "poisoned";
  }

  /** Before a statement, or a bucket write: refused once poisoned; the record armed first after idle */
  enter(where: "statement" | "bucket" = "statement", sql?: string): void {
    if (this.poisoned) throw new DiskPoisoned(this.reason);
    this.last = performance.now();
    if (this.state !== "armed") {
      try {
        this.hooks.fault?.("record");
        const now = this.now();
        writeRecord(this.stateDir, { state: "armed", boot_id: bootId(), at: new Date(now).toISOString(), up: uptime() ?? undefined });
        this.armedAt = now;
      } catch (e) {
        throw this.poison(`the record couldn't be armed: ${(e as Error).message}`, e);
      }
      this.state = "armed";
      this.metrics.arms++;
    }
    this.watchClock();
    if (!this.timer) this.timer = setTimeout(() => this.idle(), IDLE_MS);
    try {
      this.hooks.fault?.(where, sql);
    } catch (e) {
      throw this.observe(e);
    }
  }

  /** An error from a statement or a bucket write: poisons the site if it is the disk's; returns what to throw */
  observe(e: unknown): unknown {
    return isDiskError(e) ? this.poison((e as Error).message ?? String(e), e) : e;
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  /** The clock set back to before the record's time, seen before a write and every 2 s while armed: recorded, so that a
   * comparison trusts no file's time (disk-compare.ts), also when the clock has been set right again by then */
  private watchClock(): void {
    if (this.armedAt === null || this.now() >= this.armedAt - CLOCK_BACK_MS) return;
    try {
      this.hooks.fault?.("record");
      writeRecord(this.stateDir, { state: "armed", boot_id: bootId(), at: new Date(this.armedAt).toISOString() });
    } catch (e) {
      throw this.poison(`the record couldn't be written: ${(e as Error).message}`, e);
    }
    this.armedAt = null;
  }

  private idle(): void {
    this.timer = null;
    if (this.state !== "armed") return;
    try {
      this.watchClock();
    } catch {
      return; // (poisoned, and said)
    }
    const wait = IDLE_MS - (performance.now() - this.last);
    if (wait > 0 || this.held.some((d) => d.inTransaction)) {
      this.timer = setTimeout(() => this.idle(), Math.max(wait, 50));
      return;
    }
    try {
      this.hooks.fault?.("record");
      writeRecord(this.stateDir, { state: "clean", boot_id: bootId(), at: new Date().toISOString() });
    } catch (e) {
      this.poison(`the record couldn't be cleared: ${(e as Error).message}`, e);
      return;
    }
    this.state = "clean";
    this.metrics.clears++;
  }

  /**
   * Stop the site: recorded durably (a full disk first gives back the reserve), then every statement and request is
   * refused.  Nothing is closed.  If even the record can't be written, the process ends now (SIGKILL).
   */
  poison(reason: string, cause?: unknown): DiskPoisoned {
    if (this.poisoned) return new DiskPoisoned(this.reason);
    this.state = "poisoned";
    this.reason = reason;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    console.error(`sagebrush: the site stopped after a disk error: ${reason}`);
    const code = String((cause as { code?: unknown })?.code ?? "");
    try {
      if (FULL.test(code) && existsSync(join(this.stateDir, "reserve"))) {
        unlinkSync(join(this.stateDir, "reserve"));
        fsyncPath(this.stateDir);
      }
      writeRecord(this.stateDir, { state: "poisoned", boot_id: bootId(), at: new Date().toISOString(), reason });
    } catch (e) {
      this.kill(`the disk error couldn't be recorded (${(e as Error).message}) after: ${reason}`);
    }
    return new DiskPoisoned(reason);
  }

  /** The process ends without closing (so without checkpointing) any database */
  kill(why: string): void {
    console.error(`sagebrush: stopping at once: ${why}`);
    if (this.hooks.kill) return this.hooks.kill(why);
    process.kill(process.pid, "SIGKILL");
  }

  /**
   * A clean shutdown (SIGTERM, after every pending commit): each database closed, its errors seen, then "clean".  A
   * gate that never armed the record leaves it as it found it (a command that refused before writing anything).
   */
  closeAll(): void {
    if (this.poisoned) return this.kill(`a shutdown after a disk error: ${this.reason}`);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const d of this.held.splice(0)) {
      try {
        d.close(true);
      } catch (e) {
        this.poison(`a database didn't close cleanly: ${(e as Error).message}`, e);
        return this.kill(this.reason);
      }
    }
    if (this.metrics.arms === 0) return;
    try {
      writeRecord(this.stateDir, { state: "clean", boot_id: bootId(), at: new Date().toISOString() });
    } catch (e) {
      this.poison(`the record couldn't be cleared at shutdown: ${(e as Error).message}`, e);
      this.kill(this.reason);
    }
  }

  /**
   * A database of the site, every statement through this gate.  `readonly`: never written (the engines), so never
   * armed, but refused once poisoned like the rest.
   */
  open(file: string, opts: { readonly?: boolean } = {}): Database {
    if (this.poisoned) throw new DiskPoisoned(this.reason);
    // (opening read-write may create the file, its directory and its WAL: armed first, like any write)
    if (!opts.readonly) this.enter("statement", `open ${file}`);
    let db: Database;
    try {
      if (!opts.readonly) mkdirSync(dirname(file), { recursive: true });
      db = opened(file, !!opts.readonly);
    } catch (e) {
      throw this.observe(e);
    }
    this.held.push(db);
    return gated(db, this, !!opts.readonly);
  }
}

/** The process's gate (cli.ts serve, or a test's server): null until a site is served, and then every open goes through it */
let current: DiskGate | null = null;
// (whatever way the process ends after a disk error (an exit, a throw out of main, an unhandled rejection), Bun runs
// these listeners before it closes, and so checkpoints, its databases: a poisoned process is killed here instead)
process.on("exit", () => {
  if (current?.poisoned) current.kill(`exiting after a disk error: ${current.reason}`);
});
/**
 * Work nobody waits for (a timer, a promise left alone) that meets the stopped site must not end the process: it goes on
 * answering 503, as the runbook says, until the machine is restarted.  Only the first such work of an object may meet
 * the disk gate: that refuses the object, and whatever else it had waiting is refused by the object itself.  Any other
 * error left to itself ends the process, and on a running site a refusal does too, as without these listeners.
 */
export function keepStopped(g: DiskGate): void {
  let said = false;
  const left = (e: unknown) => {
    if (!g.poisoned || !(e instanceof Refused)) {
      console.error(e);
      process.exit(1);
    }
    if (!said) console.error("sagebrush: work in the background met the stopped site and ended; the site stays stopped");
    said = true;
  };
  process.on("uncaughtException", left);
  process.on("unhandledRejection", left);
}
export function setGate(g: DiskGate | null): void {
  current = g;
}
export function gate(): DiskGate | null {
  return current;
}

/** How long a connection waits for another process's lock (ms).  The last one to close a database holds it for a moment
 * (it takes the log in): `check`, say, ending just as the server starts, which without this would refuse to start */
const LOCK_WAIT = 5000;
function opened(file: string, readonly: boolean): Database {
  const db = readonly ? new Database(file, { readonly: true }) : new Database(file, { create: true });
  db.run(`PRAGMA busy_timeout = ${LOCK_WAIT}`);
  return db;
}
/** A database only read, beside the gate: to look at it before a start, or by `check` */
export const openToRead = (file: string): Database => opened(file, true);

/** A site database: through the process's gate when there is one (a plain connection otherwise: tools, builds) */
export function openDatabase(file: string, opts: { readonly?: boolean } = {}): Database {
  if (current) return current.open(file, opts);
  return opened(file, !!opts.readonly);
}

/** The folder of a database just switched to its write-ahead log, made durable before there is any data: the undo journal
 * of that switch, back after a power cut, would take the database back to nothing (halfMade) */
export function syncNew(file: string): void {
  gate()?.enter("statement", `sync the folder of ${file}`);
  try {
    fsyncPath(dirname(file));
  } catch (e) {
    throw gate()?.poison(`the folder of ${file} couldn't be made durable: ${(e as Error).message}`, e) ?? e;
  }
}

/** A database's write-ahead log written into it and cut to nothing: what was deleted, overwritten in the database itself
 * (secure_delete), is till then still in the log as it was.  Whether it was: not while something reads it (a backup).
 * Never waited for: this checkpoint would wait for readers too, and the served site with it. */
export function emptyLog(db: Database): boolean {
  if (db.inTransaction) return false;
  const wait = Number((db.query("PRAGMA busy_timeout").get() as { timeout: number }).timeout);
  db.run("PRAGMA busy_timeout = 0");
  try {
    return Number((db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number }).busy) === 0;
  } catch (e) {
    if (/^SQLITE_(BUSY|LOCKED)/.test(String((e as { code?: string })?.code ?? ""))) return false;
    throw e;
  } finally {
    // (refused once a disk error has stopped the site: then that error is the one to tell)
    try { db.run(`PRAGMA busy_timeout = ${wait}`); } catch {}
  }
}

const RUNS = new Set(["run", "all", "get", "values", "iterate"]);

function gatedStatement(st: Statement, g: DiskGate, ro: boolean, sql: string): Statement {
  return new Proxy(st, {
    get(t, k) {
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      if (typeof v !== "function") return v;
      if (!RUNS.has(k as string)) return v.bind(t);
      return (...a: unknown[]) => {
        if (ro) {
          if (g.poisoned) throw new DiskPoisoned(g.reason);
        } else g.enter("statement", sql);
        try {
          return (v as (...x: unknown[]) => unknown).apply(t, a);
        } catch (e) {
          throw g.observe(e);
        }
      };
    },
  });
}

function gated(db: Database, g: DiskGate, ro: boolean): Database {
  return new Proxy(db, {
    get(t, k) {
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      if (typeof v !== "function") return v;
      switch (k) {
        case "query":
        case "prepare":
          return (sql: string) => {
            if (g.poisoned) throw new DiskPoisoned(g.reason);
            let st: Statement;
            try {
              st = (v as (s: string) => Statement).call(t, sql);
            } catch (e) {
              throw g.observe(e);
            }
            return gatedStatement(st, g, ro, sql);
          };
        case "run":
        case "exec":
          return (sql: string, ...a: unknown[]) => {
            if (ro) {
              if (g.poisoned) throw new DiskPoisoned(g.reason);
            } else g.enter("statement", sql);
            try {
              return (v as (...x: unknown[]) => unknown).call(t, sql, ...a);
            } catch (e) {
              throw g.observe(e);
            }
          };
        case "transaction":
          // (its BEGIN and COMMIT run inside, on the raw connection: the gate is entered, and its errors seen, around it)
          return (fn: (...x: unknown[]) => unknown) => {
            const tx = (v as (f: unknown) => ((...x: unknown[]) => unknown)).call(t, fn);
            return (...a: unknown[]) => {
              g.enter("statement", "transaction");
              try {
                return tx(...a);
              } catch (e) {
                throw g.observe(e);
              }
            };
          };
        case "close":
          // (never once poisoned: closing checkpoints)
          return (...a: unknown[]) => {
            if (g.poisoned) return undefined;
            const i = g.held.indexOf(t);
            if (i >= 0) g.held.splice(i, 1);
            try {
              return (v as (...x: unknown[]) => unknown).apply(t, a);
            } catch (e) {
              throw g.observe(e);
            }
          };
        default:
          return v.bind(t);
      }
    },
  });
}

// ---- recovery, before anything opens a database (startSyncServer)

/** Whether `p` is a file system's own lost+found: root's, at the top of a mounted disk (so what holds it is on another
 * device than the folder above).  A folder of that name anywhere else is like any other */
export function ownLostFound(p: string, stat: (p: string) => { uid: number; dev: number } = lstatSync): boolean {
  if (basename(p) !== "lost+found") return false;
  const top = dirname(p);
  return stat(p).uid === 0 && stat(top).dev !== stat(dirname(top)).dev;
}

/** Every SQLite database under these directories.  What can't be looked at may hold one: each such place in `unseen` */
export function databasesUnder(dirs: string[], unseen: string[] = []): string[] {
  const out: string[] = [];
  const visit = (p: string) => {
    let names: string[];
    try {
      names = readdirSync(p);
    } catch (e) {
      const code = (e as { code?: string }).code;
      // (not there: a site not started yet.  A mounted disk's own lost+found is root's, and holds nothing of the site's)
      if (code !== "ENOENT" && !(code === "EACCES" && !dirs.includes(p) && ownLostFound(p))) unseen.push(`${p} can't be listed: ${(e as Error).message}`);
      return;
    }
    for (const n of names.sort()) {
      const f = join(p, n);
      let st: ReturnType<typeof lstatSync> | undefined;
      try {
        // (a `check` beside this one makes and removes its small file meanwhile, disk-compare.ts)
        st = lstatSync(f, { throwIfNoEntry: !isProbe(n) });
      } catch (e) {
        unseen.push(`${f} can't be looked at: ${(e as Error).message}`);
      }
      if (!st) continue;
      if (st.isDirectory()) visit(f);
      else if (n.endsWith(".sqlite")) out.push(f);
    }
  };
  for (const d of dirs) visit(d);
  return out;
}

/** The newest change (ms) to any database or its WAL under these directories */
function newestChange(dirs: string[]): number {
  let t = 0;
  for (const f of databasesUnder(dirs)) for (const g of [f, f + "-wal"]) if (existsSync(g)) t = Math.max(t, statSync(g).mtimeMs);
  return t;
}

/** When this boot began (ms), from the kernel's btime; tests may set it from source only */
function bootTime(): number {
  const test = process.env.SAGEBRUSH_TEST_BOOT_TIME;
  if (test && !Bun.main.startsWith("/$bunfs/")) return Number(test);
  const m = /^btime (\d+)$/m.exec(readFileSync("/proc/stat", "utf8"));
  return m ? Number(m[1]) * 1000 : Infinity;
}

/** Whether the database at `f`, which SQLite refused to read read-only (`e`), was killed in its very first write (ours:
 * PRAGMA journal_mode=WAL, one page), so that nothing can be lost by going on.  SQLite says that much of any database with
 * an undo journal beside it, and opened for writing it applies that journal: one of a first write empties the file, also a
 * database full of data that it isn't of.  So only a single page without any table, no log beside it, and a journal that
 * says there was no page before */
export function halfMade(f: string, e: unknown): boolean {
  if ((e as { code?: unknown } | null)?.code !== "SQLITE_READONLY_ROLLBACK") return false;
  if (existsSync(`${f}-wal`) && statSync(`${f}-wal`).size > 0) return false;
  const page = statSync(f).size <= 65536 ? readFileSync(f) : null;
  // (its page size: 1 stands for 65536; and how many rows the list of its tables has)
  if (!page || page.length < 512 || page.length !== (page.readUInt16BE(16) === 1 ? 65536 : page.readUInt16BE(16)) || page.readUInt16BE(103) !== 0) return false;
  // (the journal's header: 8 bytes that mark it, its records, a nonce, the pages there were before)
  const journal = readFileSync(`${f}-journal`);
  return journal.length >= 28 && journal.subarray(0, 8).toString("hex") === "d9d505f920a163d7" && journal.readUInt32BE(16) === 0;
}

/** Whether a database file is empty with its log still beside it: SQLite, asked anything of it, would remove the log */
export function onlyItsLog(f: string): boolean {
  return statSync(f).size === 0 && existsSync(`${f}-wal`) && statSync(`${f}-wal`).size > 0;
}

/** `read` of a database opened read-only; one that is half made is first taken back by SQLite to before its first write */
function readDatabase<T>(f: string, read: (d: Database) => T): T {
  if (onlyItsLog(f)) throw new Error("the file is empty, with its log still beside it");
  const once = () => {
    const d = openToRead(f);
    try {
      return read(d);
    } finally {
      d.close();
    }
  };
  try {
    return once();
  } catch (e) {
    if (!halfMade(f, e)) throw e;
    const d = new Database(f, { readwrite: true });
    try {
      d.query("SELECT count(*) FROM sqlite_master").get();
    } finally {
      d.close();
    }
    // (the journal's removal made durable: back after a power cut, it would undo what is written from here on)
    fsyncPath(dirname(f));
    return once();
  }
}

/** Whether something is at a path.  existsSync says no to any error too (a folder this user can't read, a disk's), and
 * what can't be looked at isn't gone: here that error is thrown, and one for a link that leads nowhere (to a disk that
 * isn't mounted) */
export const isThere = (path: string) => look(path) !== null;
function look(path: string) {
  const st = statSync(path, { throwIfNoEntry: false });
  if (!st && lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Object.assign(new Error(`${path} is a link to something that isn't there`), { code: "EDEADLINK" });
  return st ?? null;
}
/** The size of the file at a path; null: nothing is there; -1: something that is no file */
export function fileSize(path: string): number | null {
  // (looked at once: a running server may remove it at any moment)
  const st = look(path);
  return st && (st.isFile() ? st.size : -1);
}

/** The files of a disk bucket's own in its data folder (r2-disk.ts names them so), links to files too */
export function bucketFiles(data: string): string[] {
  return isThere(data) ? readdirSync(data, { withFileTypes: true }).filter((e) => (e.isFile() || e.isSymbolicLink()) && /^[0-9a-f]{32}$/.test(e.name)).map((e) => e.name) : [];
}

/** What is wrong with a disk bucket before it is opened; null: nothing.  Its table of files is made before the first file,
 * so files without that table aren't a new bucket's; and a file is there before its row, and goes after it, so a table
 * with not one of its files there isn't this folder's.  Nothing is written.  `read` false: no database is read */
export function indexLost(bucket: string, read = true): string | null {
  const data = join(bucket, "data"), index = join(bucket, "index.sqlite");
  const there = isThere(index), rows = there && read ? rowsThere(index, data) : null;
  if (rows === "no file") return `${data}: none of the files its index lists is there`;
  if (rows || (there && !read)) return null;
  const n = bucketFiles(data).length;
  return n ? `${index}: ${there ? "without its table of files" : "missing"}, with ${n} of its files still there` : null;
}

/** Of a bucket's index: null without its table of files; else whether the table has rows and the data folder none of them
 * (it looks no further than the first file that is there) */
function rowsThere(index: string, data: string): "good" | "no file" | null {
  if (onlyItsLog(index)) return null;
  const d = openToRead(index);
  try {
    if (!d.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'objects'").get()) return null;
    let any = false;
    for (const r of d.query("SELECT id FROM objects").iterate() as Iterable<{ id: string }>) {
      if (isThere(join(data, r.id))) return "good";
      any = true;
    }
    return any ? "no file" : "good";
  } catch (e) {
    if (halfMade(index, e)) return null;
    throw e;
  } finally {
    d.close();
  }
}

/**
 * Every database's PRAGMA integrity_check (opened read-only: nothing written, nothing checkpointed, but for one left
 * half made: readDatabase), and every object a disk bucket's index lists present at its size.  The problems found, none
 * when all is well.
 */
export function integrityCheck(dirs: string[], buckets: string[], say: (line: string) => void = () => {}): string[] {
  const problems: string[] = [];
  const all = databasesUnder([...dirs, ...buckets], problems);
  let told = Date.now();
  for (const [i, f] of all.entries()) {
    if (Date.now() - told >= 10_000) {
      told = Date.now();
      say(`Checking the databases: ${i} of ${all.length}. Please wait; a reboot would only start this over.`);
    }
    try {
      const r = readDatabase(f, (d) => d.query("PRAGMA integrity_check").all() as { integrity_check: string }[]);
      if (r.length !== 1 || r[0].integrity_check !== "ok") problems.push(`${f}: ${r.slice(0, 5).map((x) => x.integrity_check).join("; ")}`);
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message}`);
    }
  }
  for (const b of buckets) {
    const idx = join(b, "index.sqlite");
    try {
      if (!isThere(idx)) {
        const lost = indexLost(b);
        if (lost) problems.push(lost);
        continue;
      }
      // (named above)
      if (onlyItsLog(idx)) continue;
      const d = openToRead(idx);
      try {
        // (killed before its index had anything in it: a bucket never used, if its folder for files, made first, is there and empty)
        if (!d.query("SELECT 1 FROM sqlite_master").get() && existsSync(join(b, "data")) && !readdirSync(join(b, "data")).length) continue;
        for (const r of d.query("SELECT key, id, size FROM objects").iterate() as Iterable<{ key: Uint8Array; id: string; size: number }>) {
          const f = join(b, "data", r.id);
          const size = existsSync(f) ? statSync(f).size : -1;
          if (size !== r.size) problems.push(`${f}: ${size < 0 ? "missing" : `${size} bytes, the index says ${r.size}`} (${new TextDecoder().decode(r.key)})`);
        }
      } finally {
        d.close();
      }
    } catch (e) {
      problems.push(`${idx}: ${(e as Error).message}`);
    }
  }
  return problems;
}

/**
 * Whether the site may be served.  "clean": yes.  No record and no database yet: a new site (its record and reserve
 * made now).  Anything else is an unknown disk outcome.  In a later boot it is accepted only once `check`
 * (integrityCheck, in a child process) finds nothing; the record is then "clean" again.  In the boot it happened in it
 * is refused, but for one case: "armed", with `compare` (disk-compare.ts, given when the record was armed) finding the
 * disk equal to the cache in every file, and then the same check.  A write found lost makes the record "poisoned".  A
 * missing or unreadable record with databases gives no boot: it counts as this boot's if any database changed since
 * this boot began.
 */
export function recovery(stateDir: string, dirs: string[], buckets: string[], check: () => string[], compare?: (armed: Armed) => Compared): { ok: true; note: string } | { ok: false; message: string } {
  const r = readRecord(stateDir);
  if (r?.state === "clean") {
    makeReserve(stateDir);
    return { ok: true, note: "" };
  }
  // (a place that can't be looked at may have one: then this is no new site, and the check says what is wrong)
  const unseen: string[] = [], exists = databasesUnder([...dirs, ...buckets], unseen).length + unseen.length > 0;
  if (!r && !exists) {
    freshSite(stateDir);
    return { ok: true, note: "a new site" };
  }
  const why = !r
    ? "has no readable state/disk-state.json"
    : r.state === "poisoned"
      ? `stopped after a disk error (${r.at}): ${r.reason}`
      : `was writing when its server last stopped (${r.at})`;
  const sameBoot = r ? r.boot_id === bootId() : newestChange([...dirs, ...buckets]) >= bootTime();
  if (sameBoot) {
    const refused = (more = "") => ({
      ok: false as const,
      message: `this site ${why}.${more}  What reached the disk can't be known until the machine restarts: reboot it, then start the server again, which checks every database first (RUNBOOK.md, "After a disk error").`,
    });
    if (r?.state !== "armed" || !compare) return refused();
    const c = compare({ at: r.at, up: r.up });
    if (c.lost.length) {
      const reason = `the disk lost a write: ${c.lost.slice(0, 5).join("; ")}`;
      let unsaid = "";
      try {
        writeRecord(stateDir, { state: "poisoned", boot_id: bootId(), at: new Date().toISOString(), reason });
      } catch (e) {
        unsaid = `  (Recording that failed: ${(e as Error).message}.)`;
      }
      return refused(`  Compared with the disk, ${reason}.${unsaid}`);
    }
    if (c.cannot !== null) return refused(`  The disk couldn't be compared without a reboot: ${c.cannot}.`);
    const problems = check();
    if (problems.length) return { ok: false, message: `this site ${why}, and its check found problems: ${problems.join("; ")}.  Restore it from a backup (RUNBOOK.md).` };
    freshSite(stateDir);
    return { ok: true, note: `this site ${why}; ${c.files} files (${(c.bytes / 1e6).toFixed(0)} MB) are on the disk as written, and every database passed integrity_check` };
  }
  const problems = check();
  if (problems.length)
    return { ok: false, message: `this site ${why}, and after a reboot its check found problems: ${problems.join("; ")}.  Restore it from a backup (RUNBOOK.md).` };
  freshSite(stateDir);
  return { ok: true, note: `this site ${why}; after a reboot every database passed integrity_check` };
}
