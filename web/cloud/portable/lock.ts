// The lock that says which program serves, or changes, a folder (cli.ts, my-files.ts).
import { Database } from "bun:sqlite";

/**
 * An exclusive lock held as long as the returned handle is open: SQLite's reserved lock on its own file (BEGIN
 * IMMEDIATE, nothing written), which the operating system drops if the process dies.  Null if another process holds it.
 * (Not BEGIN EXCLUSIVE: that also waits out every shared lock, and each contender holds one for a moment on its way
 * in, so two at once could both be refused, e.g. two inits, neither making the admin.  Only one can hold the reserved
 * lock, and a shared one never blocks it.  Nothing is written, so a crash leaves no journal to roll back.)
 * A held lock is tried again for up to `waitMs`: check's probe of the server lock holds it for a moment, and a serve
 * starting then, or another check's probe, must wait that out rather than take it for a running server.  A server
 * holds it for its life, so it is still refused `waitMs` later.
 */
export function takeLock(file: string, waitMs = 250): Database | null {
  const db = new Database(file, { create: true });
  db.exec("PRAGMA busy_timeout = 0");
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
      return db;
    } catch {
      if (Date.now() >= until) { db.close(); return null; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}
