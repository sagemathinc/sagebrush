// A read-only look at DEV's D1 databases (cloud-dev-d1-inspect.yml, dispatch only): the schema (sqlite_master: type,
// name, tbl_name, sql; never a row of data) and the rows of every migrations table (names and timestamps), for a person
// deciding how a database's migration record matches its schema (DEV's fleet DB listed every fleet migration as pending,
// Dec 7 2026, the queue's DEV deploy record).  DEV only: the ids come from d1-migrate.mjs's dbIds(config, "dev"), which
// refuses a config it can't read and any DEV id that is also a PROD one.  The SQL is fixed here: two SELECTs, the second
// only over cf's own migrations table (MIGRATION_TABLES), when sqlite_master names it.
//   node web/cloud/deploy/d1-inspect.mjs ids                  -> "share <uuid>" and "fleet <uuid>" lines (fleet only when set)
//   node web/cloud/deploy/d1-inspect.mjs schema-sql           -> the schema SELECT
//   node web/cloud/deploy/d1-inspect.mjs rows-sql <cf stdout> -> one "<table>\t<SELECT>" line per allowlisted table in it
// And one write, mode mark-applied (fleet2's plan, the coordinator's OK, Dec 7 2026): record fleet migration files as
// applied in cf's own migrations table, never running a file.  Only DEV's fleet database; only a prefix of the fleet
// migration files in file order (0001 up to some N), every fleet file pending before (cf's list; nothing recorded yet)
// and the pending list after exactly the files past N.  The statements are cf's own (cf 1.0.0-beta.12: its CREATE TABLE IF NOT EXISTS "d1_migrations" and
// one INSERT INTO "d1_migrations" (name) per file), as one batch.
//   node web/cloud/deploy/d1-inspect.mjs mark-sql <names JSON>               -> the batch's SQL (refuses a non-prefix)
//   node web/cloud/deploy/d1-inspect.mjs mark-check before|after <names JSON> <cf list stdout>
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dbIds, FLEET_MIGRATION_DIRS, parseList } from "./d1-migrate.mjs";

export const CONFIG = "web/cloud/site/cloudflare.config.ts";
export const SCHEMA_SQL = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY type, name";

// The migrations tables a schema answer names, split in two.  The job's log is public (a public repository), so rows are
// read only from cf's own bookkeeping table (MIGRATION_TABLES: names and timestamps); any other table whose name contains
// "migrations" is only named, never read (the SEC lane's HOLD on #5972: a DEV table such as fleet_migrations_requests holds
// accounts and ids).  text: cf's stdout for SCHEMA_SQL.  -> { read: [allowlisted], unread: [the other names] }
export const MIGRATION_TABLES = ["d1_migrations"];
export function migrationTables(text) {
  const names = new Set();
  // (each "name" field's whole JSON string, escapes and all, so a quote inside a name can't hide it)
  for (const m of String(text).matchAll(/"name"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    const n = JSON.parse(m[1]);
    if (/migrations/i.test(n)) names.add(n);
  }
  const all = [...names].sort();
  return { read: all.filter((n) => MIGRATION_TABLES.includes(n)), unread: all.filter((n) => !MIGRATION_TABLES.includes(n)) };
}
export function rowsSql(table) {
  if (!MIGRATION_TABLES.includes(table)) throw new Error(`${JSON.stringify(table)} isn't an allowlisted migrations table (${MIGRATION_TABLES.join(", ")}): its rows are never read`);
  return `SELECT * FROM "${table}" ORDER BY 1`;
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

// before: pending exactly every fleet file (nothing recorded yet, so the write's result is known in advance); after:
// pending exactly the files past the names.  A before that would pass with an after bound to fail is refused before the
// write (TESTS' HOLD on #5972: pending [0001, 0002, 0004] with names [0001, 0002] passed before, then the after failed
// with the database already changed).  listed: parseList's answer.
export function markRefusal(phase, names, listed, files = fleetFiles()) {
  if (listed === null) return "cf's list of pending migrations isn't a JSON list of {name}: refused (fail closed)";
  const want = phase === "before" ? files : files.slice(names.length);
  return JSON.stringify(listed) === JSON.stringify(want) ? null : `pending ${phase} is ${JSON.stringify(listed)}, not exactly ${JSON.stringify(want)}`;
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
      for (const n of t.unread) console.error(`not read (not an allowlisted migrations table; schema above only): ${JSON.stringify(n)}`);
      for (const n of t.read) console.log(`${n}\t${rowsSql(n)}`);
    }
    else if (cmd === "mark-sql" && arg) {
      const m = markNames(arg);
      if (m.reason) throw new Error(m.reason);
      console.log(markSql(m.names));
    } else if (cmd === "mark-check" && ["before", "after"].includes(arg) && process.argv.length === 6) {
      const m = markNames(process.argv[4]);
      if (m.reason) throw new Error(m.reason);
      const r = markRefusal(arg, m.names, parseList(readFileSync(process.argv[5], "utf8")));
      if (r) throw new Error(`mark-applied ${arg}: ${r}`);
      console.log(`mark-applied ${arg}: ok`);
    } else throw new Error("usage: d1-inspect.mjs ids | schema-sql | rows-sql <cf stdout> | mark-sql <names> | mark-check before|after <names> <cf list stdout>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
