// ci: web-sync.11 order=48
// d1-inspect.mjs (cloud-dev-d1-inspect.yml): the read-only SQL is fixed; a migrations table name reaches SQL only as a
// plain identifier; mark-applied records only a prefix of the fleet's files in order, with cf's own statements, each
// pending before and the pending list after exactly the rest; count-deletions is one row of numbers, passes on none open, and logs nothing else.
//   node --test web/cloud/deploy/test-d1-inspect.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { SCHEMA_SQL, migrationTables, rowsSql, fleetFiles, markNames, markSql, markRefusal, CF_CREATE, parseRows, tableState, recordedNames, EXISTS_SQL, RECORDED_SQL, DELETIONS_SQL, deletionCounts } from "./d1-inspect.mjs";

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

test("count-deletions: one SELECT, one row of six numbers whatever is there; it passes only if no account's deletion is open", () => {
  assert.match(DELETIONS_SQL, /^SELECT COUNT/);
  assert.doesNotMatch(DELETIONS_SQL, /;|\*(?!\))|account_|request_id|collection\b/);
  // (on the table as its migration makes it)
  const db = new DatabaseSync(":memory:"), sql = readFileSync(ROOT + "web/share/migrations/0001_init.sql", "utf8"), at = sql.indexOf("CREATE TABLE purges");
  db.exec(sql.slice(at, sql.indexOf(";", at) + 1));
  const ask = () => db.prepare(DELETIONS_SQL).all().map((x) => ({ ...x })), dir = mkdtempSync(join(tmpdir(), "d1-count-")), f = join(dir, "out");
  const check = (rows) => { writeFileSync(f, cfOut(rows)); return cli("deletions-check", f); };
  let k = 0;
  const add = (kind, status) => db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?, 'hash-of-it', 'acct-of-it', ?, ?, 1)").run("r" + k++, kind, status);
  assert.deepEqual(ask(), [{ rows_in_all: 0, admin_all: 0, admin_open: 0, pending: 0, running: 0, files: 0 }]);
  // (a table without records: refused, its 0 says nothing)
  assert.match(check(ask()).stderr, /^FAILED: the table has no records at all/);
  // (others' kinds, and what is done, aren't open)
  for (const [kind, status] of [["self", "pending"], ["collection", "done"], ["admin", "done"]]) add(kind, status);
  const none = check(ask());
  assert.equal(none.status, 0);
  assert.match(none.stdout, /^accounts' deletions open: 0 \(pending 0, running 0, files 0\); of accounts in all 1, records in all 3\n$/);
  for (const [i, status] of ["pending", "running", "files", "another"].entries()) {
    add("admin", status);
    const r = check(ask());
    assert.equal(r.status, 1, status);
    assert.match(r.stderr, new RegExp(`^FAILED: accounts' deletions open: ${i + 1} `));
    assert.doesNotMatch(r.stderr, /of-it/);
  }
  assert.deepEqual(ask(), [{ rows_in_all: 7, admin_all: 5, admin_open: 4, pending: 1, running: 1, files: 1 }]);
  // (anything else: refused, never read as none)
  const ok = { rows_in_all: 3, admin_all: 1, admin_open: 0, pending: 0, running: 0, files: 0 }, { files: _, ...short } = ok;
  for (const rows of [[], [ok, ok], [short], [{ ...ok, more: 1 }], [{ ...ok, admin_open: null }], [{ ...ok, admin_open: "0" }], [{ ...ok, admin_open: -1 }], [{ ...ok, files: 1 }], [{ ...ok, admin_all: 4 }], [{ ...ok, admin_open: 2 }]]) assert.equal(check(rows).status, 1, JSON.stringify(rows));
  const one = { results: [ok], success: true, meta: {} };
  assert.deepEqual(deletionCounts(JSON.stringify([one])), ok);
  for (const v of [{}, one, [], [one, one], [null], [[one]], [ok], [one, null], [{ ...one, success: false }], [{ ...one, success: "true" }], [{ results: [ok], meta: {} }], [{ ...one, errors: [] }],
    [{ ...one, results: [ok, null] }], [{ ...one, results: [ok, 1] }], [{ ...one, results: [[ok]] }], [{ ...one, results: ok }], [{ ...one, results: null }]]) assert.throws(() => deletionCounts(JSON.stringify(v)), /fail closed/, JSON.stringify(v));
  for (const text of ["", "not json", "Executed:\n" + cfOut([ok]), cfOut([ok]) + "\nmore"]) assert.throws(() => deletionCounts(text), /fail closed/);
});

test("the workflow's count-deletions: DEV's share database, that SELECT alone, and its check last", () => {
  const wf = readFileSync(ROOT + ".github/workflows/cloud-dev-d1-inspect.yml", "utf8"), from = wf.indexOf('elif [ "$MODE" = count-deletions ]');
  assert.ok(from > 0);
  const part = wf.slice(from, wf.indexOf('elif [ "$MODE" = mark-applied ]'));
  assert.deepEqual(part.match(/\bd1 query [^>]*/g), ['d1 query "$share" --sql "$(node web/cloud/deploy/d1-inspect.mjs deletions-sql)" ']);
  assert.match(part, /share=\$\(awk '\$1 == "share" \{ print \$2 \}' "\$T\/ids"\)/);
  assert.match(part, /deletions-check "\$T\/share-deletions"\n\s*$/);
});

test("the workflow's count-deletions, run: its log has the checked numbers or one failure line, never cf's answer, its messages or an id", () => {
  const wf = readFileSync(ROOT + ".github/workflows/cloud-dev-d1-inspect.yml", "utf8"), at = wf.indexOf("        run: |\n          set -euo pipefail");
  assert.ok(at > 0);
  const script = wf.slice(wf.indexOf("\n", at) + 1).split("\n").map((l) => l.slice(10)).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "d1-run-")), ids = cli("ids").stdout.match(/[0-9a-f-]{36}/g);
  assert.ok(ids.length > 0);
  writeFileSync(join(dir, "npx"), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$STAND_IN/calls"\necho "SAID-BY-CF $*" >&2\ncat "$STAND_IN/answer"\nexit "$STAND_IN_RC"\n');
  chmodSync(join(dir, "npx"), 0o755);
  const go = (answer, rc = 0) => {
    writeFileSync(join(dir, "answer"), answer);
    writeFileSync(join(dir, "calls"), "");
    const r = spawnSync("bash", ["-c", script], { cwd: ROOT, encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, MODE: "count-deletions", NAMES: "", STAND_IN: dir, STAND_IN_RC: String(rc) } });
    const calls = readFileSync(join(dir, "calls"), "utf8");
    assert.ok(calls.startsWith("cf d1 query ") && calls.endsWith(` --sql ${DELETIONS_SQL}\n`) && calls.split("\n").length === 2, calls);
    return { status: r.status, log: r.stdout + r.stderr };
  };
  const ok = { rows_in_all: 3, admin_all: 1, admin_open: 0, pending: 0, running: 0, files: 0 }, said = (n) => `accounts' deletions open: ${n} (pending ${n}, running 0, files 0); of accounts in all 1, records in all 3\n`;
  assert.deepEqual(go(cfOut([ok])), { status: 0, log: said(0) });
  assert.deepEqual(go(cfOut([{ ...ok, admin_open: 1, pending: 1 }])), { status: 1, log: `FAILED: ${said(1)}` });
  assert.deepEqual(go(cfOut([ok]), 1), { status: 1, log: "::error::cf's call failed: nothing is counted\n" });
  for (const answer of [cfOut([{ ...ok, account_id: "acct-of-it" }]), "acct-of-it\n" + cfOut([ok]), JSON.stringify([{ results: [ok], success: false, meta: {}, errors: ["acct-of-it"] }]), cfOut([{ ...ok, files: "acct-of-it" }])]) {
    const r = go(answer);
    assert.equal(r.status, 1, answer);
    assert.match(r.log, /^FAILED: cf's answer to the count isn't one [^\n]*: refused \(fail closed\)\n$/);
  }
  assert.ok(ids.every((id) => !go("").log.includes(id)));
});
