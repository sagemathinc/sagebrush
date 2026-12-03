// The portable server's migrations (web/cloud/portable/migrate.ts), with built-in sign-in off as with it on: every migration
// applied once, by name, recorded with it; a restart applies nothing again; turning sign-in on later applies only its
// own; a database made before the record existed is refused (fail closed: which share migrations it has can't be
// known), and so is a server start on one, sign-in off included.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/migrate.ts <run-dir>
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { migrate, ownMigrations, type Migration } from "../migrate";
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
