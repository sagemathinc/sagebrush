// The Durable Object SQL storage API over one bun:sqlite connection: the
// cursor the server classes read (iteration, toArray, one, raw, columnNames,
// rowsRead, rowsWritten) and databaseSize.  Values cross the boundary as the
// Workers runtime gives them: BLOBs as ArrayBuffer, never a Uint8Array.

import type { Database, Statement } from "bun:sqlite";

export type Row = Record<string, unknown>;

/** Called before every statement: throws when the statement must not run (the actor's group was lost). */
export type StatementGuard = () => void;

const toWire = (v: unknown): unknown =>
  v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v;
const fromWire = (v: unknown): unknown => (v instanceof ArrayBuffer ? new Uint8Array(v) : v);

export class SqlCursor implements Iterable<Row> {
  private at = 0;
  constructor(
    private rows: Row[],
    readonly columnNames: string[],
    readonly rowsRead: number,
    readonly rowsWritten: number,
  ) {}
  toArray(): Row[] {
    const out = this.rows.slice(this.at);
    this.at = this.rows.length;
    return out;
  }
  one(): Row {
    const rest = this.toArray();
    if (rest.length !== 1) throw new Error(rest.length === 0 ? "Expected exactly one result from SQL query, but got no results." : "Expected exactly one result from SQL query, but got multiple results.");
    return rest[0];
  }
  raw(): IterableIterator<unknown[]> {
    const cols = this.columnNames;
    return this.toArray().map((r) => cols.map((c) => r[c]))[Symbol.iterator]();
  }
  next(): IteratorResult<Row> {
    return this.at < this.rows.length ? { done: false, value: this.rows[this.at++] } : { done: true, value: undefined };
  }
  [Symbol.iterator](): Iterator<Row> {
    return { next: () => this.next() };
  }
}

export class PortableSqlStorage {
  constructor(
    private connection: () => Database,
    private guard: StatementGuard = () => {},
  ) {}
  private get db(): Database {
    return this.connection();
  }

  exec(query: string, ...bindings: unknown[]): SqlCursor {
    this.guard();
    const args = bindings.map(fromWire);
    const statements = splitStatements(query);
    // (bindings belong to one statement)
    if (statements.length > 1 && args.length > 0) throw new Error("A SQL query with bindings must be a single statement.");
    let cursor = new SqlCursor([], [], 0, 0);
    for (const s of statements) cursor = this.run(this.db.query(s), args);
    return cursor;
  }

  private run(stmt: Statement, args: unknown[]): SqlCursor {
    const columns = stmt.columnNames;
    if (columns.length === 0) {
      const r = stmt.run(...(args as never[]));
      return new SqlCursor([], [], 0, r.changes);
    }
    const before = this.totalChanges();
    const rows = (stmt.all(...(args as never[])) as Row[]).map((r) => {
      for (const k in r) r[k] = toWire(r[k]);
      return r;
    });
    return new SqlCursor(rows, columns, rows.length, this.totalChanges() - before);
  }

  private totalChanges(): number {
    return Number((this.db.query("SELECT total_changes() AS n").get() as Row).n);
  }

  get databaseSize(): number {
    const pages = Number((this.db.query("PRAGMA page_count").get() as Row).page_count);
    const size = Number((this.db.query("PRAGMA page_size").get() as Row).page_size);
    return pages * size;
  }
}

/**
 * A query's statements, split at semicolons outside quotes, comments and a
 * trigger's BEGIN ... END body.
 */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  const inTrigger = () => /^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(cur) && !/\bEND\s*$/i.test(cur);
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      const end = sql.indexOf(close, i + 1);
      const stop = end < 0 ? sql.length : end + 1;
      cur += sql.slice(i, stop);
      i = stop - 1;
    } else if (c === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
      cur += "\n";
    } else if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 1;
      cur += " ";
    } else if (c === ";" && !inTrigger()) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length ? out : [sql];
}
