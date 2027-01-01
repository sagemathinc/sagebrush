// The hosted service's D1 migrations, applied by a deploy job before its Workers are deployed: DEV's
// (cloud-dev.yml's deploy, Environment dev) and PROD's (cloud-prod.yml's deploy, Environment prod, William's approval of
// the run his OK of each file named).
//   - an empty input ("" or []): nothing is applied.  DEV: no database is planned, so the step makes no cf call and never
//     uses its token: "no migrations named: D1 untouched" (plan.mjs's D1 gate already stops a deploy when new migration
//     files arrived since the baseline unnamed), and the step's shell decides it before calling this script.  PROD: every
//     database is planned with nothing named, so a file of this commit that it hasn't got stops the deploy.  (At a commit
//     from before this script the shell leaves PROD's step too.)
//     Asking for the list can create cf's own table, d1_migrations, in a database that has none yet.  A change that the
//     database has and this commit doesn't know stops nothing here.  A revert keeps every migration file all the same:
//     DEV's gate refuses a commit without one (gates.mjs ackRefusal).  A change that takes away what the served version
//     still reads belongs after the deploy, never in its migrations (none does yet).
//   - the step runs every database's before, then the applies, then every after: nothing is changed unless every
//     database passed its before check.
// Whenever a file is named, and always for PROD, every database of the mode is checked, and each step fails closed:
//   - the input (MIGRATIONS): "" or JSON [{"name": "<full path>", "sha256": "<hex>"}], the shape of cloud-dev.yml's
//     migrations_applied; each name a .sql file in one of the migration dirs, each once; each sha256 must be the file's
//     own at the commit deployed (the job's checkout);
//   - the databases of the mode, from web/cloud/site/cloudflare.config.ts at that commit: the share database
//     (SHARE_DB: sagebrush-share-dev, sagebrush-share), migrated from web/share/migrations and
//     web/cloud/share/migrations merged into one flat dir (one numbering, merged by name, web/cloud/share/migrations.mjs);
//     the fleet database (FLEET_DB_ID's, from web/cloud/fleet/migrations) only once that mode's id is set: until then a
//     named fleet file is refused.  The config is read structurally (canonical, d1Bindings, fleetIds: comments dropped,
//     any whitespace, either key order or quote), every bindings.d1( must be read or nothing is, and no id of one mode
//     may be any database the file binds to the other (a -dev name, or FLEET_DB_ID's other id), in any letter case;
//   - before: cf's list of the database's pending migrations, against the full flat dir.  PROD: exactly the named files
//     of that database, nothing more, nothing less (none named: none pending).  DEV: every pending file named (the input
//     is the plan's gate's migrations_applied, exactly the new files since DEV's baseline: any of them applied by hand
//     already are not pending);
//   - apply: cf d1 migrations apply against a second flat dir, <dir>/<db>-apply/, holding ONLY that database's named
//     files, so cf can't apply an unnamed file whatever any list says; a database with no named file gets no apply dir
//     and no apply call.  What cf applied, when it prints it, must be named (PROD: exactly the named files);
//   - after: the list against the full dir must be [].
// cf's list is read from its stdout only (stderr is logged apart; both are scanned for the token before either is
// printed), and only when exactly one bracketed span of it parses as a JSON list (cf d1 migrations list has no JSON
// output flag: its --help, cf v1.0.0-beta.12, lists only --dir, --pattern and --table besides the global flags).
//   node web/cloud/deploy/d1-migrate.mjs plan --mode dev|prod <dir>    (env MIGRATIONS; run at the repository's root:
//     writes <dir>/plan.json, and for each database it migrates <dir>/<db>/ (the full flat dir), <dir>/<db>.id and, when
//     a file of it is named, <dir>/<db>-apply/ (those files only): none for DEV when nothing is named)
//   node web/cloud/deploy/d1-migrate.mjs check <dir> <db> before|apply|after <stdout log>   (already scanned; one that
//     passed leaves <dir>/<db>-<phase>.ok, which listsRead reads)
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARE_MIGRATION_DIRS } from "../auto-dev/git.mjs";

export const MODES = ["dev", "prod"];
export const FLEET_MIGRATION_DIRS = ["web/cloud/fleet/migrations"];
export const DB_DIRS = { share: SHARE_MIGRATION_DIRS, fleet: FLEET_MIGRATION_DIRS };
export const CONFIG = "web/cloud/site/cloudflare.config.ts";
export const SHARE_NAME = { dev: "sagebrush-share-dev", prod: "sagebrush-share" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// (a migration's file name: what the DEV gate's inventory and acknowledgment accept, since a name never reaches a shell
// (only the dirs do): anything but "/", "\\", NUL and other control characters (newlines included), ending in .sql, with
// no ".." and no leading "-")
const FILE = /^(?!-)(?!.*\.\.)[^/\\\x00-\x1f\x7f]+\.sql$/;
const base = (p) => p.slice(p.lastIndexOf("/") + 1);

// The config text's tokens, its comments and whitespace dropped: { text } (every string re-quoted with ", so the text
// has one spelling whatever the source's spacing, comments or quotes: `bindings.d1 /* x */ (` is `bindings.d1(`, and a
// commented-out line is gone), or { reason }.  FAIL CLOSED: a template literal, a "/" that starts no comment (a regex
// literal or a division, which a scan without a parser can't tell apart), a string holding a backslash, a line break or
// a ", or an unclosed comment or string: the config isn't read at all.  (Codex #5665 narrow check, items 1 and 2)
export function canonical(config) {
  const no = (what) => ({ reason: `${CONFIG} has ${what}, which this reader doesn't parse: refused (fail closed)` });
  // (gap: whitespace or a comment was dropped since the last token; between two word characters it stays one space, so
  // `const id` never reads as `constid`)
  let out = "", gap = false;
  for (let i = 0; i < config.length; ) {
    const c = config[i];
    if (/\s/.test(c)) { i++; gap = true; continue; }
    // (a line comment ends at any of JavaScript's line terminators: LF, CR, U+2028, U+2029; Codex #5665 narrow check 2)
    if (c === "/" && config[i + 1] === "/") { const e = config.slice(i).search(/[\n\r\u2028\u2029]/); i = e < 0 ? config.length : i + e; gap = true; continue; }
    if (c === "/" && config[i + 1] === "*") { const e = config.indexOf("*/", i + 2); if (e < 0) return no("an unclosed comment"); i = e + 2; gap = true; continue; }
    if (c === "/") return no('a "/" outside a comment (a regex literal or a division)');
    if (c === "`") return no("a template literal");
    if (c === '"' || c === "'") {
      const e = config.indexOf(c, i + 1);
      if (e < 0) return no("an unclosed string");
      const v = config.slice(i + 1, e);
      if (/[\\\n\r\u2028\u2029"]/.test(v)) return no("a string holding a backslash, a line break or a double quote");
      out += `"${v}"`;
      i = e + 1;
      gap = false;
      continue;
    }
    if (gap && /[\w$]/.test(c) && /[\w$]$/.test(out)) out += " ";
    out += c;
    i++;
    gap = false;
  }
  return { text: out };
}

// Every D1 binding in the site's config text, read structurally (canonical's text: any whitespace or comment, the keys
// name and id in either order, quotes " or '): { literal: [{ name, id }], fleet: n } (fleet: the bindings of the fleet
// database, `bindings.d1({ name: dev ? "sagebrush-fleet-dev" : "sagebrush-fleet", id })`, whose id is FLEET_DB_ID's), or
// { reason }.  FAIL CLOSED: every `bindings.d1(` in the file must be one of the two forms, and every d1 in its code a
// `bindings.d1(` (no alias, no bindings["d1"]), or the config isn't read at all.
export const FLEET_BINDING = 'name:dev?"sagebrush-fleet-dev":"sagebrush-fleet",id';
export const FLEET_SELECT = "const id=dev?FLEET_DB_ID.dev:FLEET_DB_ID.prod;";
export function d1Bindings(config) {
  const cv = canonical(config);
  if (cv.reason) return { reason: cv.reason };
  const t = cv.text;
  const calls = t.split("bindings.d1(").length - 1;
  // (every d1 outside a string, and "d1" as a string: each one must be a bindings.d1( call)
  const d1s = (t.replace(/"[^"]*"/g, '""').match(/(?<![\w$])d1(?![\w$])/g) ?? []).length + (t.match(/"d1"/g) ?? []).length;
  if (d1s !== calls) return { reason: `${CONFIG} names d1 ${d1s} times and calls bindings.d1( ${calls}: a d1 that isn't a bindings.d1( call: refused (fail closed)` };
  const literal = [];
  let fleet = 0;
  for (const m of t.matchAll(/bindings\.d1\(\{([^{}()]*)\}\)/g)) {
    const inner = m[1].replace(/,$/, "");
    if (inner === FLEET_BINDING) { fleet++; continue; }
    const props = inner.split(",").map((x) => /^(name|id):"([^"]*)"$/.exec(x));
    if (props.length !== 2 || props.includes(null) || props[0][1] === props[1][1]) continue;
    const o = Object.fromEntries(props.map((x) => [x[1], x[2]]));
    literal.push({ name: o.name, id: o.id });
  }
  if (literal.length + fleet !== calls) return { reason: `${CONFIG} has ${calls} bindings.d1( calls, and only ${literal.length + fleet} of them read as a binding by literal name and id, or the fleet's: refused (fail closed)` };
  return { literal, fleet, text: t };
}

// FLEET_DB_ID's two ids, read the same way (canonical's text: either key order, either quote): { dev, prod } or
// { reason }
export function fleetIds(config) {
  const cv = canonical(config);
  if (cv.reason) return { reason: cv.reason };
  const t = cv.text;
  const m = [...t.matchAll(/const FLEET_DB_ID(?::\{dev:string;prod:string;?\})?=\{([^{}]*)\};/g)];
  if (m.length !== 1 || (t.match(/(?<![\w$])FLEET_DB_ID[:=]/g) ?? []).length !== 1) return { reason: `${CONFIG} doesn't declare FLEET_DB_ID once, as a literal of two strings` };
  const props = m[0][1].replace(/,$/, "").split(",").map((x) => /^(dev|prod):"([^"]*)"$/.exec(x));
  if (props.length !== 2 || props.includes(null) || props[0][1] === props[1][1]) return { reason: `${CONFIG} doesn't declare FLEET_DB_ID once, as a literal of two strings` };
  return Object.fromEntries(props.map((x) => [x[1], x[2]]));
}

// A mode's database ids, from the site's config text: { share, fleet } (fleet "" until that mode's D1 exists), or
// { reason }.  DEV's and PROD's are never the same database: no id of one mode is any id of the other (every binding
// to a -dev name, and FLEET_DB_ID.dev, is DEV's; every other one, and FLEET_DB_ID.prod, is PROD's).
export function dbIds(config, mode) {
  if (!MODES.includes(mode)) return { reason: `no mode ${mode} (dev or prod)` };
  const bs = d1Bindings(config);
  if (bs.reason) return { reason: bs.reason };
  const shareOf = (m) => bs.literal.filter((x) => x.name === SHARE_NAME[m]).map((x) => x.id);
  const share = shareOf(mode), other = shareOf(mode === "dev" ? "prod" : "dev");
  if (share.length !== 1 || !UUID.test(share[0])) return { reason: `${CONFIG} doesn't bind ${mode}'s SHARE_DB (${SHARE_NAME[mode]}) once, by a uuid: ${JSON.stringify(share)}` };
  const ids = fleetIds(config);
  if (ids.reason) return { reason: ids.reason };
  for (const m of MODES) if (ids[m] !== "" && !UUID.test(ids[m])) return { reason: `FLEET_DB_ID.${m} isn't empty or a uuid: ${JSON.stringify(ids[m])}` };
  if (ids.dev !== "" && ids.dev === ids.prod) return { reason: "FLEET_DB_ID's dev and prod are the same database" };
  // (a fleet id in use: the fleet's binding takes its id from FLEET_DB_ID, by mode, exactly once)
  if (ids[mode] && (bs.fleet !== 1 || bs.text.split(FLEET_SELECT).length !== 2)) return { reason: `${CONFIG}'s fleet binding doesn't take FLEET_DB_ID.${mode} as its id (${FLEET_SELECT}, and the fleet's bindings.d1 once)` };
  // (no database of this mode is one of the other mode's, share or fleet, nor its own share and fleet one database: a
  // PROD id can never alias a DEV database, or the reverse.  Ids compare in lower case: a uuid's letter case doesn't
  // change the database it names, Codex #5665 narrow check item 3)
  const lc = (x) => String(x).toLowerCase();
  const theirs = new Set([...other, ids[mode === "dev" ? "prod" : "dev"]].filter(Boolean).map(lc));
  for (const [what, id] of [["SHARE_DB", share[0]], [`FLEET_DB_ID.${mode}`, ids[mode]]]) if (id && theirs.has(lc(id))) return { reason: `${mode}'s ${what} is the other mode's database (${id})` };
  if (ids[mode] && lc(ids[mode]) === lc(share[0])) return { reason: `${mode}'s FLEET_DB_ID is its own SHARE_DB` };
  // (every id in the file, by mode: any binding to a -dev name is DEV's, any other PROD's; no id may be both, whichever
  // mode runs)
  const devIds = new Set([...bs.literal.filter((x) => x.name.endsWith("-dev")).map((x) => x.id), ids.dev].filter(Boolean).map(lc));
  const prodIds = new Set([...bs.literal.filter((x) => !x.name.endsWith("-dev")).map((x) => x.id), ids.prod].filter(Boolean).map(lc));
  const both = [...devIds].find((x) => prodIds.has(x));
  if (both) return { reason: `${CONFIG} binds ${both} as a DEV database and as a PROD one: refused` };
  return { share: share[0], fleet: ids[mode] };
}

// the database a migration's full path belongs to, or null
export function dbOf(name) {
  for (const [db, dirs] of Object.entries(DB_DIRS)) for (const d of dirs) if (name.startsWith(d + "/") && FILE.test(name.slice(d.length + 1))) return db;
  return null;
}

// The input: [] for none, else [{name, sha256}], or { reason }.  (cloud-dev.yml's migrations_applied, gates.mjs ackRefusal)
export function parseNamed(raw) {
  if (!(raw ?? "").trim()) return { named: [] };
  let v;
  try { v = JSON.parse(raw); } catch { return { reason: "the migrations input isn't JSON" }; }
  if (!Array.isArray(v)) return { reason: "the migrations input isn't a JSON list" };
  const ok = (m) => m && typeof m === "object" && !Array.isArray(m) && JSON.stringify(Object.keys(m).sort()) === '["name","sha256"]' && typeof m.name === "string" && typeof m.sha256 === "string" && /^[0-9a-f]{64}$/.test(m.sha256);
  if (!v.every(ok)) return { reason: "the migrations input isn't a list of exactly {name, sha256} (sha256: 64 lowercase hex)" };
  for (const m of v) if (!dbOf(m.name)) return { reason: `${m.name} isn't a .sql file of a migration dir (${Object.values(DB_DIRS).flat().join(", ")}), by its full path` };
  const bases = v.map((m) => `${dbOf(m.name)} ${base(m.name)}`);
  if (new Set(bases).size !== bases.length) return { reason: "the migrations input names a file twice" };
  return { named: v };
}

// Each named file at the commit deployed, with the sha256 named: null when all hold, else the reason.  read(path) ->
// its bytes, or null.  A fleet file while the mode has no fleet database: refused.
export function filesRefusal(named, read, ids) {
  for (const m of named) {
    if (dbOf(m.name) === "fleet" && !ids.fleet) return `${m.name} is a fleet migration, and this mode has no fleet database yet (its FLEET_DB_ID is empty)`;
    const bytes = read(m.name);
    if (bytes === null) return `${m.name} isn't in the commit deployed`;
    const got = createHash("sha256").update(bytes).digest("hex");
    if (got !== m.sha256) return `${m.name}'s sha256 at the commit deployed is ${got}, not ${m.sha256}`;
  }
  return null;
}

// The migration entries in cf's stdout, as file names: there must be exactly one bracketed span in it that parses as a
// JSON list (text without brackets may come before or after it), and that list must be all {Name|name}.  Zero such
// spans, two (a stray [] beside the real list, a second list, a list nested in another), or a list of anything else:
// null, which every phase but apply refuses.
export const MAX_SPANS = 250000;
export function parseList(text) {
  const opens = [...text.matchAll(/\[/g)].map((m) => m.index), closes = [...text.matchAll(/\]/g)].map((m) => m.index);
  if (opens.length * closes.length > MAX_SPANS) return null;
  const lists = [];
  for (const i of opens) for (const j of closes) {
    if (j <= i) continue;
    let v;
    try { v = JSON.parse(text.slice(i, j + 1)); } catch { continue; }
    if (Array.isArray(v)) lists.push(v);
    if (lists.length > 1) return null;
  }
  if (lists.length !== 1) return null;
  const names = lists[0].map((e) => (e && typeof e === "object" && !Array.isArray(e) ? (typeof e.name === "string" ? e.name : typeof e.Name === "string" ? e.Name : null) : null));
  return names.includes(null) ? null : names;
}

// The pending check, for one database: null when it holds, else the reason.  want: the named files' names (base names,
// as cf lists them); listed: parseList's result.  prod: the pending set is exactly the named; dev: within it.
export function pendingRefusal(mode, phase, want, listed) {
  const sorted = (a) => [...a].sort();
  const within = (a) => new Set(a).size === a.length && a.every((x) => want.includes(x));
  const fits = (a) => within(a) && (mode === "dev" || a.length === want.length);
  const rule = mode === "dev" ? "each one among the files named" : "exactly the files named";
  if (!MODES.includes(mode)) return `no mode ${mode}`;
  if (phase === "before") {
    if (listed === null) return "cf's list of pending migrations isn't a JSON list of {name}: refused (fail closed)";
    if (!fits(listed)) return `the pending migrations are ${JSON.stringify(sorted(listed))}, not ${rule} ${JSON.stringify(sorted(want))}${want.length ? "" : ": this commit has files that the database hasn't got, and none was named"}`;
    return null;
  }
  if (phase === "apply") {
    // (what cf applied, when it prints it; the list after is what decides)
    if (listed === null) return null;
    if (!fits(listed)) return `cf applied ${JSON.stringify(sorted(listed))}, not ${rule} ${JSON.stringify(sorted(want))}`;
    return null;
  }
  if (phase === "after") {
    if (listed === null) return "cf's list after the apply isn't a JSON list of {name}: refused (fail closed)";
    if (listed.length) return `pending migrations remain after the apply: ${JSON.stringify(sorted(listed))}`;
    return null;
  }
  return `no phase ${phase}`;
}

/** Whether a step that ran in <dir> read every planned database's list and found it as it has to be, before and after: each
 * check that passed leaves <db>-<phase>.ok there, and plan empties <dir> first.  For the deploy's record (prod.mjs payload):
 * nothing planned, a check that's missing, or a <dir> that can't be read is "no". */
export function listsRead(dir) {
  try {
    const dbs = Object.keys(JSON.parse(readFileSync(join(dir, "plan.json"), "utf8")).named);
    return dbs.length > 0 && dbs.every((db) => ["before", "after"].every((phase) => existsSync(join(dir, `${db}-${phase}.ok`))));
  } catch { return false; }
}

// The plan, at the repository's root: { mode, dbs: { db: { id, files, named } } } or { reason }.  Nothing named: for DEV no
// database at all (dbs {}), so the step calls no cf and uses no token; for PROD each of them, with none named: its list is asked for and
// nothing of ours is applied.
export function plan(root, mode, raw) {
  const p = parseNamed(raw);
  if (p.reason) return { reason: p.reason };
  if (!MODES.includes(mode)) return { reason: `no mode ${mode} (dev or prod)` };
  if (!p.named.length && mode !== "prod") return { mode, dbs: {} };
  const ids = dbIds(readFileSync(join(root, CONFIG), "utf8"), mode);
  if (ids.reason) return { reason: ids.reason };
  const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f)) : null);
  const r = filesRefusal(p.named, read, ids);
  if (r) return { reason: r };
  const dbs = {};
  for (const [db, dirs] of Object.entries(DB_DIRS)) {
    if (!ids[db]) continue;
    const files = dirs.flatMap((d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)).filter((f) => f.endsWith(".sql")).map((f) => `${d}/${f}`) : []));
    const dup = files.map(base).find((n, i, a) => a.indexOf(n) !== i);
    if (dup) return { reason: `migration ${dup} is in two of ${dirs.join(", ")}` };
    dbs[db] = { id: ids[db], files: files.sort((a, b) => (base(a) < base(b) ? -1 : 1)), named: p.named.filter((m) => dbOf(m.name) === db).map((m) => base(m.name)), namedFiles: p.named.filter((m) => dbOf(m.name) === db).map((m) => m.name) };
  }
  return { mode, dbs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    if (args[0] === "plan" && args[1] === "--mode" && args.length === 4) {
      const [, , mode, dir] = args;
      const pl = plan(process.cwd(), mode, process.env.MIGRATIONS ?? "");
      if (pl.reason) throw new Error(pl.reason);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      for (const [name, d] of Object.entries(pl.dbs)) {
        mkdirSync(join(dir, name));
        for (const f of d.files) copyFileSync(f, join(dir, name, base(f)));
        // (apply's own dir: only this database's named files, so cf can't apply anything else; none named, none)
        if (d.namedFiles.length) {
          mkdirSync(join(dir, `${name}-apply`));
          for (const f of d.namedFiles) copyFileSync(f, join(dir, `${name}-apply`, base(f)));
        }
        writeFileSync(join(dir, `${name}.id`), d.id);
        console.log(`${mode} ${name} (${d.id}): ${d.files.length} migration files; named: ${d.named.length ? d.named.join(", ") : "none"}`);
      }
      writeFileSync(join(dir, "plan.json"), JSON.stringify({ mode, named: Object.fromEntries(Object.entries(pl.dbs).map(([k, d]) => [k, d.named])) }));
      if (!Object.keys(pl.dbs).length) console.log(`no migrations named: D1 untouched (${mode})`);
      else if (!pl.dbs.fleet) console.log(`${mode} fleet: no database yet (FLEET_DB_ID.${mode} is empty), skipped`);
    } else if (args[0] === "check" && args.length === 5) {
      const [, dir, db, phase, log] = args;
      const pl = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8"));
      if (!Array.isArray(pl.named?.[db])) throw new Error(`no database ${db} in the plan`);
      rmSync(join(dir, `${db}-${phase}.ok`), { force: true });
      const r = pendingRefusal(pl.mode, phase, pl.named[db], parseList(readFileSync(log, "utf8")));
      if (r) throw new Error(`${pl.mode} ${db} ${phase}: ${r}`);
      writeFileSync(join(dir, `${db}-${phase}.ok`), "");
      console.log(`${pl.mode} ${db} ${phase}: ok`);
    } else throw new Error("usage: d1-migrate.mjs plan --mode dev|prod <dir> | check <dir> <db> before|apply|after <log>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
