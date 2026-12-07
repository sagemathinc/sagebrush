// ci: web-sync.11 order=48
// d1-inspect.mjs (cloud-dev-d1-inspect.yml): the read-only SQL is fixed; a migrations table name reaches SQL only as a
// plain identifier; mark-applied records only a prefix of the fleet's files in order, with cf's own statements, each
// pending before and the pending list after exactly the rest.
//   node --test web/cloud/deploy/test-d1-inspect.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_SQL, migrationTables, rowsSql, fleetFiles, markNames, markSql, markRefusal, CF_CREATE } from "./d1-inspect.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const cli = (...a) => spawnSync(process.execPath, ["web/cloud/deploy/d1-inspect.mjs", ...a], { cwd: ROOT, encoding: "utf8" });
const FILES = ["0001_a.sql", "0002_b.sql", "0004_d.sql", "0005_e.sql"];

test("the read-only SQL: the schema only, never a row of a data table", () => {
  assert.match(SCHEMA_SQL, /^SELECT type, name, tbl_name, sql FROM sqlite_master /);
  assert.doesNotMatch(SCHEMA_SQL, /;/);
  assert.equal(rowsSql("d1_migrations"), 'SELECT * FROM "d1_migrations" ORDER BY 1');
});

test("migrations tables: rows only from cf's own d1_migrations; any other *migrations* table is named, never read", () => {
  const out = JSON.stringify([{ results: [{ type: "table", name: "fleet_leases" }, { type: "table", name: "d1_migrations" }, { type: "table", name: "fleet_migrations_requests" }, { type: "table", name: "Migrations_old" }, { type: "index", name: "d1_migrations" }] }]);
  assert.deepEqual(migrationTables(out), { read: ["d1_migrations"], unread: ["Migrations_old", "fleet_migrations_requests"] });
  assert.deepEqual(migrationTables("[]"), { read: [], unread: [] });
  // (a quote inside a name can't hide it, nor make it read)
  assert.deepEqual(migrationTables(JSON.stringify([{ name: 'x"; DROP TABLE y; --migrations' }])), { read: [], unread: ['x"; DROP TABLE y; --migrations'] });
  for (const bad of ["fleet_migrations_requests", "D1_MIGRATIONS", "d1_migrations_old", 'd1_migrations"; DROP TABLE x; --']) {
    assert.throws(() => rowsSql(bad), /isn't an allowlisted migrations table/, bad);
  }
  // (the CLI: a non-allowlisted table gets no SELECT, only a note on stderr)
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  writeFileSync(join(d, "schema"), out);
  const r = cli("rows-sql", join(d, "schema"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'd1_migrations\tSELECT * FROM "d1_migrations" ORDER BY 1\n');
  assert.match(r.stderr, /not read .*"Migrations_old"/);
  assert.match(r.stderr, /not read .*"fleet_migrations_requests"/);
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

test("mark-applied checks: each named pending before; after, pending exactly the rest", () => {
  const names = ["0001_a.sql", "0002_b.sql"];
  assert.equal(markRefusal("before", names, FILES, FILES), null);
  assert.match(markRefusal("before", names, ["0002_b.sql", "0004_d.sql", "0005_e.sql"], FILES), /pending before is .*not exactly/);
  // (TESTS' HOLD: a pending set the after would refuse is refused before the write: a file past N already recorded, or
  //  an unknown extra)
  assert.match(markRefusal("before", names, ["0001_a.sql", "0002_b.sql", "0004_d.sql"], FILES), /not exactly/);
  assert.match(markRefusal("before", names, [...FILES, "0006_f.sql"], FILES), /not exactly/);
  assert.match(markRefusal("before", names, ["0002_b.sql", "0001_a.sql", "0004_d.sql", "0005_e.sql"], FILES), /not exactly/);
  assert.match(markRefusal("before", names, null, FILES), /fail closed/);
  assert.equal(markRefusal("after", names, ["0004_d.sql", "0005_e.sql"], FILES), null);
  assert.match(markRefusal("after", names, ["0002_b.sql", "0004_d.sql", "0005_e.sql"], FILES), /not exactly/);
  assert.match(markRefusal("after", names, ["0004_d.sql"], FILES), /not exactly/);
  assert.match(markRefusal("after", names, [], FILES), /not exactly/);
  // (the CLI reads cf's stdout: its one JSON list of {name})
  const d = mkdtempSync(join(tmpdir(), "d1-inspect-"));
  const all = fleetFiles();
  writeFileSync(join(d, "before"), `Migrations to be applied:\n${JSON.stringify(all.map((name) => ({ name })))}\n`);
  writeFileSync(join(d, "after"), JSON.stringify(all.slice(2).map((name) => ({ name }))));
  const two = JSON.stringify(all.slice(0, 2));
  assert.equal(cli("mark-check", "before", two, join(d, "before")).status, 0);
  assert.equal(cli("mark-check", "after", two, join(d, "after")).status, 0);
  const r = cli("mark-check", "after", two, join(d, "before"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mark-applied after: pending after is/);
  const b = cli("mark-check", "before", two, join(d, "after"));
  assert.equal(b.status, 1);
  assert.match(b.stderr, /mark-applied before: pending before is/);
});

test("the workflow holds cloud-dev.yml's own lock (group cloud-dev, never cancelling), so it can't overlap a deploy's D1 step", () => {
  const wf = readFileSync(ROOT + ".github/workflows/cloud-dev-d1-inspect.yml", "utf8");
  const dev = readFileSync(ROOT + ".github/workflows/cloud-dev.yml", "utf8");
  const lock = /\nconcurrency:\n {2}group: (\S+)\n {2}cancel-in-progress: (\S+)\n/;
  assert.deepEqual(lock.exec(wf)?.slice(1), ["cloud-dev", "false"]);
  assert.equal(lock.exec(dev)?.[1], lock.exec(wf)?.[1]);
});
