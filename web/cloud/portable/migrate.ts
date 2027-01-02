// The portable server's database migrations: the share database's (web/cloud/share/migrations.mjs, in their order)
// and, after them, any of the server's own (web/cloud/portable/auth/migrations/), each applied exactly once, by name, in one
// transaction with its record in portable_migrations.  A database that has share tables but no such record was made by
// an older server that didn't keep one: refused (fail closed), never guessed at.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

/** A migration: its file, or (in a compiled binary, which has no source tree) its SQL itself */
export interface Migration { name: string; path?: string; sql?: string }

/** The server's own migrations in `dir`, by name (four-digit number first), as files */
export function ownMigrations(dir: string): Migration[] {
  return readdirSync(dir).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort().map((name) => ({ name, path: join(dir, name) }));
}

/** Set by a compiled binary's entry (web/cloud/portable/build/compile.ts): every list's migrations, their SQL embedded */
let embedded: Record<"share" | "selfhost" | "site", Migration[]> | null = null;
export function setEmbeddedMigrations(e: Record<"share" | "selfhost" | "site", Migration[]>) {
  embedded = e;
}
/** The migrations of one list: embedded in a compiled binary, else read from the source tree */
export async function migrationsOf(list: "share" | "selfhost" | "site"): Promise<Migration[]> {
  if (embedded) return embedded[list];
  if (list === "share") return (await import("../share/migrations.mjs")).migrations() as Migration[];
  return ownMigrations(join(import.meta.dir, list === "selfhost" ? "auth/migrations" : "site-migrations"));
}

/** A database that has 0025_host_drives.sql in a form from before three of its columns and one index: they are added, once,
 *  under this step's own name.  A new database never records it. */
const DRIVES = "share/0025_host_drives.sql";
export const DRIVES_COMPLETED = "share/0025_host_drives_completed.sql";
const DRIVES_COLUMNS = [["ended_hash", "TEXT"], ["fence_owed", "TEXT"], ["budget", "INTEGER"]] as const;
function completeDrives(db: Database, done: Set<string>): string[] {
  if (!done.has(DRIVES) || done.has(DRIVES_COMPLETED)) return [];
  const have = new Set((db.query("SELECT name FROM pragma_table_info('host_drives')").all() as { name: string }[]).map((r) => r.name));
  if (!have.size) throw new Error("this database records its table of host drives, but doesn't have it: refusing to guess");
  const missing = DRIVES_COLUMNS.filter(([c]) => !have.has(c));
  if (!missing.length && db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'host_drives_owed'").get()) return [];
  db.transaction(() => {
    for (const [c, type] of missing) db.exec(`ALTER TABLE host_drives ADD COLUMN ${c} ${type}`);
    db.exec("CREATE INDEX IF NOT EXISTS host_drives_owed ON host_drives(fence_owed) WHERE fence_owed IS NOT NULL");
    db.query("INSERT INTO portable_migrations (name, applied) VALUES (?, ?)").run(DRIVES_COMPLETED, Math.floor(Date.now() / 1000));
  })();
  done.add(DRIVES_COMPLETED);
  return [DRIVES_COMPLETED];
}

/** Migrations of an earlier program that a database may record, whose tables nothing here reads or changes: they stay as they
 *  are, in the database and in its backups. Exactly these. */
export const EARLIER = Object.freeze(["proto-keychain/0001_keychain.sql", "proto-keychain/0002_keychain_hosts.sql", "proto-keychain/0003_keychain_prefs.sql", "proto-keychain/0004_keychain_sec.sql"]);

/** Every migration name this release knows: its lists', the step above, and those earlier ones.  A backup or a database that
 *  records any other is another release's. */
export async function knownMigrations(): Promise<Set<string>> {
  const known = new Set([DRIVES_COMPLETED, ...EARLIER]);
  for (const l of ["share", "selfhost", "site"] as const) for (const m of await migrationsOf(l)) known.add(`${l}/${m.name}`);
  return known;
}

/** Apply `lists` (in order, each name once ever) to `db`; returns the names applied now. */
export function migrate(db: Database, lists: { prefix: string; files: Migration[] }[]): string[] {
  const has = (t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!has("portable_migrations")) {
    if (has("accounts")) throw new Error("this database has no record of its migrations (made by an older server): refusing to guess");
    db.exec("CREATE TABLE portable_migrations (name TEXT PRIMARY KEY, applied INTEGER NOT NULL)");
  }
  const done = new Set((db.query("SELECT name FROM portable_migrations").all() as { name: string }[]).map((r) => r.name));
  const applied = completeDrives(db, done);
  for (const { prefix, files } of lists)
    for (const m of files) {
      const name = `${prefix}/${m.name}`;
      if (done.has(name)) continue;
      const sql = m.sql ?? readFileSync(m.path!, "utf8");
      db.transaction(() => {
        db.exec(sql);
        db.query("INSERT INTO portable_migrations (name, applied) VALUES (?, ?)").run(name, Math.floor(Date.now() / 1000));
      })();
      applied.push(name);
    }
  return applied;
}
