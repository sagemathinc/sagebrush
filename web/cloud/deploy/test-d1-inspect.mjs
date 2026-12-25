// ci: web-sync.11 order=48
// d1-inspect.mjs (cloud-dev-d1-inspect.yml): the read-only SQL is fixed; a migrations table name reaches SQL only as a
// plain identifier; the waiting account deletions are only counted; mark-applied records only a prefix of the fleet's files in order, with cf's own statements, each
// pending before and the pending list after exactly the rest.
//   node --test web/cloud/deploy/test-d1-inspect.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { SCHEMA_SQL, migrationTables, rowsSql, fleetFiles, markNames, markSql, markRefusal, CF_CREATE, parseRows, tableState, recordedNames, EXISTS_SQL, RECORDED_SQL, WAITING_SQL, hasWaiting } from "./d1-inspect.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const cli = (...a) => spawnSync(process.execPath, ["web/cloud/deploy/d1-inspect.mjs", ...a], { cwd: ROOT, encoding: "utf8" });
const FILES = ["0001_a.sql", "0002_b.sql", "0004_d.sql", "0005_e.sql"];

const cfOut = (rows) => JSON.stringify([{ results: rows, success: true, meta: {} }], null, 2);

test("the read-only SQL: the schema only, internal prefixes compared literally, never a row of a data table", () => {
  assert.match(SCHEMA_SQL, /^SELECT type, name, tbl_name, sql FROM sqlite_master /);
  assert.doesNotMatch(SCHEMA_SQL, /;|LIKE/);
  assert.match(SCHEMA_SQL, /substr\(name, 1, 7\) <> 'sqlite_' AND substr\(name, 1, 4\) <> '_cf_'/);
  // (Codex r1 item 5: names a LIKE with _ as a wildcard hid, kept by the literal prefixes)
  const keep = (n) => n.slice(0, 7) !== "sqlite_" && n.slice(0, 4) !== "_cf_";
  assert.deepEqual(["sqlitePreview", "acfbmigrations", "sqlite_sequence", "_cf_KV"].filter(keep), ["sqlitePreview", "acfbmigrations"]);
  // (Codex r1 item 4: d1_migrations' three columns by name, never SELECT *)
  assert.equal(rowsSql("d1_migrations"), 'SELECT id, name, applied_at FROM "d1_migrations" ORDER BY id');
  assert.equal(EXISTS_SQL, "SELECT type, name FROM sqlite_master WHERE name = 'd1_migrations'");
  assert.equal(RECORDED_SQL, 'SELECT name FROM "d1_migrations" ORDER BY id');
});

test("cf's answer: the rows of its results lists, else null (fail closed)", () => {
  assert.deepEqual(parseRows(cfOut([{ a: 1 }, { a: 2 }])), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseRows("Executed:\n" + cfOut([])), []);
  assert.deepEqual(parseRows(JSON.stringify([{ a: 1 }])), [{ a: 1 }]);
  for (const bad of ["", "no rows", "{ not json", JSON.stringify({ ok: true }), JSON.stringify([1, 2])]) assert.equal(parseRows(bad), null, bad);
});

test("migrations tables: rows only from cf's own d1_migrations, and only as a table; any other *migrations* object is named, never read", () => {
  const out = cfOut([{ type: "table", name: "fleet_leases" }, { type: "table", name: "d1_migrations" }, { type: "table", name: "fleet_migrations_requests" }, { type: "table", name: "Migrations_old" }]);
  assert.deepEqual(migrationTables(out), { read: ["d1_migrations"], unread: ["table Migrations_old", "table fleet_migrations_requests"] });
  assert.deepEqual(migrationTables(cfOut([])), { read: [], unread: [] });
  // (Codex r1 item 3: a view or an index, even one named d1_migrations, is never read)
  assert.deepEqual(migrationTables(cfOut([{ type: "view", name: "d1_migrations" }, { type: "view", name: "recent_migrations" }, { type: "index", name: "share_migrations_by_name" }])),
    { read: [], unread: ["index share_migrations_by_name", "view d1_migrations", "view recent_migrations"] });
  // (a quote inside a name can't hide it, nor make it read)
  assert.deepEqual(migrationTables(cfOut([{ type: "table", name: 'x"; DROP TABLE y; --migrations' }])), { read: [], unread: ['table x"; DROP TABLE y; --migrations'] });
  assert.throws(() => migrationTables("garbage"), /fail closed/);
  for (const bad of ["fleet_migrations_requests", "D1_MIGRATIONS", "d1_migrations_old", 'd1_migrations"; DROP TABLE x; --']) {
    assert.throws(() => rowsSql(bad), /isn't an allowlisted migrations table/, bad);
  }
  // (the CLI: a non-allowlisted object gets no SELECT, only a note on stderr)
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  writeFileSync(join(d, "schema"), out);
  const r = cli("rows-sql", join(d, "schema"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'd1_migrations\tSELECT id, name, applied_at FROM "d1_migrations" ORDER BY id\n');
  assert.match(r.stderr, /not read .*"table Migrations_old"/);
  assert.match(r.stderr, /not read .*"table fleet_migrations_requests"/);
});

test("the waiting account deletions: counts only, over the share database's own purges table", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(/CREATE TABLE purges \([\s\S]*?\n\);/.exec(readFileSync(ROOT + "web/share/migrations/0001_init.sql", "utf8"))[0]);
  const none = { pending: 0, pending_over_a_week: 0, running: 0, running_over_a_week: 0, files: 0, files_over_a_week: 0, other: 0, other_over_a_week: 0 };
  const count = () => db.prepare(WAITING_SQL).all().map((r) => ({ ...r }));
  assert.deepEqual(count(), [none]);
  const now = Math.floor(Date.now() / 1000), day = 86400;
  const add = db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?, ?, ?, ?, ?, ?)");
  let n = 0;
  for (const [kind, status, days] of [["admin", "pending", 0], ["admin", "pending", 8], ["admin", "running", 6.9], ["admin", "files", 7.1], ["admin", "files", 30], ["admin", "files", 1],
    ["admin", "acct-SECRET", 9], ["admin", "done", 9], ["self", "pending", 9], ["self", "files", 9], ["collection", "done", 9]])
    add.run(`rid-SECRET-${++n}`, `hash-SECRET-${n}`, `acct-SECRET-${n}`, kind, status, Math.floor(now - days * day));
  assert.deepEqual(count(), [{ pending: 2, pending_over_a_week: 1, running: 1, running_over_a_week: 0, files: 3, files_over_a_week: 2, other: 1, other_over_a_week: 1 }]);
  assert.doesNotMatch(WAITING_SQL, /[;\t\n*]|account|hash|request|MIN|MAX/);
  // (only a table of that name, exactly; an unreadable answer is refused)
  assert.equal(hasWaiting(cfOut([{ type: "table", name: "purges" }])), true);
  for (const o of [{ type: "view", name: "purges" }, { type: "index", name: "purges" }, { type: "table", name: "purges_old" }, { type: "table", name: "Purges" }]) assert.equal(hasWaiting(cfOut([o])), false, JSON.stringify(o));
  assert.throws(() => hasWaiting("garbage"), /fail closed/);
  // (the CLI: the counts beside the migrations table, each on its own line)
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  writeFileSync(join(d, "schema"), cfOut([{ type: "table", name: "d1_migrations" }, { type: "table", name: "purges" }]));
  const r = cli("rows-sql", join(d, "schema"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `d1_migrations\tSELECT id, name, applied_at FROM "d1_migrations" ORDER BY id\npurges\t${WAITING_SQL}\n`);
});

test("the ids: DEV's, from the site's config (the share DB, and the fleet DB once set)", () => {
  const r = cli("ids");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^share [0-9a-f-]{36}\n(fleet [0-9a-f-]{36}\n)?$/);
});

test("mark-applied names: a non-empty prefix of the fleet's files, in order", () => {
  assert.deepEqual(markNames('["0001_a.sql","0002_b.sql"]', FILES), { names: ["0001_a.sql", "0002_b.sql"] });
  assert.deepEqual(markNames(JSON.stringify(FILES), FILES), { names: FILES });
  for (const [raw, why] of [["", /isn't JSON/], ["[]", /non-empty/], ['"0001_a.sql"', /non-empty JSON list/], ['["0002_b.sql"]', /first 1 files in order/],
    ['["0001_a.sql","0004_d.sql"]', /at 2/], ['["0002_b.sql","0001_a.sql"]', /at 1/], ['["0001_a.sql","0001_a.sql"]', /at 2/],
    ['["0001_a.sql","0002_b.sql","0004_d.sql","0005_e.sql","0006_f.sql"]', /at 5/], ["[\"0001_a.sql'); DROP TABLE x; --\"]", /NNNN_name\.sql/],
    ['["../0001_a.sql"]', /NNNN_name\.sql/], ['["0001_A.sql"]', /NNNN_name\.sql/]]) {
    assert.match(markNames(raw, FILES).reason ?? "", why, raw);
  }
  // (the repository's own fleet files: the first ones are the leases, and the list is sorted)
  const real = fleetFiles();
  assert.equal(real[0], "0001_fleet_leases.sql");
  assert.deepEqual(real, [...real].sort());
});

test("mark-applied SQL: cf's own CREATE TABLE IF NOT EXISTS, then one INSERT per name", () => {
  assert.equal(markSql(["0001_a.sql", "0002_b.sql"]), [CF_CREATE, "INSERT INTO \"d1_migrations\" (name) values ('0001_a.sql');", "INSERT INTO \"d1_migrations\" (name) values ('0002_b.sql');"].join("\n"));
  assert.match(CF_CREATE, /^CREATE TABLE IF NOT EXISTS "d1_migrations"\(\n\t\tid {9}INTEGER PRIMARY KEY AUTOINCREMENT,\n\t\tname {7}TEXT UNIQUE,\n\t\tapplied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL\n\);$/);
  const r = cli("mark-sql", '["0002_fleet_writers_chain_hosts.sql"]');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FAILED: the names aren't the fleet's first 1 files/);
  assert.equal(r.stdout, "");
});

test("mark-applied before (read-only): nothing recorded; d1_migrations absent or an empty table, anything else refused", () => {
  assert.equal(tableState(cfOut([])), "absent");
  assert.equal(tableState(cfOut([{ type: "table", name: "d1_migrations" }])), "table");
  assert.throws(() => tableState(cfOut([{ type: "view", name: "d1_migrations" }])), /not as one table/);
  assert.throws(() => tableState("??"), /fail closed/);
  assert.deepEqual(recordedNames(null), []);
  assert.deepEqual(recordedNames(cfOut([{ name: "0001_a.sql" }])), ["0001_a.sql"]);
  assert.throws(() => recordedNames(cfOut([{ id: 1 }])), /fail closed/);
  assert.throws(() => recordedNames("??"), /fail closed/);
  const names = ["0001_a.sql", "0002_b.sql"];
  assert.equal(markRefusal("before", names, [], FILES), null);
  // (TESTS' HOLD: anything recorded at all is refused before the write, a file past N included)
  for (const rec of [["0004_d.sql"], ["0001_a.sql"], ["0001_a.sql", "0002_b.sql"], ["9999_x.sql"]]) assert.match(markRefusal("before", names, rec, FILES), /already records/, JSON.stringify(rec));
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  const two = JSON.stringify(fleetFiles().slice(0, 2));
  writeFileSync(join(d, "empty"), cfOut([]));
  writeFileSync(join(d, "one"), cfOut([{ name: "0002_fleet_writers_chain_hosts.sql" }]));
  assert.equal(cli("mark-check", "before", two, "-").status, 0);
  assert.equal(cli("mark-check", "before", two, join(d, "empty")).status, 0);
  const r = cli("mark-check", "before", two, join(d, "one"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mark-applied before: d1_migrations already records/);
});

test("mark-applied after: cf's pending list exactly the files past the names", () => {
  const names = ["0001_a.sql", "0002_b.sql"];
  assert.equal(markRefusal("after", names, ["0004_d.sql", "0005_e.sql"], FILES), null);
  assert.match(markRefusal("after", names, ["0002_b.sql", "0004_d.sql", "0005_e.sql"], FILES), /not exactly/);
  assert.match(markRefusal("after", names, ["0004_d.sql"], FILES), /not exactly/);
  assert.match(markRefusal("after", names, [], FILES), /not exactly/);
  assert.match(markRefusal("after", names, null, FILES), /fail closed/);
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  const all = fleetFiles(), two = JSON.stringify(all.slice(0, 2));
  writeFileSync(join(d, "after"), JSON.stringify(all.slice(2).map((name) => ({ name }))));
  writeFileSync(join(d, "all"), `Migrations to be applied:\n${JSON.stringify(all.map((name) => ({ name })))}\n`);
  assert.equal(cli("mark-check", "after", two, join(d, "after")).status, 0);
  const r = cli("mark-check", "after", two, join(d, "all"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mark-applied after: pending after is/);
});

test("the workflow: its own lock (never cloud-dev's, so it can't replace a queued deploy), and mark-applied's no-deploy guard before the bookmark and right before the write", () => {
  const wf = readFileSync(ROOT + ".github/workflows/cloud-dev-d1-inspect.yml", "utf8");
  const lock = /\nconcurrency:\n {2}group: (\S+)\n {2}cancel-in-progress: (\S+)\n/;
  assert.deepEqual(lock.exec(wf)?.slice(1), ["cloud-dev-d1", "false"]);
  assert.notEqual(lock.exec(wf)?.[1], lock.exec(readFileSync(ROOT + ".github/workflows/cloud-dev.yml", "utf8"))?.[1]);
  // (the guard counts every active status of cloud-dev.yml's runs and fails on any)
  assert.match(wf, /for s in queued in_progress waiting requested pending; do\n\s+c=\$\(gh api "repos\/\$GITHUB_REPOSITORY\/actions\/workflows\/cloud-dev\.yml\/runs\?status=\$s&per_page=1" --jq \.total_count\)\n\s+\[ "\$c" = 0 \] \|\| \{/);
  // (called after mark-sql and before the bookmark, and again on the line right before the write)
  const mark = wf.slice(wf.indexOf('elif [ "$MODE" = mark-applied ]'));
  const at = (x) => mark.indexOf(x);
  assert.ok(at("mark-sql") < at("no_deploy") && at("no_deploy") < at("get-bookmark"), "the guard before the bookmark");
  assert.match(mark, /\n\s+no_deploy\n\s+run fleet-write d1 query/);
  assert.match(wf, /\n {6}actions: read\n/);
  assert.doesNotMatch(wf, /actions: write|contents: write/);
});
