// The portable server's migrations (web/cloud/portable/migrate.ts), with built-in sign-in off as with it on: every migration
// applied once, by name, recorded with it; a restart applies nothing again; turning sign-in on later applies only its
// own; a database made before the record existed is refused (fail closed: which share migrations it has can't be
// known), and so is a server start on one, sign-in off included.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/migrate.ts <run-dir>
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DRIVES_COMPLETED, knownMigrations, migrate, ownMigrations, type Migration } from "../migrate";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";

const dir = process.argv[2];
if (!dir) throw new Error("usage: migrate.ts <run-dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const { migrations } = await import("../../share/migrations.mjs");
const share = { prefix: "share", files: migrations() as Migration[] };
const selfhost = { prefix: "selfhost", files: ownMigrations(join(import.meta.dir, "..", "auth", "migrations")) };
const has = (db: Database, t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const ledger = (db: Database) => (db.query("SELECT name FROM portable_migrations ORDER BY name").all() as { name: string }[]).map((r) => r.name);

// ---- sign-in off: the share migrations, recorded; nothing of sign-in's
const a = new Database(join(dir, "a.sqlite"), { create: true });
const first = migrate(a, [share]);
ok(first.length === share.files.length && first.every((n) => n.startsWith("share/")), `sign-in off: every share migration applied once (${first.length})`);
ok(ledger(a).length === share.files.length && !has(a, "selfhost_accounts"), "…recorded by name, and no table of sign-in's");
ok(migrate(a, [share]).length === 0, "a restart applies nothing again");
// ---- sign-in turned on later: only its own
const later = migrate(a, [share, selfhost]);
ok(later.length === selfhost.files.length && later.every((n) => n.startsWith("selfhost/")) && has(a, "selfhost_accounts"), "sign-in turned on later: only its own migrations applied");
ok(migrate(a, [share]).length === 0 && has(a, "selfhost_accounts"), "and turned off again: nothing undone, nothing applied");
a.close();

// ---- a database whose 0025 was the first form of it (three columns and an index fewer): completed once, rows kept
const FIRST_0025 = `CREATE TABLE host_drives (volume TEXT PRIMARY KEY, account_id TEXT NOT NULL, host TEXT NOT NULL, grant_hash TEXT UNIQUE,
  created INTEGER NOT NULL, last_used INTEGER, deleting INTEGER);
CREATE UNIQUE INDEX host_drives_of ON host_drives(account_id, host) WHERE deleting IS NULL;
CREATE INDEX host_drives_deleting ON host_drives(deleting) WHERE deleting IS NOT NULL;`;
/** Every table's columns (by name: a column added later stands last) and every index, as SQLite has them */
const shape = (db: Database) => {
  const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const columns = tables.map((t) => [t, (db.query(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?) ORDER BY name`).all(t))]);
  const rest = db.query("SELECT type, name, tbl_name, CASE type WHEN 'table' THEN '' ELSE sql END AS sql FROM sqlite_master ORDER BY type, name").all();
  return JSON.stringify([columns, rest]);
};
const upTo = (n: string) => ({ prefix: "share", files: share.files.filter((m) => m.name.slice(0, 4) <= n) });
const at0025 = share.files.find((m) => m.name.startsWith("0025_"))!;
const whole = new Database(":memory:");
migrate(whole, [share]);
ok(!ledger(whole).includes(DRIVES_COMPLETED), "a new database never records the completing step");
for (const last of ["0025", "0026"]) {
  const db = new Database(join(dir, `first-${last}.sqlite`), { create: true });
  const files = upTo(last).files.map((m) => (m === at0025 ? { name: m.name, sql: FIRST_0025 } : m));
  // (made as the older release made it: its own list, without the step)
  db.exec("CREATE TABLE portable_migrations (name TEXT PRIMARY KEY, applied INTEGER NOT NULL)");
  for (const m of files) {
    db.exec((m as Migration).sql ?? readFileSync(m.path!, "utf8"));
    db.query("INSERT INTO portable_migrations VALUES (?, 1)").run(`share/${m.name}`);
  }
  db.exec("INSERT INTO host_drives (volume, account_id, host, grant_hash, created, last_used) VALUES ('v1', 'a1', 'h1', 'g1', 5, 6)");
  ok(shape(db) !== shape(whole), `first form, up to ${last}: not a new database's shape before`);
  const now = migrate(db, [share]);
  ok(now[0] === DRIVES_COMPLETED && now.length === 1 + share.files.filter((m) => m.name.slice(0, 4) > last).length, `first form, up to ${last}: completed first, then the newer ones (${now.length})`);
  ok(shape(db) === shape(whole), `first form, up to ${last}: every table, column and index as in a new database`);
  const row = db.query("SELECT volume, account_id, host, grant_hash, created, last_used, ended_hash, fence_owed, budget FROM host_drives").all();
  ok(JSON.stringify(row) === JSON.stringify([{ volume: "v1", account_id: "a1", host: "h1", grant_hash: "g1", created: 5, last_used: 6, ended_hash: null, fence_owed: null, budget: null }]), "…its row kept");
  ok(migrate(db, [share]).length === 0, "…and a restart applies nothing again");
  const known = await knownMigrations();
  ok(ledger(db).every((n) => known.has(n)) && !known.has("share/9999_other.sql"), "…every name it records is one a restore knows, and no other name is");
  db.close();
}
{
  // (the newer steps were applied to the first form without the completing one: the next start adds just that)
  const db = new Database(join(dir, "first-and-newer.sqlite"), { create: true });
  db.exec("CREATE TABLE portable_migrations (name TEXT PRIMARY KEY, applied INTEGER NOT NULL)");
  for (const m of share.files) {
    db.exec(m === at0025 ? FIRST_0025 : m.sql ?? readFileSync(m.path!, "utf8"));
    db.query("INSERT INTO portable_migrations VALUES (?, 1)").run(`share/${m.name}`);
  }
  ok(shape(db) !== shape(whole), "first form with every newer step: not a new database's shape before");
  ok(migrate(db, [share]).join() === DRIVES_COMPLETED && shape(db) === shape(whole), "…completed by that one step, and then as a new database");
  ok(migrate(db, [share]).length === 0, "…once");
  db.close();
}
whole.close();

// ---- a database from before the record: refused, never guessed at
const oldFile = join(dir, "old.sqlite");
const old = new Database(oldFile, { create: true });
for (const { path } of share.files) old.exec(readFileSync(path, "utf8"));
let msg = "";
try {
  migrate(old, [share]);
} catch (e) {
  msg = String((e as Error).message);
}
ok(/no record of its migrations/.test(msg) && !has(old, "portable_migrations"), "a database made before the record (share tables, no record) is refused, and left as it was");
old.close();

// ---- the server, sign-in off: starts on a fresh directory, starts again on it, refuses a database from before the record
const opts = (d: string) => ({ dataDir: d, stateDir: join(d, "state"), bucket: new PortableDiskBucket(join(d, "bucket")), vars: { SESSION_KEY: "migrate-test", SYNC_URL_KEY: "u" } });
const fresh = join(dir, "server");
mkdirSync(fresh, { recursive: true });
let s = await startSyncServer(opts(fresh));
s.server.stop(true);
const db1 = new Database(join(fresh, "share.sqlite"));
const n1 = ledger(db1).length;
db1.close();
s = await startSyncServer(opts(fresh));
s.server.stop(true);
const db2 = new Database(join(fresh, "share.sqlite"));
ok(n1 === share.files.length && ledger(db2).length === n1 && !has(db2, "selfhost_accounts"), `the server with sign-in off: started twice on one directory, the share migrations recorded once (${n1}), none of sign-in's`);
db2.close();
const before = join(dir, "before");
mkdirSync(before, { recursive: true });
const b = new Database(join(before, "share.sqlite"), { create: true });
for (const { path } of share.files) b.exec(readFileSync(path, "utf8"));
b.close();
let refusedStart = "";
try {
  const x = await startSyncServer(opts(before));
  x.server.stop(true);
} catch (e) {
  refusedStart = String((e as Error).message);
}
ok(/no record of its migrations/.test(refusedStart), "the server with sign-in off refuses a database from before the record");

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
