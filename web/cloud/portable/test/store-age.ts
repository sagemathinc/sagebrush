// A site's database older than its files (web/cloud/portable/store-age.ts): put back from an earlier time beside the store
// as it is now.  The daily jobs then delete no file for the reason that nothing names it, start after start; with the
// right database they do as before.
//   bun web/cloud/portable/test/store-age.ts <run dir>
import { exitWithParent } from "./watchdog";
import { gate } from "../disk-gate";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "cli.ts");
if (process.argv[2] === "--jobs") {
  // (one start of a site's server, and its daily jobs)
  exitWithParent();
  const dir = process.argv[3], bucket = new PortableDiskBucket(join(dir, "bucket"));
  const s = await startSyncServer({
    dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket, hostname: "127.0.0.1", port: 0,
    auth: { mode: "builtin", origin: "http://site.localhost:1" },
    vars: { SESSION_KEY: "a session key for this test alone", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 2 ** 30, max_file_bytes: 2 ** 20 }), AUTH_PROVIDER: "local" },
  });
  await s.settle();
  await s.scheduled();
  await s.settle();
  s.server.stop(true);
  s.runtime.closeAll();
  s.d1.db.close();
  bucket.close();
  gate()?.closeAll();
  process.exit(0);
}
const root = process.argv[2];
if (!root) throw new Error("usage: store-age.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const run = (...args: string[]) => spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
const site = join(root, "site"), share = join(site, "data", "share.sqlite"), saved = join(root, "saved.sqlite"), right = join(root, "right.sqlite");
const made = run(CLI, "init", "--data", site, "--admin-email", "admin@example.org", "--public-url", "http://site.localhost:1", "--files-url", "http://files.localhost:2", "--listen", "127.0.0.1:1", "--listen-files", "127.0.0.1:2");
ok(made.status === 0, `init: ${made.stderr}`);
const open = <T>(file: string, f: (d: Database) => T): T => {
  const d = new Database(file, { readwrite: true });
  try { return f(d); } finally { d.close(); }
};
const jobs = () => {
  const r = run(import.meta.path, "--jobs", site);
  ok(r.status === 0, `the server starts and its daily jobs end: ${r.stderr.slice(-600)}`);
  return r.stderr;
};
const checked = () => run(CLI, "check", "--data", site).stdout.split("\n").filter((l) => /older than its files/.test(l)).join("\n");
/** the database, whole, in one file: as it was copied, or put back */
const keep = (to: string) => { open(share, (d) => d.query("PRAGMA wal_checkpoint(TRUNCATE)").get()); copyFileSync(share, to); };
const putBack = (from: string) => { for (const x of ["-wal", "-shm"]) rmSync(share + x, { force: true }); copyFileSync(from, share); };

const DAY = 86400_000, now = Date.now(), sha = (s: string) => createHash("sha256").update(s).digest("hex");
const alive = sha("an account that syncs"), deleted = sha("an account whose deletion is on record"), later = sha("an account made later");
/** a file in the store, uploaded so many days ago */
async function file(key: string, days: number) {
  const b = new PortableDiskBucket(join(site, "bucket"));
  await b.put(key, "text of " + key);
  b.close();
  open(join(site, "bucket", "index.sqlite"), (d) => d.query("UPDATE objects SET uploaded = ? WHERE key = ?").run(now - days * DAY, new TextEncoder().encode(key)));
}
const there = (key: string) => open(join(site, "bucket", "index.sqlite"), (d) => {
  const r = d.query("SELECT id FROM objects WHERE key = ?").get(new TextEncoder().encode(key)) as { id: string } | null;
  return !!r && existsSync(join(site, "bucket", "data", r.id));
});
const list = (d: Database, key: string, days: number) => d.query("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES (?, 'c', 'o', ?, 1, ?, 1)").run(sha(key), Math.floor((now - days * DAY) / 1000), key);
const stampOf = () => open(share, (d) => Number((d.query("SELECT v FROM selfhost_meta WHERE k = 'store_stamp'").get() as { v: string } | null)?.v));
const noted = () => open(share, (d) => (d.query("SELECT v FROM selfhost_meta WHERE k = 'store_ahead'").get() as { v: string } | null)?.v ?? null);
const setStamp = (days: number) => open(share, (d) => d.query("UPDATE selfhost_meta SET v = ? WHERE k = 'store_stamp'").run(String(now - days * DAY)));

// ---- a site as it was ten days ago, saved; then what people added five days ago
jobs();
ok(stampOf() >= now && noted() === null, "a first start stamps the database, and notes nothing");
await file("a/x/early", 12);
await file("a/x/leftover", 12);
await file(`s/${deleted.slice(0, 32)}/leftover`, 12);
await file(`s/${alive.slice(0, 32)}/unknown`, 12);
await file(`s/${"9".repeat(32)}/nobody`, 12);
open(share, (d) => {
  list(d, "a/x/early", 12);
  const acct = d.query("INSERT INTO sync_accounts (account_hash, prefix, generation, state, created) VALUES (?, ?, 1, ?, 1)");
  acct.run(deleted, deleted.slice(0, 32), "purged");
  acct.run(alive, alive.slice(0, 32), "active");
  // (an upload on its way, and one that no version uses yet, when it was saved)
  d.query("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES ('r', 'o', 1, 'a/x/uploading', ?)").run(Math.floor((now - 10 * DAY) / 1000) + 3600);
  d.query("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES ('o', ?, 1, 'a/x/unused', ?)").run(sha("unused"), Math.floor((now - 10 * DAY) / 1000));
});
await file("a/x/uploading", 10);
await file("a/x/unused", 10);
setStamp(10);
keep(saved);
await file("a/x/shared-later", 5);
await file(`s/${later.slice(0, 32)}/synced-later`, 5);
open(share, (d) => {
  list(d, "a/x/shared-later", 5);
  d.query("INSERT INTO sync_accounts (account_hash, prefix, generation, state, created) VALUES (?, ?, 1, 'active', 1)").run(later, later.slice(0, 32));
  d.query("DELETE FROM reservations").run();
  d.query("DELETE FROM holdings").run();
  for (const k of ["a/x/uploading", "a/x/unused"]) list(d, k, 10);
});
setStamp(1);
keep(right);
const all = ["a/x/early", "a/x/leftover", "a/x/uploading", "a/x/unused", "a/x/shared-later", `s/${deleted.slice(0, 32)}/leftover`, `s/${alive.slice(0, 32)}/unknown`, `s/${"9".repeat(32)}/nobody`, `s/${later.slice(0, 32)}/synced-later`];
const gone = () => all.filter((k) => !there(k)).join();

// ---- the older one put back
putBack(saved);
const before = checked();
ok(/^note .*2 of them came after/.test(before), `check says it before the server has started (${before})`);
let log = jobs();
ok(gone() === "", `with an older database the daily jobs remove no file that nothing names (gone: ${gone()})`);
ok(/older than its files: 2 of them came after/.test(log) && JSON.parse(noted() ?? "{}").files === 2, `the log says it, and the database notes it (${noted()}; ${log.slice(-300)})`);
const first = noted();
setStamp(10);
log = jobs();
ok(gone() === "" && noted() === first && /older than its files/.test(log) && stampOf() > now, `and so at every later start, though it's stamped again (gone: ${gone()}; ${noted()})`);
ok(checked().includes(new Date(now - 10 * DAY).toISOString()), `check says after when (${checked()})`);

// ---- one that was saved before there were stamps: the last thing it recorded counts
putBack(saved);
open(share, (d) => d.query("DELETE FROM selfhost_meta WHERE k = 'store_stamp'").run());
jobs();
ok(gone() === "" && JSON.parse(noted() ?? "{}").files === 2, `one without a stamp is seen too (gone: ${gone()}; ${noted()})`);

// ---- the right one back: nothing is noted, and the jobs do their work
putBack(right);
ok(checked() === "", `with the right database check says nothing of it (${checked()})`);
log = jobs();
ok(noted() === null && !/older than its files/.test(log), `nor does the server (${noted()})`);
ok(gone() === ["a/x/leftover", `s/${deleted.slice(0, 32)}/leftover`].join(), `what is left over goes; of what was synced, only a deleted account's (gone: ${gone()})`);

// ---- a deletion that was on its way when the server ended isn't taken for it
await file("a/x/deleting", 0);
await file("a/y/deleting", 0);
open(share, (d) => {
  d.query("INSERT INTO r2_deletes (key, created) VALUES ('a/x/deleting', 1)").run();
  d.query("INSERT INTO r2_deletes (key, prefix, created) VALUES ('a/y/', 1, 1)").run();
});
setStamp(1);
jobs();
ok(noted() === null && !there("a/x/deleting") && !there("a/y/deleting"), `files on their way out go, and nothing is noted (${noted()})`);

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
