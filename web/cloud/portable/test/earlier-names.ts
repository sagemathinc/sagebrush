// A site begun with an earlier program: its database records four migrations of that program's (migrate.ts EARLIER), an earlier
// form of the table of host drives, and none of the share migrations 0023 and 0024. It is backed up before this release has
// started on it and after, and both backups are restored with this release: each serves, with the same tables as a site begun
// new, and with the earlier program's own tables and rows untouched.
//   bun web/cloud/portable/test/earlier-names.ts <run dir>
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DRIVES_COMPLETED, EARLIER, knownMigrations, migrationsOf } from "../migrate";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { gate } from "../disk-gate";
import { buildAssetManifest } from "../asset-manifest";
import { PortableAssets } from "../assets";

if (process.argv[2] === "--start") {
  // (the site's build-id.ts is written by the site's build: a stub, as store-age.ts has)
  Bun.plugin({ name: "build-id", setup(b) {
    b.onResolve({ filter: /\/build-id\.ts$/ }, () => ({ path: "build-id", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ loader: "js", contents: 'export const BUILD = "test"' }));
  } });
  const dir = process.argv[3], assets = dir + "-assets";
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, "index.html"), "home"); writeFileSync(join(assets, "404.html"), "404");
  const bucket = new PortableDiskBucket(join(dir, "bucket"));
  const s = await startSyncServer({ dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket, hostname: "127.0.0.1", port: 0, auth: { mode: "builtin", origin: "http://site.localhost:1" }, site: { origin: "http://site.localhost:1", filesOrigin: "http://files.localhost:2", assets: new PortableAssets(assets, await buildAssetManifest(assets)), engines: bucket, filesPort: 0, dailyHourUtc: 24 }, vars: { SESSION_KEY: "for this test alone", SYNC_URL_KEY: "u" } });
  await s.settle(); s.server.stop(true); s.runtime.closeAll(); s.d1.db.close(); bucket.close(); gate()?.closeAll();
  process.exit(0);
}
const root = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: earlier-names.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true, mode: 0o755 });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => { count++; if (!c) failures++; console.log((c ? "ok   " : "FAIL ") + what); };
const CLI = join(import.meta.dir, "..", "cli.ts");
const run = (...args: string[]) => spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
const start = (dir: string) => run(import.meta.path, "--start", dir);
const read = <T>(dir: string, f: (d: Database) => T): T => { const d = new Database(join(dir, "data", "share.sqlite"), { readwrite: true }); try { return f(d); } finally { d.close(); } };
const names = (d: Database) => (d.query("SELECT name FROM portable_migrations ORDER BY name").all() as { name: string }[]).map((r) => r.name);
/** every table's columns by name, and every index, without the earlier program's */
const shape = (d: Database) => JSON.stringify([(d.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'keychain%' ORDER BY name").all() as { name: string }[]).map(({ name }) => [name, d.query(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?) ORDER BY name`).all(name)]),
  d.query("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type <> 'table' AND tbl_name NOT LIKE 'keychain%' ORDER BY type, name").all()]);
const its = (d: Database) => JSON.stringify(EARLIER.map((_, i) => d.query(`SELECT * FROM keychain_${i + 1}`).all()));

// ---- a site begun new, for its shape; and one that the earlier program left
const init = (dir: string, key: string) => run(CLI, "init", "--data", dir, "--admin-email", "admin@example.org", "--public-url", "http://site.localhost:1", "--files-url", "http://files.localhost:2", "--listen", "127.0.0.1:1", "--files-listen", "127.0.0.1:2", "--backup-key", key);
const fresh = join(root, "fresh"), site = join(root, "site"), key = join(root, "key.txt"), bk = join(root, "backups");
const made = [init(fresh, join(root, "fresh-key.txt")), init(site, key)];
ok(made.every((r) => r.status === 0) && start(fresh).status === 0 && start(site).status === 0, "two sites begun: " + made.map((r) => r.stderr.slice(-300)).join(""));
const whole = read(fresh, shape), known = await knownMigrations();
ok(!read(fresh, names).some((n) => EARLIER.includes(n)), "a new database records none of the earlier program's names");
const FIRST_0025 = `CREATE TABLE host_drives (volume TEXT PRIMARY KEY, account_id TEXT NOT NULL, host TEXT NOT NULL, grant_hash TEXT UNIQUE,
  created INTEGER NOT NULL, last_used INTEGER, deleting INTEGER);
CREATE UNIQUE INDEX host_drives_of ON host_drives(account_id, host) WHERE deleting IS NULL;
CREATE INDEX host_drives_deleting ON host_drives(deleting) WHERE deleting IS NOT NULL;`;
const LEFT_OUT = /^002[34]_/, file = join(site, "data", "share.sqlite");
const people = read(site, (d) => [d.query("SELECT * FROM accounts").all(), d.query("SELECT * FROM selfhost_accounts").all(), d.query("SELECT * FROM selfhost_meta").all()] as Record<string, unknown>[][]);
for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true });
{
  const d = new Database(file, { create: true });
  d.exec("CREATE TABLE portable_migrations (name TEXT PRIMARY KEY, applied INTEGER NOT NULL)");
  const did = (name: string, sql: string) => { d.exec(sql); d.query("INSERT INTO portable_migrations VALUES (?, 1)").run(name); };
  for (const m of await migrationsOf("share")) if (m.name < "0027" && !LEFT_OUT.test(m.name)) did(`share/${m.name}`, m.name.startsWith("0025_") ? FIRST_0025 : m.sql ?? readFileSync(m.path!, "utf8"));
  for (const m of await migrationsOf("selfhost")) if (m.name.startsWith("0001_")) did(`selfhost/${m.name}`, m.sql ?? readFileSync(m.path!, "utf8"));
  EARLIER.forEach((n, i) => did(n, `CREATE TABLE keychain_${i + 1} (id TEXT PRIMARY KEY, v TEXT); INSERT INTO keychain_${i + 1} VALUES ('k', 'its own ${i}')`));
  ["accounts", "selfhost_accounts", "selfhost_meta"].forEach((t, i) => { for (const r of people[i]) d.query(`INSERT INTO ${t} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`).run(...(Object.values(r) as string[])); });
  d.query("INSERT INTO host_drives (volume, account_id, host, grant_hash, created, last_used) VALUES ('v1', 'a1', 'h1', 'g1', 5, 6)").run();
  d.close();
}
const was = read(site, names), rows = read(site, its);
console.log(`     (${was.length} names)`);
ok(EARLIER.every((n) => was.includes(n)) && !was.some((n) => /0023|0024|0027/.test(n) || n.startsWith("site/")), "the earlier database: its four names, the share's up to 0026 without 0023 and 0024, the sign-in's first, nothing of the site's");
ok(was.every((n) => known.has(n)) && !known.has("proto-keychain/0005_other.sql") && !known.has("proto-keychain/0001_keychain.sql "), "each of its names is known, and no other of that kind");
const checks = (dir: string) => run(CLI, "check", "--data", dir).stdout.split("\n").filter((l) => /recorded migration|doesn't know/.test(l)).join("\n");
ok(/^ok/.test(checks(site)), "check: every recorded migration is known: " + checks(site));

// ---- backed up before this release ever started on it, and after
const backup = () => { const r = run(CLI, "backup", "--data", site, "--to", bk); return { id: / as ([0-9TZ-]+[0-9a-f]{8})\./.exec(r.stdout)?.[1] ?? "", err: r.stderr.slice(-400) }; };
const before = backup();
ok(before.id && read(site, names).join() === was.join(), "backed up before the first start, which changes nothing in it: " + before.err);
const s1 = start(site), now = read(site, names);
ok(s1.status === 0 && now.includes(DRIVES_COMPLETED) && was.every((n) => now.includes(n)) && read(site, shape) === whole, "this release starts on it: every table, column and index of a new site's: " + s1.stderr.slice(-400));
ok(read(site, its) === rows && read(site, (d) => (d.query("SELECT COUNT(*) AS n FROM host_drives WHERE volume = 'v1' AND grant_hash = 'g1'").get() as { n: number }).n) === 1, "the earlier program's rows are untouched, the host's row is kept");
ok(start(site).status === 0 && read(site, names).join() === now.join(), "started again: nothing is applied twice");
const after = backup();
ok(after.id && after.id !== before.id, "backed up after it: " + after.err);

// ---- both restored with this release
for (const [what, b] of [["before", before], ["after", after]] as const) {
  const into = join(root, "restored-" + what), r = run(CLI, "restore", "--from", bk, "--id", b.id, "--into", into, "--key", key);
  ok(r.status === 0 && existsSync(join(into, "data", "share.sqlite")), `the backup from ${what} is restored: ` + r.stderr.slice(-400));
  if (r.status !== 0) continue;
  ok(read(into, names).filter((n) => !now.includes(n)).length === 0 && EARLIER.every((n) => read(into, names).includes(n)), "…with its names");
  const s = start(into);
  ok(s.status === 0 && read(into, shape) === whole && read(into, its) === rows && read(into, names).join() === now.join(), "…and starts: a new site's tables, its own rows: " + s.stderr.slice(-400));
  ok(read(into, (d) => (d.query("SELECT COUNT(*) AS n FROM accounts").get() as { n: number }).n) === people[0].length, "…with its people");
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
