// A site's database older than its files (web/cloud/portable/store-age.ts): put back from an earlier time beside the store
// as it is now.  The daily jobs then delete no file for the reason that nothing names it, start after start; with the
// right database they do as before.
//   bun web/cloud/portable/test/store-age.ts <run dir>
import { exitWithParent } from "./watchdog";
import { gate } from "../disk-gate";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "cli.ts");
if (process.argv[2] === "--jobs") {
  // (one start of a site's server, and its daily jobs)
  exitWithParent();
  const dir = process.argv[3], bucket = new PortableDiskBucket(join(dir, "bucket"));
  const s = await startSyncServer({
    dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket, hostname: "127.0.0.1", port: 0,
    // (with WorkOS sign-in the server is started without its own)
    ...(process.argv[4] === "workos" ? {} : { auth: { mode: "builtin" as const, origin: "http://site.localhost:1" } }),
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
if (process.argv[2] === "--daily") {
  // (the whole site, with its timer: the stamp that the daily jobs leave, apart from the start's)
  exitWithParent();
  // (the site's build-id.ts is written by the site's build, which this test doesn't need: a stub, as test-hostdrive-page.mjs has)
  Bun.plugin({ name: "build-id", setup(b) {
    b.onResolve({ filter: /\/build-id\.ts$/ }, () => ({ path: "build-id", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: 'export const BUILD = "test-build";', loader: "ts" }));
  } });
  const dir = process.argv[3], assets = join(dir, "assets"), bucket = new PortableDiskBucket(join(dir, "bucket")), origin = "http://site.localhost:1";
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, "index.html"), "<h1>home</h1>");
  const s = await startSyncServer({
    dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket, hostname: "127.0.0.1", port: 0,
    ...(process.argv[4] === "workos" ? {} : { auth: { mode: "builtin" as const, origin } }),
    site: { origin, filesOrigin: "http://files.localhost:1", assets: new PortableAssets(assets, await buildAssetManifest(assets)), engines: new PortableDiskBucket(join(dir, "engines")), filesPort: 0, dailyHourUtc: 0 },
    vars: { SESSION_KEY: "a session key for this test alone", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 2 ** 30, max_file_bytes: 2 ** 20 }) },
  });
  const db = s.d1.db, ended = () => (db.query("SELECT last_success_at AS t FROM selfhost_jobs").get() as { t: number | null } | null)?.t;
  // (the run that a start begins; then another day's)
  for (const end = Date.now() + 20_000; !ended() && Date.now() < end; ) await Bun.sleep(20);
  db.query("UPDATE selfhost_meta SET v = '1' WHERE k = 'store_stamp'").run();
  db.query("UPDATE selfhost_jobs SET last_attempt_day = '', last_success_at = NULL").run();
  await s.daily!.tick();
  console.log(JSON.stringify({ ended: !!ended(), stamp: Number((db.query("SELECT v FROM selfhost_meta WHERE k = 'store_stamp'").get() as { v: string }).v) }));
  process.exit(0);
}
const root = process.argv[2];
if (!root) throw new Error("usage: store-age.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true, mode: 0o755 });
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
const jobs = (mode = "builtin") => {
  const r = run(import.meta.path, "--jobs", site, mode);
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
const of = (account: string) => `a/${sha("sagebrush-account\n" + account).slice(0, 32)}/`;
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
  // (two people who had just asked for all they shared to be deleted: one's is at its files, one's hasn't begun)
  for (const [who, status] of [["again1", "files"], ["again2", "pending"]]) {
    d.query("INSERT INTO accounts (account_id, created, deleting) VALUES (?, 1, 1)").run(who);
    d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?, ?, ?, 'self', ?, ?)").run(who, sha("sagebrush-account\n" + who), who, status, Math.floor((now - 10 * DAY) / 1000));
  }
  d.query("INSERT INTO r2_deletes (key, prefix, account_id, purge, created) VALUES (?, 1, 'again1', 'again1', ?)").run(of("again1"), Math.floor((now - 10 * DAY) / 1000));
});
for (const who of ["again1", "again2"]) await file(of(who) + "early", 11);
await file("a/x/uploading", 10);
await file("a/x/unused", 10);
setStamp(10);
keep(saved);
await file("a/x/shared-later", 5);
for (const who of ["again1", "again2"]) await file(of(who) + "later", 5);
await file(`s/${later.slice(0, 32)}/synced-later`, 5);
open(share, (d) => {
  list(d, "a/x/shared-later", 5);
  for (const who of ["again1", "again2"]) list(d, of(who) + "later", 5);
  d.query("DELETE FROM r2_deletes").run();
  d.query("UPDATE purges SET status = 'done', account_id = NULL").run();
  d.query("UPDATE accounts SET deleting = NULL").run();
  d.query("INSERT INTO sync_accounts (account_hash, prefix, generation, state, created) VALUES (?, ?, 1, 'active', 1)").run(later, later.slice(0, 32));
  d.query("DELETE FROM reservations").run();
  d.query("DELETE FROM holdings").run();
  for (const k of ["a/x/uploading", "a/x/unused"]) list(d, k, 10);
});
setStamp(1);
keep(right);
const all = ["a/x/early", "a/x/leftover", "a/x/uploading", "a/x/unused", "a/x/shared-later", of("again1") + "later", of("again2") + "later", `s/${deleted.slice(0, 32)}/leftover`, `s/${alive.slice(0, 32)}/unknown`, `s/${"9".repeat(32)}/nobody`, `s/${later.slice(0, 32)}/synced-later`];
const gone = () => all.filter((k) => !there(k)).join();

// ---- the older one put back
putBack(saved);
const before = checked();
ok(/^note .*at least 4 of them came after/.test(before), `check says it before the server has started (${before})`);
ok(/^note while the site's database is older than its files, the site removes none of the files that its index doesn't name/m.test(before), `and that the cleanup of the store waits then (${before})`);
let log = jobs("workos");
ok(gone() === "" && noted() !== null && /older than its files/.test(log), `it is seen with the other kind of sign-in too (gone: ${gone()}; ${noted()}; ${log.slice(-300)})`);
putBack(saved);
log = jobs();
ok(gone() === "", `with an older database the daily jobs remove no file that nothing names (gone: ${gone()})`);
ok(/older than its files: at least 4 of them came after/.test(log) && JSON.parse(noted() ?? "{}").files === 4, `the log says it, and the database notes it (${noted()}; ${log.slice(-300)})`);
ok(["again1", "again2"].every((w) => !there(of(w) + "early")) && open(share, (d) => (d.query("SELECT count(*) AS n FROM purges WHERE status <> 'done'").get() as { n: number }).n) === 0 && open(share, (d) => (d.query("SELECT count(*) AS n FROM accounts WHERE deleting IS NOT NULL").get() as { n: number }).n) === 0, "a person's own deletion of all they shared, on its way in the older one, ends there: what they had then goes, what they shared later stays");
const before1 = JSON.parse(noted()!);
setStamp(7);
jobs();
const first = noted(), again = JSON.parse(first!);
ok(again.after === before1.after && again.since > before1.since, `seen again, the note is from now, and says after when as at first (${JSON.stringify(before1)}; ${first})`);
log = jobs();
ok(gone() === "" && noted() === first && /older than its files/.test(log) && stampOf() > now, `and so at every later start, though it's stamped again (gone: ${gone()}; ${noted()})`);
ok(checked().includes(new Date(now - 10 * DAY).toISOString()), `check says after when (${checked()})`);

// (a file that the store's index doesn't name either: the cleanup that a deletion left for later waits)
const stray = join(site, "bucket", "data", "ab".repeat(16)), owed = () => open(share, (d) => (d.query("SELECT count(*) AS n FROM selfhost_meta WHERE k = 'sweep_owed'").get() as { n: number }).n);
const strayLeft = () => {
  writeFileSync(stray, "a file that the index doesn't name");
  open(share, (d) => d.query("INSERT OR IGNORE INTO selfhost_meta (k, v) VALUES ('sweep_owed', '1')").run());
};
strayLeft();
jobs();
const waits = run(CLI, "check", "--data", site).stdout;
ok(existsSync(stray) && owed() === 1 && /^note while the site's database is older than its files, .*It ends when the right share\.sqlite is back/m.test(waits), `nor is a file removed that the store's index doesn't name (${existsSync(stray)}; ${owed()}; ${waits})`);
rmSync(stray);

// (an account deleted for good, by the host: all it has goes, listed or not, whenever it came)
await file(of("left") + "later", 5);
open(share, (d) => {
  d.query("INSERT INTO accounts (account_id, created, deleting) VALUES ('left', 1, 1)").run();
  d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('left', ?, 'left', 'admin', 'pending', ?)").run(sha("sagebrush-account\nleft"), Math.floor((now - 10 * DAY) / 1000));
});
jobs();
ok(noted() === first && !there(of("left") + "later") && gone() === "", `an account's deletion for good takes all it has, with an older database too (gone: ${gone()})`);

// (a person asks now for all they shared to be deleted: a file of an upload that was still on its way then goes too)
await file(of("now") + "early", 5);
await file(of("now") + "landing", -0.1);
open(share, (d) => {
  d.query("INSERT INTO accounts (account_id, created, deleting) VALUES ('now', 1, 1)").run();
  d.query("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES ('now', 'now', 1, ?, ?)").run(of("now") + "landing", Math.floor(now / 1000) - 60);
  d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('now', ?, 'now', 'self', 'pending', ?)").run(sha("sagebrush-account\nnow"), Math.floor(Date.now() / 1000) + 2);
});
jobs();
const ended = open(share, (d) => (d.query("SELECT finished > created AS n FROM purges WHERE request_id = 'now'").get() as { n: number }).n);
ok(ended === 1, `it ends in a later second than it was asked for, so that nothing of that second came after it (${ended})`);
ok(noted() === first && !there(of("now") + "early") && !there(of("now") + "landing") && gone() === "", `a deletion asked for since then takes all of that person's (gone: ${gone()})`);

// (that database, saved with such a request on its way, and put back a second time: the request is from before now)
await file(of("twice") + "early", 5);
open(share, (d) => {
  d.query("INSERT INTO accounts (account_id, created, deleting) VALUES ('twice', 1, 1)").run();
  d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('twice', ?, 'twice', 'self', 'pending', ?)").run(sha("sagebrush-account\ntwice"), Math.floor(Date.now() / 1000));
});
await file(of("twice") + "later", -0.1);
await Bun.sleep(1100);
jobs();
ok(!there(of("twice") + "early") && there(of("twice") + "later"), "put back a second time, it takes nothing that came after the request either");
ok(JSON.parse(noted()!).files === 4 && JSON.parse(noted()!).since > again.since, `and the note doesn't come down to the files since the last start (${noted()})`);
const extra = new PortableDiskBucket(join(site, "bucket"));
await extra.delete(of("twice") + "later");
extra.close();

// (such a request, and more files that came after it than a hundred pages have, before one from earlier)
await file(of("many") + "zz", 20);
open(join(site, "bucket", "index.sqlite"), (d) => d.query("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100001) INSERT INTO objects (key, id, size, etag, uploaded, http, custom) SELECT CAST(?1 || printf('%06d', i) AS BLOB), printf('%032x', i), 1, 'e', ?2, '{}', '{}' FROM n").run(of("many"), now - 5 * DAY));
open(share, (d) => {
  const asked = Math.floor((now - 10 * DAY) / 1000);
  d.query("INSERT INTO accounts (account_id, created, deleting) VALUES ('many', 1, 1)").run();
  d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('many', ?, 'many', 'self', 'files', ?)").run(sha("sagebrush-account\nmany"), asked);
  d.query("INSERT INTO r2_deletes (key, prefix, account_id, purge, created) VALUES (?, 1, 'many', 'many', ?)").run(of("many"), asked);
});
jobs();
const many = open(join(site, "bucket", "index.sqlite"), (d) => (d.query("SELECT count(*) AS n FROM objects WHERE etag = 'e'").get() as { n: number }).n), free = open(share, (d) => (d.query("SELECT count(*) AS n FROM accounts WHERE account_id = 'many' AND deleting IS NULL").get() as { n: number }).n);
ok(!there(of("many") + "zz"), "what came before the request goes from the last page too");
ok(many === 100001 && free === 1, `a request with many later files ends too, and that person can share again (${many}; ${free})`);
open(join(site, "bucket", "index.sqlite"), (d) => d.query("DELETE FROM objects WHERE etag = 'e'").run());

// ---- one that was saved before there were stamps: the last thing it recorded counts
putBack(saved);
open(share, (d) => d.query("DELETE FROM selfhost_meta WHERE k = 'store_stamp'").run());
jobs();
ok(gone() === "" && JSON.parse(noted() ?? "{}").files === 4, `one without a stamp is seen too (gone: ${gone()}; ${noted()})`);

// ---- the right one back: nothing is noted, and the jobs do their work
putBack(right);
ok(checked() === "", `with the right database check says nothing of it (${checked()})`);
strayLeft();
log = jobs();
ok(!existsSync(stray) && owed() === 0, `what waited is done then (${existsSync(stray)}; ${owed()})`);
ok(noted() === null && !/older than its files/.test(log), `nor does the server (${noted()})`);
ok(gone() === ["a/x/leftover", `s/${deleted.slice(0, 32)}/leftover`].join(), `what is left over goes; of what was synced, only a deleted account's (gone: ${gone()})`);

// ---- a deletion that was on its way when the server ended isn't taken for it
await file("a/x/deleting", 0);
await file("a/y/deleting", 0);
open(share, (d) => {
  d.query("INSERT INTO r2_deletes (key, created) VALUES ('a/x/deleting', 1)").run();
  d.query("INSERT INTO r2_deletes (key, prefix, account_id, purge, created) VALUES ('a/y/', 1, 'gone', 'gone', 1)").run();
  d.query("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('gone', ?, 'gone', 'admin', 'files', 1)").run(sha("sagebrush-account\ngone"));
});
setStamp(1);
jobs();
ok(noted() === null && !there("a/x/deleting") && !there("a/y/deleting"), `files on their way out go, and nothing is noted (${noted()})`);

// ---- a note stays for good: what mustn't make one on a site that is as it should be
const clean = (what: string) => { jobs(); ok(noted() === null, `no note ${what} (${noted()})`); };
const HOUR = 3600, s = Math.floor(now / 1000);
const reserve = (key: string, ended: number) => open(share, (d) => d.query("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES (?1, 'o', 1, ?1, ?2)").run(key, s - ended));
reserve("a/x/slow", 2 * HOUR);
jobs();
await file("a/x/slow", 0);
clean("of an upload that put its file after its reservation had ended, and was cut short then");
ok(there("a/x/slow"), "that file stays a day");
open(share, (d) => d.query("UPDATE reservations SET expires = ?").run(s - 25 * HOUR));
clean("when it goes");
ok(!there("a/x/slow"), "and then goes, by its own row");
await file("a/x/new", 0);
open(share, (d) => list(d, "a/x/new", 0));
setStamp(-3);
clean("when the clock was three days ahead, and is right again");
ok(stampOf() < now + DAY, "and the stamp is right again too");
await file("a/x/ahead", -3);
open(share, (d) => list(d, "a/x/ahead", -3));
clean("of a file that came while the clock was ahead");
setStamp(-3);
await file("a/x/back", 3);
open(share, (d) => list(d, "a/x/back", 3));
clean("of one that came while the clock was behind");
// (an upgrade from a release without stamps, with files shared and synced after anything else it recorded)
await file(`s/${alive.slice(0, 32)}/new`, 0);
await file(`s/${later.slice(0, 32)}/new`, 0);
open(share, (d) => { d.query("DELETE FROM selfhost_meta WHERE k = 'store_stamp'").run(); d.query("DELETE FROM versions WHERE created > ?").run(s + HOUR); d.query("UPDATE versions SET created = created - 600").run(); });
await file("a/x/ahead", 60);
clean("after an upgrade, of what was shared and synced just before");
// (a backup of a server that was killed long after its last stamp, restored)
setStamp(9);
const backups = join(root, "backups"), key = join(root, "backup-key"), into = join(root, "restored");
mkdirSync(backups, { mode: 0o755 });
const steps = [["backup-key", "--data", site, "--out", key], ["backup", "--data", site, "--to", backups], ["restore", "--from", backups, "--latest", "--into", into, "--key", key]].map((a) => run(CLI, ...a));
ok(steps.every((r) => r.status === 0), `backed up and restored: ${steps.map((r) => r.stderr.slice(-300)).join(" | ")}`);
const back = run(import.meta.path, "--jobs", into);
ok(back.status === 0 && !/older than its files/.test(back.stderr), `no note in a restored site (${back.status}; ${back.stderr.slice(-300)})`);

// ---- check, with a file that the database lists and the index has, but that isn't there
{
  const listed = () => run(CLI, "check", "--data", site).stdout.split("\n").filter((l) => /every file the site's database lists|missing or have another size/.test(l)).map((l) => l.slice(0, 4).trim()).join();
  const id = open(join(site, "bucket", "index.sqlite"), (d) => (d.query("SELECT id FROM objects WHERE key = ?").get(new TextEncoder().encode("a/x/early")) as { id: string }).id), at = join(site, "bucket", "data", id);
  const whole = listed();
  renameSync(at, join(root, "aside"));
  const without = listed();
  renameSync(join(root, "aside"), at);
  ok(whole === "ok" && without === "FAIL", `check doesn't say that every file is there when one isn't (${whole}; ${without})`);
}

// ---- the stamp of the daily jobs, with either kind of sign-in: a server may run for months (the second starts on the first's site)
for (const mode of ["builtin", "workos"]) {
  const r = run(import.meta.path, "--daily", join(root, "daily"), mode), last = JSON.parse(r.stdout.trim().split("\n").pop() || "{}");
  ok(r.status === 0 && last.ended && last.stamp > now, `the daily jobs stamp the database (${mode}: ${r.stdout.slice(-300)}; ${r.stderr.slice(-600)})`);
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
