// The D1 API over one bun:sqlite connection (synchronous=FULL, WAL): every
// statement outside a batch is its own durable transaction, and a batch is one
// transaction, so a resolved promise means the write is on disk, as on D1.

import { Database, type Statement } from "bun:sqlite";
import type { Row } from "./sql";
import { splitStatements } from "./sql";
import { openDatabase, syncNew } from "./disk-gate";

type Meta = { duration: number; changes: number; last_row_id: number; changed_db: boolean; rows_read: number; rows_written: number; size_after: number };
type Result<T> = { success: true; results: T[]; meta: Meta };

// (D1 answers BLOBs as arrays of bytes, and takes ArrayBuffers and typed arrays as bindings)
const outValue = (v: unknown): unknown => (v instanceof Uint8Array ? Array.from(v) : v);
const inValue = (v: unknown): unknown => {
  if (v === undefined) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return v;
};

// (SQLite's primary result codes, by number: D1 names the primary code and, when there is one, the extended code)
const PRIMARY: Record<number, string> = { 1: "SQLITE_ERROR", 2: "SQLITE_INTERNAL", 3: "SQLITE_PERM", 4: "SQLITE_ABORT", 5: "SQLITE_BUSY", 6: "SQLITE_LOCKED", 7: "SQLITE_NOMEM", 8: "SQLITE_READONLY", 9: "SQLITE_INTERRUPT", 10: "SQLITE_IOERR", 11: "SQLITE_CORRUPT", 13: "SQLITE_FULL", 14: "SQLITE_CANTOPEN", 17: "SQLITE_SCHEMA", 18: "SQLITE_TOOBIG", 19: "SQLITE_CONSTRAINT", 20: "SQLITE_MISMATCH", 21: "SQLITE_MISUSE", 25: "SQLITE_RANGE" };

/** D1's error text: `D1_ERROR: <message>: <primary code>[ (extended: <extended code>)]`. */
function d1Error(e: unknown): Error {
  const msg = (e as Error).message ?? String(e);
  const errno = (e as { errno?: number }).errno;
  const code = (e as { code?: string }).code;
  const primary = errno !== undefined ? PRIMARY[errno & 0xff] : undefined;
  const suffix = primary ? `: ${primary}${code && code !== primary ? ` (extended: ${code})` : ""}` : code ? `: ${code}` : "";
  const err = new Error(`D1_ERROR: ${msg}${suffix}`);
  (err as { cause?: unknown }).cause = e;
  return err;
}

export class PortableD1Statement {
  constructor(
    private d1: PortableD1,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...values: unknown[]): PortableD1Statement {
    return new PortableD1Statement(this.d1, this.sql, values.map(inValue));
  }
  async first<T = Row>(column?: string): Promise<T | null> {
    const { results } = this.d1.runOne(this);
    const row = results[0] as Row | undefined;
    if (!row) return null;
    if (column === undefined) return row as T;
    if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
    return row[column] as T;
  }
  async all<T = Row>(): Promise<Result<T>> {
    return this.d1.runOne(this) as Result<T>;
  }
  async run<T = Row>(): Promise<Result<T>> {
    return this.d1.runOne(this) as Result<T>;
  }
  async raw<T = unknown[]>(opts?: { columnNames?: boolean }): Promise<T[]> {
    const { results, columns } = this.d1.runOne(this, true);
    const rows = (results as Row[]).map((r) => columns.map((c) => r[c]));
    return (opts?.columnNames ? [columns, ...rows] : rows) as T[];
  }
}

/**
 * A D1 binding as one object sees it: every call is outbound, so `before`
 * (the object's output gate) runs first and every earlier local write is
 * durable before the call reaches the database.
 */
export function gatedD1(d1: PortableD1, before: (what: string) => void, after: (what: string) => void = () => {}): PortableD1 {
  const call = (what: string, f: () => Promise<unknown>): Promise<unknown> => {
    try {
      before(what);
    } catch (e) {
      return Promise.reject(e);
    }
    return f().then((v) => {
      after(what);
      return v;
    });
  };
  const wrap = (s: PortableD1Statement): PortableD1Statement =>
    new Proxy(s, {
      get(target, k) {
        const v = (target as unknown as Record<string | symbol, unknown>)[k];
        if (k === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (k === "first" || k === "all" || k === "run" || k === "raw") return (...args: unknown[]) => call(target.sql, () => (v as Function).apply(target, args));
        return v;
      },
    });
  return new Proxy(d1, {
    get(target, k) {
      if (k === "prepare") return (sql: string) => wrap(target.prepare(sql));
      if (k === "batch") return (stmts: PortableD1Statement[]) => call(stmts.map((s) => s.sql).join("; "), () => target.batch(stmts));
      if (k === "exec") return (sql: string) => call(sql, () => target.exec(sql));
      return (target as unknown as Record<string | symbol, unknown>)[k];
    },
  });
}

export class PortableD1 {
  readonly db: Database;
  /** statements run, statements that changed rows (each its own durable commit outside a batch), batches */
  readonly counters = { statements: 0, writes: 0, batches: 0 };
  constructor(file: string) {
    this.db = openDatabase(file);
    this.db.run("PRAGMA journal_mode=WAL");
    if (file !== ":memory:") syncNew(file);
    this.db.run("PRAGMA synchronous=FULL");
    // (what is deleted is overwritten in the file, not left in its free pages: actor.ts)
    this.db.run("PRAGMA secure_delete=ON");
    this.db.run("PRAGMA foreign_keys=ON");
    // (read back: a setting SQLite didn't take is refused, never assumed)
    const r = this.db.query("SELECT * FROM pragma_journal_mode(), pragma_synchronous(), pragma_foreign_keys()").get() as Row;
    if (String(r.journal_mode) !== "wal" || Number(r.synchronous) !== 2 || Number(r.foreign_keys) !== 1) throw new Error(`share.sqlite: pragmas not in effect: ${JSON.stringify(r)}`);
  }
  prepare(sql: string): PortableD1Statement {
    return new PortableD1Statement(this, sql);
  }
  async batch<T = Row>(stmts: PortableD1Statement[]): Promise<Result<T>[]> {
    this.counters.batches++;
    try {
      return this.db.transaction(() => stmts.map((s) => this.runOne(s)))() as Result<T>[];
    } catch (e) {
      throw String((e as Error).message).startsWith("D1_") ? e : d1Error(e);
    }
  }
  async exec(sql: string): Promise<{ count: number; duration: number }> {
    const t = performance.now();
    const list = splitStatements(sql);
    try {
      for (const s of list) this.db.run(s);
    } catch (e) {
      throw d1Error(e);
    }
    return { count: list.length, duration: performance.now() - t };
  }

  /** One statement, as D1 runs it (also each statement of a batch). */
  runOne(s: PortableD1Statement, keepColumns = false): Result<Row> & { columns: string[] } {
    const t = performance.now();
    let stmt: Statement;
    try {
      stmt = this.db.query(s.sql);
    } catch (e) {
      throw d1Error(e);
    }
    const columns = stmt.columnNames;
    const before = Number((this.db.query("SELECT total_changes() AS n").get() as Row).n);
    let results: Row[] = [];
    let lastRowId = 0;
    try {
      if (columns.length > 0) {
        results = (stmt.all(...(s.params as never[])) as Row[]).map((r) => {
          for (const k in r) r[k] = outValue(r[k]);
          return r;
        });
      } else {
        const r = stmt.run(...(s.params as never[]));
        lastRowId = Number(r.lastInsertRowid);
      }
    } catch (e) {
      throw d1Error(e);
    }
    const changes = Number((this.db.query("SELECT total_changes() AS n").get() as Row).n) - before;
    this.counters.statements++;
    if (changes > 0) this.counters.writes++;
    if (columns.length > 0 && changes > 0) lastRowId = Number((this.db.query("SELECT last_insert_rowid() AS n").get() as Row).n);
    const meta: Meta = {
      duration: performance.now() - t,
      changes,
      last_row_id: lastRowId,
      changed_db: changes > 0,
      rows_read: results.length,
      rows_written: changes,
      size_after: 0,
    };
    return { success: true, results, meta, ...(keepColumns ? { columns } : { columns: [] }) };
  }
}
