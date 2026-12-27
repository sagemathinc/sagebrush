// A read-only look at DEV's D1 databases (cloud-dev-d1-inspect.yml, dispatch only): the schema (sqlite_master: type,
// name, tbl_name, sql; never a row of data) and the rows of every migrations table (names and timestamps), for a person
// deciding how a database's migration record matches its schema (DEV's fleet DB listed every fleet migration as pending,
// Dec 7 2026, the queue's DEV deploy record).  DEV only: the ids come from d1-migrate.mjs's dbIds(config, "dev"), which
// refuses a config it can't read and any DEV id that is also a PROD one.  The SQL is fixed here: two SELECTs, the second
// only over cf's own migrations table (MIGRATION_TABLES), when sqlite_master names it.
//   node web/cloud/deploy/d1-inspect.mjs ids                  -> "share <uuid>" and "fleet <uuid>" lines (fleet only when set)
//   node web/cloud/deploy/d1-inspect.mjs schema-sql           -> the schema SELECT
//   node web/cloud/deploy/d1-inspect.mjs rows-sql <cf stdout> -> one "<table>\t<SELECT>" line per allowlisted table in it
// And one count, mode count-deletions, of DEV's share database (numbers only: no account, name or id):
//   node web/cloud/deploy/d1-inspect.mjs deletions-sql                -> the count's SELECT
//   node web/cloud/deploy/d1-inspect.mjs deletions-check <cf stdout>  -> says the numbers, or refuses; exit 0 only if no account's deletion is open
// And one write, mode mark-applied (fleet2's plan, the coordinator's OK, Dec 7 2026): record fleet migration files as
// applied in cf's own migrations table, never running a file.  Only DEV's fleet database; only a prefix of the fleet
// migration files in file order (0001 up to some N), nothing recorded before (read-only: sqlite_master and the table) and
// cf's pending list after exactly the files past N.  The statements are cf's own (cf 1.0.0-beta.12: its CREATE TABLE IF NOT EXISTS "d1_migrations" and
// one INSERT INTO "d1_migrations" (name) per file), as one batch.
//   node web/cloud/deploy/d1-inspect.mjs mark-sql <names JSON>               -> the batch's SQL (refuses a non-prefix)
//   node web/cloud/deploy/d1-inspect.mjs exists-sql | recorded-sql | table-state <cf stdout>   (the read-only before check)
//   node web/cloud/deploy/d1-inspect.mjs mark-check before <names JSON> <cf stdout of recorded-sql, or ->
//   node web/cloud/deploy/d1-inspect.mjs mark-check after <names JSON> <cf list stdout>
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dbIds, FLEET_MIGRATION_DIRS, parseList } from "./d1-migrate.mjs";

export const CONFIG = "web/cloud/site/cloudflare.config.ts";
// (the internal prefixes compared literally: LIKE's _ is a wildcard and hid ordinary tables such as sqlitePreview, Codex
//  #5972 r1 item 5)
export const SCHEMA_SQL = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' AND substr(name, 1, 4) <> '_cf_' ORDER BY type, name";

// The rows of cf's answer to a query, or null when it can't be read (then every caller fails closed).  cf prints the
// API's JSON; the rows are the objects in its "results" lists (or, without any, the objects of a top-level list).
export function parseRows(text) {
  const t = String(text), i = t.search(/[[{]/);
  if (i < 0) return null;
  let v;
  try { v = JSON.parse(t.slice(i)); } catch { return null; }
  const rows = [];
  let saw = false;
  const walk = (x) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== "object") return;
    for (const [k, y] of Object.entries(x)) {
      if (k === "results" && Array.isArray(y)) { saw = true; for (const r of y) if (r && typeof r === "object" && !Array.isArray(r)) rows.push(r); }
      else walk(y);
    }
  };
  walk(v);
  if (saw) return rows;
  return Array.isArray(v) && v.every((r) => r && typeof r === "object" && !Array.isArray(r)) ? v : null;
}

// The migrations tables a schema answer names, split in two.  The job's log is public (a public repository), so rows are
// read only from cf's own bookkeeping table (MIGRATION_TABLES), and only when sqlite_master says it is a table (a view
// or an index by that name is never read, Codex #5972 r1 item 3); any other object whose name contains "migrations" is
// only named (the SEC lane's HOLD on #5972: a DEV table such as fleet_migrations_requests holds accounts and ids).
// text: cf's stdout for SCHEMA_SQL.  -> { read: [allowlisted tables], unread: ["type name" of the others] }
export const MIGRATION_TABLES = ["d1_migrations"];
export function migrationTables(text) {
  const rows = parseRows(text);
  if (rows === null) throw new Error("cf's answer to the schema query isn't JSON with result rows: refused (fail closed)");
  const read = [], unread = [];
  for (const r of rows) {
    if (typeof r.name !== "string" || !/migrations/i.test(r.name)) continue;
    if (r.type === "table" && MIGRATION_TABLES.includes(r.name)) read.push(r.name);
    else unread.push(`${String(r.type)} ${r.name}`);
  }
  return { read: [...new Set(read)].sort(), unread: [...new Set(unread)].sort() };
}
// (its three columns by name, never SELECT *: an extra column could hold anything, Codex #5972 r1 item 4)
export function rowsSql(table) {
  if (!MIGRATION_TABLES.includes(table)) throw new Error(`${JSON.stringify(table)} isn't an allowlisted migrations table (${MIGRATION_TABLES.join(", ")}): its rows are never read`);
  return `SELECT id, name, applied_at FROM "${table}" ORDER BY id`;
}

// How many records of deletions there are (purges: web/share/migrations/0001_init.sql), and of accounts' deletions (kind
// 'admin') how many are open, by step.  One row of counts whatever the table holds: rows_in_all tells a 0 from an empty or
// other database (refused), and a status that isn't one of the three counts as open all the same.
const OPEN = ["pending", "running", "files"], n = (where) => `COUNT(CASE WHEN ${where} THEN 1 END)`;
export const DELETIONS_SQL = `SELECT COUNT(*) AS rows_in_all, ${n("kind = 'admin'")} AS admin_all, ${n("kind = 'admin' AND status <> 'done'")} AS admin_open, ${OPEN.map((s) => `${n(`kind = 'admin' AND status = '${s}'`)} AS ${s}`).join(", ")} FROM purges`;
// text: cf's stdout for DELETIONS_SQL -> the row, else throws (fail closed: the whole of it one answer that says it
// succeeded, with exactly one row, of exactly these numbers, that agree with each other, from a table that has rows).
// The log is public, so what it throws never repeats anything of the text.
export function deletionCounts(text) {
  const only = (x, keys) => x !== null && typeof x === "object" && !Array.isArray(x) && Object.keys(x).sort().join() === [...keys].sort().join();
  let v = null;
  try { v = JSON.parse(text); } catch {}
  if (!Array.isArray(v) || v.length !== 1 || !only(v[0], ["results", "success", "meta"]) || v[0].success !== true) throw new Error("cf's answer to the count isn't one answer that succeeded: refused (fail closed)");
  const rows = v[0].results, names = ["rows_in_all", "admin_all", "admin_open", ...OPEN];
  if (!Array.isArray(rows) || rows.length !== 1 || !only(rows[0], names) || !names.every((k) => Number.isSafeInteger(rows[0][k]) && rows[0][k] >= 0)) throw new Error("cf's answer to the count isn't one row of the six numbers asked for: refused (fail closed)");
  const r = rows[0];
  if (r.rows_in_all === 0) throw new Error("the table has no records at all, so its 0 says nothing: refused (fail closed)");
  if (r.admin_all > r.rows_in_all || r.admin_open > r.admin_all || OPEN.reduce((s, k) => s + r[k], 0) > r.admin_open) throw new Error("the counts contradict each other: refused (fail closed)");
  return r;
}

// cf's migrations table and its row, verbatim from cf 1.0.0-beta.12 (web/cloud/site's lockfile)
export const CF_TABLE = "d1_migrations";
export const CF_CREATE = `CREATE TABLE IF NOT EXISTS "${CF_TABLE}"(\n\t\tid         INTEGER PRIMARY KEY AUTOINCREMENT,\n\t\tname       TEXT UNIQUE,\n\t\tapplied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL\n);`;
const FILE = /^[0-9]{4}_[a-z0-9_]+\.sql$/;

// The fleet's migration files, in file order (the names cf lists).  files: a list of names, for the tests.
export function fleetFiles(files = FLEET_MIGRATION_DIRS.flatMap((d) => readdirSync(d))) {
  return files.filter((f) => FILE.test(f)).sort();
}

// names (JSON) -> { names } when it is a non-empty prefix of the fleet's files in order, else { reason }
export function markNames(raw, files = fleetFiles()) {
  let v;
  try { v = JSON.parse(raw); } catch { return { reason: "the names input isn't JSON" }; }
  if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === "string" && FILE.test(x))) return { reason: "the names input isn't a non-empty JSON list of migration file names (NNNN_name.sql)" };
  for (let i = 0; i < v.length; i++) if (files[i] !== v[i]) return { reason: `the names aren't the fleet's first ${v.length} files in order: at ${i + 1}, ${JSON.stringify(v[i])} where the fleet has ${JSON.stringify(files[i] ?? null)}` };
  return { names: v };
}
export const markSql = (names) => [CF_CREATE, ...names.map((n) => `INSERT INTO "${CF_TABLE}" (name) values ('${n}');`)].join("\n");

// Before the write, read-only: cf's own `migrations list` creates its table (CREATE TABLE IF NOT EXISTS) as it lists, so
// it can't be the before check (Codex #5972 r1 item 1: a failed run left an empty d1_migrations behind).  Instead:
//   exists-sql   sqlite_master's row for d1_migrations: none (nothing recorded), a table (read its names), or anything
//                else (refused);
//   recorded-sql its names, when it is a table.
// The before check then needs nothing recorded at all, so every fleet file is pending and the write's result is known
// before it runs (TESTS' HOLD on #5972: pending [0001, 0002, 0004] with names [0001, 0002] passed a weaker check, then the
// after check failed with the database already changed).  After the write, cf's list must show exactly the files past N.
export const EXISTS_SQL = `SELECT type, name FROM sqlite_master WHERE name = '${CF_TABLE}'`;
export const RECORDED_SQL = `SELECT name FROM "${CF_TABLE}" ORDER BY id`;
// exists: cf's answer to EXISTS_SQL -> "absent" | "table", else throws
export function tableState(text) {
  const rows = parseRows(text);
  if (rows === null) throw new Error(`cf's answer to the ${CF_TABLE} lookup isn't JSON with result rows: refused (fail closed)`);
  if (!rows.length) return "absent";
  if (rows.length === 1 && rows[0].type === "table" && rows[0].name === CF_TABLE) return "table";
  throw new Error(`${CF_TABLE} exists, but not as one table (${JSON.stringify(rows)}): refused`);
}
// recorded: cf's answer to RECORDED_SQL (or null when the table is absent) -> the names recorded, else throws
export function recordedNames(text) {
  if (text === null) return [];
  const rows = parseRows(text);
  if (rows === null || !rows.every((r) => typeof r.name === "string")) throw new Error(`cf's answer to the ${CF_TABLE} read isn't JSON rows of {name}: refused (fail closed)`);
  return rows.map((r) => r.name);
}
// before: recorded, the names already recorded (nothing may be); after: listed, cf's pending list (exactly the files past
// the names).  -> null, or the refusal.
export function markRefusal(phase, names, listed, files = fleetFiles()) {
  if (listed === null) return "cf's list isn't readable: refused (fail closed)";
  if (phase === "before") return listed.length ? `${CF_TABLE} already records ${JSON.stringify(listed)}: refused (only a database with nothing recorded is marked)` : null;
  const want = files.slice(names.length);
  return JSON.stringify(listed) === JSON.stringify(want) ? null : `pending after is ${JSON.stringify(listed)}, not exactly ${JSON.stringify(want)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === "ids") {
      const ids = dbIds(readFileSync(CONFIG, "utf8"), "dev");
      if (ids.reason) throw new Error(ids.reason);
      console.log(`share ${ids.share}`);
      if (ids.fleet) console.log(`fleet ${ids.fleet}`);
    } else if (cmd === "schema-sql") console.log(SCHEMA_SQL);
    else if (cmd === "rows-sql" && arg) {
      const t = migrationTables(readFileSync(arg, "utf8"));
      for (const n of t.unread) console.error(`not read (not the allowlisted migrations table; schema above only): ${JSON.stringify(n)}`);
      for (const n of t.read) console.log(`${n}\t${rowsSql(n)}`);
    }
    else if (cmd === "mark-sql" && arg) {
      const m = markNames(arg);
      if (m.reason) throw new Error(m.reason);
      console.log(markSql(m.names));
    } else if (cmd === "deletions-sql") console.log(DELETIONS_SQL);
    else if (cmd === "deletions-check" && arg) {
      const r = deletionCounts(readFileSync(arg, "utf8"));
      const said = `accounts' deletions open: ${r.admin_open} (pending ${r.pending}, running ${r.running}, files ${r.files}); of accounts in all ${r.admin_all}, records in all ${r.rows_in_all}`;
      if (r.admin_open) throw new Error(said);
      console.log(said);
    } else if (cmd === "exists-sql") console.log(EXISTS_SQL);
    else if (cmd === "recorded-sql") console.log(RECORDED_SQL);
    else if (cmd === "table-state" && arg) console.log(tableState(readFileSync(arg, "utf8")));
    else if (cmd === "mark-check" && arg === "before" && process.argv.length === 6) {
      // (argv[5]: cf's answer to RECORDED_SQL, or "-" when table-state said absent)
      const m = markNames(process.argv[4]);
      if (m.reason) throw new Error(m.reason);
      const r = markRefusal("before", m.names, recordedNames(process.argv[5] === "-" ? null : readFileSync(process.argv[5], "utf8")));
      if (r) throw new Error(`mark-applied before: ${r}`);
      console.log("mark-applied before: ok");
    } else if (cmd === "mark-check" && arg === "after" && process.argv.length === 6) {
      const m = markNames(process.argv[4]);
      if (m.reason) throw new Error(m.reason);
      const r = markRefusal("after", m.names, parseList(readFileSync(process.argv[5], "utf8")));
      if (r) throw new Error(`mark-applied after: ${r}`);
      console.log("mark-applied after: ok");
    } else throw new Error("usage: d1-inspect.mjs ids | schema-sql | rows-sql <cf stdout> | deletions-sql | deletions-check <cf stdout> | mark-sql <names> | exists-sql | recorded-sql | table-state <cf stdout> | mark-check before <names> <cf stdout>|- | mark-check after <names> <cf list stdout>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
