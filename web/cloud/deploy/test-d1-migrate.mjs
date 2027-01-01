// ci: web-sync.11 order=46
// d1-migrate.mjs: the D1 migrations a deploy applies (DEV's, PROD's), each step failing closed: the input's shape, each
// file's sha256 at the commit, the databases from the site's config, and the pending set against the files named.
//   node --test web/cloud/deploy/test-d1-migrate.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dbIds, dbOf, parseNamed, filesRefusal, parseList, pendingRefusal, plan, CONFIG, MAX_SPANS, d1Bindings, fleetIds, canonical, listsRead } from "./d1-migrate.mjs";
import { PROD } from "./worker-config.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const config = readFileSync(ROOT + CONFIG, "utf8");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const H = "a".repeat(64);

test("the databases, read from web/cloud/site/cloudflare.config.ts: each mode's share database, and its fleet database only when set", () => {
  const prod = dbIds(config, "prod"), dev = dbIds(config, "dev");
  assert.equal(prod.reason, undefined, prod.reason);
  assert.equal(dev.reason, undefined, dev.reason);
  // (the same ids worker-config.mjs checks the Workers' configs against)
  assert.ok(PROD.d1Ids.includes(prod.share), prod.share);
  assert.ok(!PROD.d1Ids.includes(dev.share) && dev.share !== prod.share);
  const fleet = /const FLEET_DB_ID: \{ dev: string; prod: string \} = \{ dev: "([^"]*)", prod: "([^"]*)" \};/.exec(config);
  assert.ok(fleet);
  assert.equal(dev.fleet, fleet[1]);
  assert.equal(prod.fleet, fleet[2]);
  // (a config without PROD's share binding, with it twice, with DEV's id for PROD, or a fleet id that isn't a uuid: refused)
  const prodLine = /SHARE_DB: bindings\.d1\(\{ name: "sagebrush-share", id: "[^"]*" \}\)/;
  assert.match(dbIds(config.replace(new RegExp(prodLine, "g"), "SHARE_DB: x"), "prod").reason, /doesn't bind prod's SHARE_DB/);
  assert.match(dbIds(config.replaceAll(`id: "${prod.share}"`, `id: "${dev.share}"`), "prod").reason, /other mode's database/);
  assert.match(dbIds(config.replace(/(FLEET_DB_ID[^=]*= \{ dev: "[^"]*", prod: )"[^"]*"/, '$1"nope"'), "prod").reason, /FLEET_DB_ID\.prod isn't empty or a uuid/);
  assert.match(dbIds(config.replace(/(FLEET_DB_ID[^=]*= \{ dev: ")([^"]*)(", prod: )"[^"]*"/, '$1$2$3"$2"'), "prod").reason, /same database/);
  assert.match(dbIds(config, "staging").reason, /no mode/);
  // (the TESTS review: a share id that isn't a uuid: refused)
  assert.match(dbIds(config.replaceAll(`id: "${prod.share}"`, 'id: "not-a-uuid"'), "prod").reason, /doesn't bind prod's SHARE_DB \(sagebrush-share\) once, by a uuid/);
  assert.match(dbIds(config.replaceAll(`id: "${dev.share}"`, `id: "${dev.share.toUpperCase()}"`), "dev").reason, /doesn't bind dev's SHARE_DB/);
  // (no PROD id may be a DEV database, share or fleet, nor the reverse, nor a mode's fleet its own share: the PROD fleet
  // set to the DEV share's id, or to the DEV fleet's, or the DEV fleet set to the PROD share's: refused)
  const prodFleet = (id) => config.replace(/(FLEET_DB_ID[^=]*= \{ dev: "[^"]*", prod: )"[^"]*"/, `$1"${id}"`);
  assert.match(dbIds(prodFleet(dev.share), "prod").reason, /prod's FLEET_DB_ID\.prod is the other mode's database/);
  assert.match(dbIds(prodFleet(prod.share), "prod").reason, /its own SHARE_DB/);
  assert.match(dbIds(config.replace(/(FLEET_DB_ID[^=]*= \{ dev: )"[^"]*"/, `$1"${prod.share}"`), "dev").reason, /dev's FLEET_DB_ID\.dev is the other mode's database/);
  assert.match(dbIds(config.replace(/(FLEET_DB_ID[^=]*= \{ dev: )"[^"]*"/, `$1"${prod.share}"`), "prod").reason, /prod's SHARE_DB is the other mode's database/);
  if (dev.fleet) assert.match(dbIds(config.replaceAll(`id: "${prod.share}"`, `id: "${dev.fleet}"`), "prod").reason, /prod's SHARE_DB is the other mode's database/);
  // (with PROD's fleet id set, PROD migrates its fleet database)
  const U = "0123abcd-0000-4000-8000-000000000000";
  assert.equal(dbIds(config.replace(/(FLEET_DB_ID[^=]*= \{ dev: "[^"]*", prod: )"[^"]*"/, `$1"${U}"`), "prod").fleet, U);
});

test("the input: empty for none, else exactly [{name, sha256}] by full path, each once", () => {
  for (const raw of ["", "  ", undefined, "[]"]) assert.deepEqual(parseNamed(raw), { named: [] });
  const ok = [{ name: "web/cloud/share/migrations/0021_x.sql", sha256: H }, { name: "web/cloud/fleet/migrations/0019_y.sql", sha256: H }];
  assert.deepEqual(parseNamed(JSON.stringify(ok)).named, ok);
  for (const [raw, re] of [
    ["{", /isn't JSON/],
    ['{"name": "x"}', /isn't a JSON list/],
    ['["web/cloud/share/migrations/0021_x.sql"]', /exactly \{name, sha256\}/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.sql" }]), /exactly \{name, sha256\}/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.sql", sha256: "A".repeat(64) }]), /exactly \{name, sha256\}/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.sql", sha256: H, extra: 1 }]), /exactly \{name, sha256\}/],
    [JSON.stringify([{ name: "0021_x.sql", sha256: H }]), /by its full path/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/../x/0021_x.sql", sha256: H }]), /by its full path/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.txt", sha256: H }]), /by its full path/],
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.sql", sha256: H }, { name: "web/cloud/share/migrations/0021_x.sql", sha256: "b".repeat(64) }]), /names a file twice/],
    // (one name in both share dirs: the same file of the share database)
    [JSON.stringify([{ name: "web/cloud/share/migrations/0021_x.sql", sha256: H }, { name: "web/share/migrations/0021_x.sql", sha256: H }]), /names a file twice/],
  ]) assert.match(parseNamed(raw).reason ?? "", re, raw);
  assert.equal(dbOf("web/share/migrations/0001_init.sql"), "share");
  assert.equal(dbOf("web/cloud/fleet/migrations/0001_fleet_leases.sql"), "fleet");
  assert.equal(dbOf("web/cloud/support/migrations/0001_x.sql"), null);
  // (the TESTS review: a dir's name is a whole path segment)
  for (const name of ["web/cloud/share/migrations-x/0021_a.sql", "web/cloud/share/migrationsX0021_a.sql", "web/share/migrations_0021_a.sql"]) {
    assert.equal(dbOf(name), null, name);
    assert.match(parseNamed(JSON.stringify([{ name, sha256: H }])).reason ?? "", /by its full path/, name);
  }
  // (a file name matches the base gate (its inventory and migrations_applied accept any tracked name, and cf lists it);
  // names never reach a shell, only the dirs do: a space, brackets and other punctuation are accepted; "/", "\\", a
  // newline or other control character, "..", a leading "-", or no .sql: refused)
  for (const f of ["0001_add column.sql", "0021_[x].sql", "0021_a,b;c(d)'e\"f$g.sql", "x.sql"]) {
    assert.equal(dbOf(`web/cloud/share/migrations/${f}`), "share", f);
    assert.deepEqual(parseNamed(JSON.stringify([{ name: `web/cloud/share/migrations/${f}`, sha256: H }])).named?.length, 1, f);
  }
  for (const f of ["0021_a\nb.sql", "0021_a\u0007.sql", "0021_a\u007f.sql", "0021_a\u0000.sql", "x/0021_a.sql", "0021\\a.sql", "a..b.sql", "-0021_a.sql", "0021_a.txt", ".sql"]) {
    assert.equal(dbOf(`web/cloud/share/migrations/${f}`), null, JSON.stringify(f));
    assert.match(parseNamed(JSON.stringify([{ name: `web/cloud/share/migrations/${f}`, sha256: H }])).reason ?? "", /by its full path/, JSON.stringify(f));
  }
});

test("each named file's sha256 is its own at the commit; a fleet file without a fleet database: refused", () => {
  const files = { "web/cloud/share/migrations/0021_x.sql": Buffer.from("create table x (a);\n") };
  const read = (f) => files[f] ?? null;
  const good = [{ name: "web/cloud/share/migrations/0021_x.sql", sha256: sha(files["web/cloud/share/migrations/0021_x.sql"]) }];
  assert.equal(filesRefusal(good, read, { share: "s", fleet: "" }), null);
  assert.match(filesRefusal([{ ...good[0], sha256: H }], read, { share: "s", fleet: "" }), /sha256 at the commit deployed is [0-9a-f]{64}, not a{64}/);
  assert.match(filesRefusal([{ name: "web/cloud/share/migrations/0022_y.sql", sha256: H }], read, { share: "s", fleet: "" }), /isn't in the commit deployed/);
  const fleet = [{ name: "web/cloud/fleet/migrations/0019_y.sql", sha256: H }];
  assert.match(filesRefusal(fleet, read, { share: "s", fleet: "" }), /no fleet database yet/);
});

test("cf's list: exactly one bracketed span of stdout parses as a JSON list, all {Name|name}; zero or two, null", () => {
  assert.deepEqual(parseList('Migrations to be applied:\n[\n  {"Name": "0021_x.sql"}\n]\n'), ["0021_x.sql"]);
  assert.deepEqual(parseList('[cf] listing\n[{"name": "0021_x.sql", "status": "✅"}, {"name": "0022_y.sql", "status": "✅"}]\ndone [ok]\n'), ["0021_x.sql", "0022_y.sql"]);
  assert.deepEqual(parseList("[]\n"), []);
  assert.deepEqual(parseList("checking\n[]"), []);
  // (the SEC review's probe: a stray [] before the real list must not pass for "nothing pending"; nor after it)
  const stray = '[WARNING] compat flags: []\n[{"name":"0021_x.sql"},{"name":"0022_evil.sql"}]';
  assert.equal(parseList(stray), null);
  assert.match(pendingRefusal("prod", "before", [], parseList(stray)), /fail closed/);
  assert.match(pendingRefusal("dev", "before", [], parseList(stray)), /fail closed/);
  assert.match(pendingRefusal("prod", "after", [], parseList(stray)), /fail closed/);
  assert.equal(parseList('[{"name":"0021_x.sql"}]\nflags: []\n'), null);
  // (two lists, a list nested in another, no list at all, a list of anything else: null)
  assert.equal(parseList('[{"name":"0021_x.sql"}]\n[{"name":"0022_y.sql"}]'), null);
  assert.equal(parseList("[]\n[]"), null);
  assert.equal(parseList('[{"name":"0021_x.sql","tags":[]}]'), null);
  assert.equal(parseList("No migrations to apply!\n"), null);
  assert.equal(parseList(""), null);
  assert.equal(parseList("[1, 2]"), null);
  assert.equal(parseList("[[]]"), null);
  assert.equal(parseList('[{"file": "0021_x.sql"}]'), null);
  // (too many brackets to try every span: null, never a guess.  The same text with fewer brackets has exactly one list,
  // so the null comes from MAX_SPANS alone)
  const noisy = (k) => "[x".repeat(k) + '\n[{"name": "0021_x.sql"}]\n' + "]x".repeat(k);
  assert.deepEqual(parseList(noisy(400)), ["0021_x.sql"]);
  assert.ok(501 * 501 > MAX_SPANS);
  assert.equal(parseList(noisy(500)), null);
});

test("the pending check, PROD: exactly the files named, else refused before anything is applied; [] after", () => {
  const P = (phase, want, listed) => pendingRefusal("prod", phase, want, listed);
  assert.equal(P("before", ["0021_x.sql"], ["0021_x.sql"]), null);
  assert.equal(P("before", [], []), null);
  assert.equal(P("before", ["0021_x.sql", "0022_y.sql"], ["0022_y.sql", "0021_x.sql"]), null);
  // (more pending than named, fewer, other, none named while one is pending, an unreadable list: refused)
  assert.match(P("before", ["0021_x.sql"], ["0021_x.sql", "0022_y.sql"]), /not exactly the files named/);
  assert.match(P("before", ["0021_x.sql", "0022_y.sql"], ["0021_x.sql"]), /not exactly the files named/);
  assert.match(P("before", ["0021_x.sql"], ["0023_z.sql"]), /not exactly the files named/);
  assert.match(P("before", [], ["0021_x.sql"]), /not exactly the files named/);
  assert.match(P("before", ["0021_x.sql"], []), /not exactly the files named/);
  assert.match(P("before", ["0021_x.sql"], ["0021_x.sql", "0021_x.sql"]), /not exactly/);
  assert.match(P("before", [], null), /fail closed/);
  // (what cf applied: exactly the named when it prints it; the list after decides)
  assert.equal(P("apply", ["0021_x.sql"], ["0021_x.sql"]), null);
  assert.equal(P("apply", ["0021_x.sql"], null), null);
  assert.match(P("apply", ["0021_x.sql"], ["0021_x.sql", "0022_y.sql"]), /cf applied/);
  assert.equal(P("after", ["0021_x.sql"], []), null);
  assert.match(P("after", ["0021_x.sql"], ["0021_x.sql"]), /remain after the apply/);
  assert.match(P("after", [], null), /fail closed/);
  assert.match(P("later", [], []), /no phase/);
});

test("the pending check, DEV: every pending file named (one applied by hand isn't pending), nothing unnamed; [] after", () => {
  const D = (phase, want, listed) => pendingRefusal("dev", phase, want, listed);
  assert.equal(D("before", ["0021_x.sql"], ["0021_x.sql"]), null);
  assert.equal(D("before", ["0021_x.sql", "0022_y.sql"], ["0022_y.sql"]), null);
  assert.equal(D("before", ["0021_x.sql"], []), null);
  assert.equal(D("before", [], []), null);
  assert.match(D("before", [], ["0021_x.sql"]), /not each one among the files named/);
  assert.match(D("before", ["0021_x.sql"], ["0021_x.sql", "0022_y.sql"]), /not each one among the files named/);
  assert.match(D("before", ["0021_x.sql"], null), /fail closed/);
  assert.match(D("apply", ["0021_x.sql"], ["0022_y.sql"]), /cf applied/);
  assert.match(D("after", ["0021_x.sql"], ["0021_x.sql"]), /remain after the apply/);
  assert.match(pendingRefusal("staging", "before", [], []), /no mode/);
  // (the TESTS review: a file listed twice is refused, in either mode, though each name alone is named)
  assert.match(D("before", ["0021_x.sql"], ["0021_x.sql", "0021_x.sql"]), /not each one among/);
  assert.match(pendingRefusal("prod", "before", ["0021_x.sql", "0022_y.sql"], ["0021_x.sql", "0021_x.sql"]), /not exactly the files named/);
  assert.match(D("apply", ["0021_x.sql"], ["0021_x.sql", "0021_x.sql"]), /cf applied/);
});

const SHARE = ["web/share/migrations", "web/cloud/share/migrations"].flatMap((d) => readdirSync(ROOT + d).filter((f) => f.endsWith(".sql")).map((f) => `${d}/${f}`));
const LAST = SHARE.sort((a, b) => (a.slice(a.lastIndexOf("/")) < b.slice(b.lastIndexOf("/")) ? -1 : 1)).at(-1), LAST_NAMED = JSON.stringify([{ name: LAST, sha256: sha(readFileSync(ROOT + LAST)) }]);
test("nothing named (\"\" or []): DEV plans no database, so no cf call and no token; PROD plans each, with none named", () => {
  for (const raw of ["", " ", "[]"]) {
    assert.deepEqual(plan(ROOT, "dev", raw), { mode: "dev", dbs: {} });
    const { mode, dbs } = plan(ROOT, "prod", raw), ids = dbIds(config, "prod");
    assert.deepEqual([mode, Object.keys(dbs), Object.values(dbs).map((d) => [d.id, d.named, d.namedFiles])], ["prod", ids.fleet ? ["share", "fleet"] : ["share"], [ids.share, ids.fleet].filter(Boolean).map((id) => [id, [], []])]);
    assert.deepEqual([...dbs.share.files].sort(), [...SHARE].sort());
  }
  assert.equal(pendingRefusal("prod", "before", [], []), null);
  assert.match(pendingRefusal("prod", "before", [], ["0021_x.sql"]), /\["0021_x\.sql"\], not exactly the files named \[\]: this commit has files that the database hasn't got, and none was named/);
  assert.match(pendingRefusal("prod", "before", [], null), /fail closed/);
  // (still a bad mode or a bad input: refused)
  assert.match(plan(ROOT, "staging", "").reason, /no mode/);
  assert.match(plan(ROOT, "prod", "{").reason, /isn't JSON/);
});
test("the plan at this commit: the share database's flat dir is web/share's and web/cloud/share's migrations, merged; the fleet's only when set", () => {
  for (const mode of ["dev", "prod"]) {
    const pl = plan(ROOT, mode, LAST_NAMED);
    assert.equal(pl.reason, undefined, pl.reason);
    assert.equal(pl.mode, mode);
    assert.deepEqual([...pl.dbs.share.files].sort(), [...SHARE].sort());
    assert.deepEqual(pl.dbs.share.named, [LAST.slice(LAST.lastIndexOf("/") + 1)]);
    // (a named file checks every database of the mode: the fleet's, when it exists, with nothing named in it)
    assert.equal(!!pl.dbs.fleet, !!dbIds(config, mode).fleet);
    if (pl.dbs.fleet) assert.deepEqual(pl.dbs.fleet.named, []);
  }
  // (the TESTS review: one base name in both share dirs would overwrite itself in the flat dir: refused)
  const tmp = mkdtempSync(join(tmpdir(), "d1-dup-"));
  try {
    for (const d of ["web/share/migrations", "web/cloud/share/migrations", "web/cloud/site"]) mkdirSync(join(tmp, d), { recursive: true });
    writeFileSync(join(tmp, CONFIG), config);
    writeFileSync(join(tmp, "web/share/migrations/0001_a.sql"), "create table a (x);\n");
    writeFileSync(join(tmp, "web/cloud/share/migrations/0001_a.sql"), "create table b (x);\n");
    const one = JSON.stringify([{ name: "web/share/migrations/0001_a.sql", sha256: sha("create table a (x);\n") }]);
    assert.match(plan(tmp, "prod", one).reason ?? "", /migration 0001_a\.sql is in two of web\/share\/migrations, web\/cloud\/share\/migrations/);
    rmSync(join(tmp, "web/cloud/share/migrations/0001_a.sql"));
    assert.equal(plan(tmp, "prod", one).reason, undefined);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // (a wrong sha256 refuses the whole plan)
  const named = JSON.parse(LAST_NAMED);
  assert.match(plan(ROOT, "prod", JSON.stringify([{ ...named[0], sha256: H }])).reason, /sha256 at the commit deployed/);
  // (PROD has no fleet database while FLEET_DB_ID.prod is empty: a fleet file named is refused)
  if (!dbIds(config, "prod").fleet) {
    const fl = readdirSync(ROOT + "web/cloud/fleet/migrations").filter((x) => x.endsWith(".sql"))[0];
    const name = `web/cloud/fleet/migrations/${fl}`;
    assert.match(plan(ROOT, "prod", JSON.stringify([{ name, sha256: sha(readFileSync(ROOT + name)) }])).reason, /no fleet database yet/);
  }
});

test("the CLI: plan writes the flat dirs, the ids and the named files; check fails closed on cf's output", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-migrate-"));
  const run = (args, env = {}) => spawnSync(process.execPath, [fileURLToPath(new URL("./d1-migrate.mjs", import.meta.url)), ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
  try {
    const D = join(dir, "d1");
    // (nothing named: for DEV the one-line note, plan.json only, no database dir or id for the step's loop to call cf on; for
    // PROD each database's full dir and id, and no apply dir)
    for (const MIGRATIONS of ["", "[]"]) {
      const e = run(["plan", "--mode", "dev", D], { MIGRATIONS });
      assert.equal(e.status, 0, e.stdout + e.stderr);
      assert.match(e.stdout, /^no migrations named: D1 untouched/m);
      assert.deepEqual(readdirSync(D), ["plan.json"]);
      assert.deepEqual(JSON.parse(readFileSync(join(D, "plan.json"), "utf8")), { mode: "dev", named: {} });
      assert.equal(listsRead(D), false, "no database planned: none was read");
      const l = run(["plan", "--mode", "prod", D], { MIGRATIONS });
      assert.equal(l.status, 0, l.stdout + l.stderr);
      assert.match(l.stdout, /^prod share \([0-9a-f-]{36}\): \d+ migration files; named: none$/m);
      assert.equal(readdirSync(join(D, "share")).length, SHARE.length);
      assert.ok(existsSync(join(D, "share.id")) && !readdirSync(D).some((x) => x.endsWith("-apply")));
    }
    const p = run(["plan", "--mode", "prod", D], { MIGRATIONS: LAST_NAMED });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.equal(readFileSync(join(D, "share.id"), "utf8"), dbIds(config, "prod").share);
    assert.ok(readdirSync(join(D, "share")).includes("0001_init.sql"));
    const base = LAST.slice(LAST.lastIndexOf("/") + 1);
    assert.deepEqual(JSON.parse(readFileSync(join(D, "plan.json"), "utf8")), { mode: "prod", named: { share: [base], ...(dbIds(config, "prod").fleet ? { fleet: [] } : {}) } });
    // (apply's dir: only the named file, byte for byte; the full dir beside it has them all; no named fleet file, no fleet-apply)
    assert.deepEqual(readdirSync(join(D, "share-apply")), [base]);
    assert.ok(readFileSync(join(D, "share-apply", base)).equals(readFileSync(ROOT + LAST)));
    assert.equal(readdirSync(join(D, "share")).length, SHARE.length);
    assert.equal(existsSync(join(D, "fleet-apply")), false);
    const log = join(dir, "x.log");
    const check = (text, phase = "before") => { writeFileSync(log, text); return run(["check", D, "share", phase, log]); };
    assert.equal(check(`[{"name": "${base}"}]`).status, 0);
    assert.equal(check("[]").status, 1);
    assert.equal(check('[{"name": "0021_x.sql"}]').status, 1);
    assert.equal(check("garbage").status, 1);
    // (for the deploy's record: read only when before and after both passed, for every database; a check that fails later
    // takes its own mark away, and a new plan takes them all)
    const fleet = () => { if (dbIds(config, "prod").fleet) for (const phase of ["before", "after"]) { writeFileSync(log, "[]"); assert.equal(run(["check", D, "fleet", phase, log]).status, 0); } };
    fleet();
    assert.equal(check("[]", "after").status, 0);
    assert.equal(listsRead(D), false);
    assert.equal(check(`[{"name": "${base}"}]`).status, 0);
    assert.equal(listsRead(D), true);
    assert.equal(check("garbage", "after").status, 1);
    assert.equal(listsRead(D), false);
    assert.equal(check("[]", "after").status, 0);
    assert.equal(listsRead(D), true);
    assert.equal(run(["plan", "--mode", "prod", D], { MIGRATIONS: LAST_NAMED }).status, 0);
    assert.equal(listsRead(D), false);
    assert.equal(listsRead(join(dir, "none")), false);
    assert.equal(check("[]", "after").status, 0);
    assert.equal(run(["check", D, "nope", "before", log]).status, 1);
    // (the TESTS review: a database the plan has no entry for (PROD's fleet, while it has no id) is refused, even on an
    // "after" log of [] that would otherwise pass)
    if (!dbIds(config, "prod").fleet) {
      writeFileSync(log, "[]");
      const f = run(["check", D, "fleet", "after", log]);
      assert.equal(f.status, 1, f.stdout + f.stderr);
      assert.match(f.stderr, /no database fleet in the plan/);
    }
    assert.equal(run(["plan", "--mode", "prod", D], { MIGRATIONS: "{" }).status, 1);
    assert.equal(run(["plan", D]).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the step itself, check-workflow.mjs's reviewed script, run with a fake npx that records any call: nothing named, no
// cf call and no token (none is set, and scan-log.mjs would refuse SCAN_NAMES without it); a file named, cf is called)
import { d1StepLines } from "./check-workflow.mjs";
test("the step's script: nothing named makes no cf call for DEV and needs no token, and PROD's database is asked; a named file calls cf", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-step-"));
  try {
    const bin = join(dir, "bin"), calls = join(dir, "calls");
    mkdirSync(bin);
    writeFileSync(join(bin, "npx"), `#!/bin/bash\necho "$*" >> "${calls}"\necho '[]'\n`, { mode: 0o755 });
    for (const mode of ["dev", "prod"]) {
      const step = (MIGRATIONS) => {
        rmSync(calls, { force: true });
        const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, MIGRATIONS, SCAN_NAMES: "CLOUDFLARE_API_TOKEN" };
        delete env.CLOUDFLARE_API_TOKEN;
        return spawnSync("bash", ["-e", "-c", d1StepLines(mode).map((l) => l.slice(10)).join("\n")], { cwd: ROOT, encoding: "utf8", env });
      };
      for (const raw of ["", "[]"]) {
        const r = step(raw);
        if (mode === "prod") { assert.notEqual(r.status, 0); assert.match(readFileSync(calls, "utf8"), /^cf d1 migrations list /); continue; }
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /no migrations named: D1 untouched/);
        assert.equal(existsSync(calls), false, `${mode} ${JSON.stringify(raw)}: cf was called`);
      }
      // (named: cf's list is called; with no token set, scan-log.mjs then refuses, so the step fails)
      const r = step(LAST_NAMED);
      assert.notEqual(r.status, 0);
      assert.match(readFileSync(calls, "utf8"), /^cf d1 migrations list [0-9a-f-]{36} --dir /);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (a whole run of the step against a fake cf that keeps state, records each call's --dir and that dir's files, and
// writes a stray [] to stderr every time: apply sees only the named files, a database with none named gets no apply,
// and a stray [] on stdout stops the step before any apply)
test("the step's script, run: apply's --dir holds only the named files; no apply where none is named; stderr's [] ignored, stdout's refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-run-"));
  const base = LAST.slice(LAST.lastIndexOf("/") + 1);
  try {
    const bin = join(dir, "bin"), calls = join(dir, "calls"), applied = join(dir, "applied");
    mkdirSync(bin);
    // (args: cf d1 migrations <verb> <id> --dir <dir>; the share database has the named file pending until it's applied)
    writeFileSync(join(bin, "npx"), [
      "#!/bin/bash",
      `echo "$4 $5 $(basename "$7") $(ls "$7" | tr '\\n' ' ')" >> "${calls}"`,
      "echo '[WARNING] compat flags: []' >&2",
      `if [ "$4" = apply ]; then touch "${applied}"; echo "[{\"name\": \"${base}\", \"status\": \"ok\"}]"; exit 0; fi`,
      `if [ "$(basename "$7")" = share ] && [ ! -f "${applied}" ] && [ -z "\${HAS:-}" ]; then echo "\${STRAY:-}"; echo 'Migrations to apply:'; echo '[{"Name": "${base}"}]'; elif [ "$(basename "$7")" = fleet ] && [ -n "\${FLEET_PENDING:-}" ]; then echo '[{"Name": "0099_unnamed.sql"}]'; else echo '[]'; fi`,
      "",
    ].join("\n"), { mode: 0o755 });
    const step = (mode, extra = {}) => {
      rmSync(calls, { force: true });
      rmSync(applied, { force: true });
      const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, MIGRATIONS: LAST_NAMED, SCAN_NAMES: "CLOUDFLARE_API_TOKEN", CLOUDFLARE_API_TOKEN: "a-fake-token-for-the-scan", ...extra };
      const r = spawnSync("bash", ["-e", "-c", d1StepLines(mode).map((l) => l.slice(10)).join("\n")], { cwd: ROOT, encoding: "utf8", env });
      return { ...r, calls: readFileSync(calls, "utf8").trim().split("\n") };
    };
    for (const mode of ["dev", "prod"]) {
      const ids = dbIds(config, mode), r = step(mode);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const want = [`list ${ids.share} share `, `apply ${ids.share} share-apply ${base} `, `list ${ids.share} share `];
      // (the fleet database, when the mode has one: listed before and after, never applied: nothing in it is named)
      // (every before, then the applies, then every after)
      if (ids.fleet) want.splice(1, 0, `list ${ids.fleet} fleet `), want.push(`list ${ids.fleet} fleet `);
      assert.deepEqual(r.calls.map((c) => c.replace(/ (share|fleet) [^ ].*$/, (m, d) => ` ${d} `)), want, r.calls.join("\n"));
      assert.ok(r.calls[0].includes("0001_init.sql") && r.calls[0].includes(base), "the lists see the full dir");
      assert.ok(!r.calls.some((c) => c.startsWith("apply") && c.trim().split(" ").length !== 4), "apply's dir: the named file only");
      // (a stray [] on stdout, beside the real list: refused before any apply)
      // (every database is preflighted before any is changed: DEV's share named, its fleet holding an unnamed pending
      // file, means no apply call at all)
      if (ids.fleet) {
        const f = step(mode, { FLEET_PENDING: "1" });
        assert.notEqual(f.status, 0);
        assert.match(f.stderr, /fleet before: the pending migrations are \["0099_unnamed\.sql"\]/);
        assert.deepEqual(f.calls.map((c) => c.split(" ")[0] + " " + c.split(" ")[2]), ["list share", "list fleet"], f.calls.join("\n"));
      }
      // (nothing named: DEV asks nothing; PROD's share database hasn't got a file of this commit: stopped, nothing applied.
      // With none pending it goes on, by lists alone)
      if (mode === "prod") for (const MIGRATIONS of ["", "[]"]) {
        const m = step(mode, { MIGRATIONS });
        assert.notEqual(m.status, 0);
        assert.match(m.stderr, /share before: the pending migrations are .*this commit has files that the database hasn't got, and none was named/);
        assert.deepEqual(m.calls.map((c) => c.split(" ")[0]), ["list"]);
        const g = step(mode, { MIGRATIONS, HAS: "1" }), n = ids.fleet ? 2 : 1;
        assert.equal(g.status, 0, g.stdout + g.stderr);
        assert.deepEqual(g.calls.map((c) => c.split(" ")[0]), Array(2 * n).fill("list"));
      }
      const s = step(mode, { STRAY: "flags: []" });
      assert.notEqual(s.status, 0);
      assert.match(s.stderr, /isn't a JSON list of \{name\}: refused \(fail closed\)/);
      assert.ok(!s.calls.some((c) => c.startsWith("apply")), s.calls.join("\n"));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the step again, with Cloudflare's own cf, on databases in a temporary folder: --local, no sign-in, no network.  It's
// web/cloud/site's, as in the deploy; without that install the row is left out, and in CI it must be there)
const CF = join(ROOT, "web/cloud/site/node_modules/.bin/cf");
test("the step's script with the real cf on a local database, nothing named: a file the database hasn't got stops PROD; one change more in the database than this commit knows goes on", { skip: !existsSync(CF) && !process.env.CI && "web/cloud/site isn't installed" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-real-"));
  const last = LAST.slice(LAST.lastIndexOf("/") + 1);
  try {
    const bin = join(dir, "bin"), home = join(dir, "home"), ids = dbIds(config, "prod");
    mkdirSync(bin); mkdirSync(home);
    // (npx cf d1 migrations <verb> <id> --dir <dir>: the same call, kept on this computer.  With --local this cf often
    // prints its whole answer and then never ends, a watcher left open: once its list is closed and nothing more came on
    // either stream for 3 s, it's ended here, and the answer counts.  One that ends by itself keeps its own exit code; one
    // with no answer fails)
    writeFileSync(join(bin, "npx"), `#!/bin/bash
[ "$1" = cf ] || exit 9
shift
unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
O="${dir}/cf.out" E="${dir}/cf.err" rc=
"${CF}" "$@" --local --persist-to "${join(dir, "state")}" > "$O" 2> "$E" &
pid=$!
for ((i = 0; i < 300; i++)); do
  if ! kill -0 $pid 2>/dev/null; then rc=0; wait $pid || rc=$?; break; fi
  if [ "$(tr -d '[:space:]' < "$O" | tail -c 1)" = "]" ] && [ $(($(date +%s) - $(stat -c %Y "$O"))) -ge 4 ] && [ $(($(date +%s) - $(stat -c %Y "$E"))) -ge 4 ]; then rc=0; break; fi
  sleep 0.2
done
if [ -z "$rc" ]; then echo "cf gave no answer in a minute" >&2; rc=124; fi
kill -9 $pid 2>/dev/null
cat "$O"; cat "$E" >&2
exit $rc
`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: home, RUNNER_TEMP: dir, MIGRATIONS: "", SCAN_NAMES: "CLOUDFLARE_API_TOKEN", CLOUDFLARE_API_TOKEN: "a-fake-token-for-the-scan", CLOUDFLARE_API_BASE_URL: "http://127.0.0.1:9", NO_COLOR: "1", CF_SEND_TELEMETRY: "false" };
    const apply = (id, files, more = {}) => {
      const d = mkdtempSync(join(dir, "apply-"));
      for (const f of files) cpSync(ROOT + f, join(d, f.slice(f.lastIndexOf("/") + 1)));
      for (const [name, sql] of Object.entries(more)) writeFileSync(join(d, name), sql);
      const r = spawnSync(join(bin, "npx"), ["cf", "d1", "migrations", "apply", id, "--dir", d], { cwd: dir, encoding: "utf8", env });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      // (and the database really has each of them, whatever the apply said)
      const l = spawnSync(join(bin, "npx"), ["cf", "d1", "migrations", "list", id, "--dir", d], { cwd: dir, encoding: "utf8", env });
      assert.deepEqual([l.status, l.stdout.trim()], [0, "[]"], l.stdout + l.stderr);
    };
    const step = () => spawnSync("bash", ["-e", "-c", d1StepLines("prod").map((l) => l.slice(10)).join("\n")], { cwd: ROOT, encoding: "utf8", env });
    if (ids.fleet) apply(ids.fleet, readdirSync(ROOT + "web/cloud/fleet/migrations").filter((f) => f.endsWith(".sql")).map((f) => `web/cloud/fleet/migrations/${f}`));
    apply(ids.share, SHARE.filter((f) => f !== LAST));
    const less = step();
    assert.notEqual(less.status, 0);
    assert.equal(listsRead(join(dir, "d1")), false);
    assert.ok(less.stderr.includes(`share before: the pending migrations are ["${last}"]`), less.stdout + less.stderr);
    apply(ids.share, [LAST], { "9999_later.sql": "CREATE TABLE later_one (a INTEGER);" });
    const more = step();
    assert.equal(more.status, 0, more.stdout + more.stderr);
    assert.equal(listsRead(join(dir, "d1")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the step's script at a commit without d1-migrate.mjs: empty input exits 0 before any node call; files named, a clear refusal", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-old-"));
  try {
    const bin = join(dir, "bin"), calls = join(dir, "calls"), old = join(dir, "checkout");
    mkdirSync(bin);
    mkdirSync(old);
    // (no node and no cf may run: either one records the call)
    for (const b of ["npx", "node"]) writeFileSync(join(bin, b), `#!/bin/bash\necho "${b} $*" >> "${calls}"\nexit 1\n`, { mode: 0o755 });
    for (const mode of ["dev", "prod"]) {
      const step = (MIGRATIONS) => {
        rmSync(calls, { force: true });
        const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, COMMIT: "0123456789abcdef0123456789abcdef01234567", SCAN_NAMES: "CLOUDFLARE_API_TOKEN" };
        if (MIGRATIONS === undefined) delete env.MIGRATIONS; else env.MIGRATIONS = MIGRATIONS;
        return spawnSync("bash", ["-e", "-c", d1StepLines(mode).map((l) => l.slice(10)).join("\n")], { cwd: old, encoding: "utf8", env });
      };
      for (const raw of [undefined, "", "  \n", "[]", " [ ] "]) {
        const r = step(raw);
        assert.equal(r.status, 0, `${mode} ${JSON.stringify(raw)}: ${r.stdout}${r.stderr}`);
        assert.equal(r.stdout.trim(), mode === "prod" ? "no migrations named, and no d1-migrate.mjs at this commit: D1 untouched and unchecked" : "no migrations named: D1 untouched");
        assert.equal(existsSync(calls), false, `${mode} ${JSON.stringify(raw)}: node or cf ran`);
      }
      const r = step(LAST_NAMED);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /::error::d1-migrate\.mjs is not in 0123456789abcdef0123456789abcdef01234567: promote a commit that has it/);
      assert.equal(existsSync(calls), false, "node or cf ran");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- the config read structurally: whitespace and line breaks anywhere, either key order, either quote; an unreadable
// bindings.d1( refuses the whole config; every id of one mode kept from the other's
const DEV_SHARE_LINE = /SHARE_DB: bindings\.d1\(\{ name: "sagebrush-share-dev", id: "([^"]*)" \}\)/;
const devShareId = DEV_SHARE_LINE.exec(config)[1];
const setProdFleet = (c, id) => c.replace(/(FLEET_DB_ID[^=]*= \{ dev: "[^"]*", prod: )"[^"]*"/, `$1"${id}"`);
// (the reproduction: a line break after { in DEV's share binding, and FLEET_DB_ID.prod set to DEV's share id)
const REPRO = setProdFleet(config.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1({\n                name: "sagebrush-share-dev", id: "${devShareId}" })`), devShareId);
test("the config, structurally: line breaks, key order and quotes don't hide a binding; the reproduction is refused", () => {
  assert.notEqual(REPRO, config);
  assert.match(dbIds(REPRO, "prod").reason ?? "", /prod's FLEET_DB_ID\.prod is the other mode's database/);
  const want = { dev: dbIds(config, "dev"), prod: dbIds(config, "prod") };
  // (each variant of DEV's and PROD's share bindings, and of FLEET_DB_ID, reads the same ids)
  const variants = [
    (c) => c.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1({ id: "${devShareId}", name: "sagebrush-share-dev" })`),
    (c) => c.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1({ name: 'sagebrush-share-dev', id: '${devShareId}' })`),
    (c) => c.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1(\n  {\n\tid:'${devShareId}',\n  name:\n "sagebrush-share-dev",\n }\n)`),
    (c) => c.replace(/SHARE_DB: bindings\.d1\(\{ name: "sagebrush-share", id: "([^"]*)" \}\)/, "SHARE_DB: bindings.d1({ id: '$1',\n name: 'sagebrush-share' })"),
    (c) => c.replace(/= \{ dev: "([^"]*)", prod: "([^"]*)" \};/, "= {\n  prod: '$2',\n  dev: '$1',\n};"),
    (c) => c.replace(/const FLEET_DB_ID: \{ dev: string; prod: string \} =/, "const FLEET_DB_ID:\n  { dev: string;\n    prod: string }\n  ="),
  ];
  for (const [i, v] of variants.entries()) {
    const c = v(config);
    assert.notEqual(c, config, `variant ${i} applied`);
    assert.deepEqual({ dev: dbIds(c, "dev"), prod: dbIds(c, "prod") }, want, `variant ${i}`);
  }
  // (and each of them, with FLEET_DB_ID.prod set to DEV's share id: refused)
  for (const [i, v] of variants.slice(0, 4).entries()) assert.match(dbIds(setProdFleet(v(config), devShareId), "prod").reason ?? "", /other mode's database/, `variant ${i}`);
  assert.deepEqual(fleetIds(variants[4](config)), fleetIds(config));
});
test("the config, fail closed: a bindings.d1( the parser can't read, a second FLEET_DB_ID, a fleet binding not taking its id from FLEET_DB_ID", () => {
  const n = d1Bindings(config);
  assert.equal(n.reason, undefined, n.reason);
  assert.equal(n.literal.length + n.fleet, config.split("bindings.d1(").length - 1);
  for (const extra of ['  X_DB: bindings.d1({ name: "sagebrush-x", id: someId }),\n', "  X_DB: bindings.d1(cfg),\n", '  X_DB: bindings.d1({ name: "a", id: "b", extra: "c" }),\n', '  X_DB: bindings.d1({ name: "a", name: "b" }),\n', '  X_DB: bindings.d1({ name: `sagebrush-x`, id: "b" }),\n']) {
    const c = config.replace("export default defineConfig({", `const unused = {\n${extra}};\nexport default defineConfig({`);
    assert.notEqual(c, config);
    assert.match(d1Bindings(c).reason ?? "", /fail closed/, extra);
    for (const mode of ["dev", "prod"]) assert.match(dbIds(c, mode).reason ?? "", /fail closed/, `${mode} ${extra}`);
  }
  assert.match(dbIds(config.replace("const FLEET_DB_ID:", 'const OTHER = 1;\nconst FLEET_DB_ID = { dev: "", prod: "" };\nconst FLEET_DB_ID:'), "prod").reason ?? "", /FLEET_DB_ID once/);
  // (a second FLEET_DB_ID that isn't a literal, shadowing the declared one where the fleet binding reads it: refused)
  assert.match(dbIds(config.replace("const id = dev ? FLEET_DB_ID.dev", "const FLEET_DB_ID = OTHER_IDS;\n  const id = dev ? FLEET_DB_ID.dev"), "prod").reason ?? "", /FLEET_DB_ID once/);
  const U = "0123abcd-0000-4000-8000-000000000000";
  assert.equal(dbIds(setProdFleet(config, U), "prod").fleet, U);
  assert.match(dbIds(setProdFleet(config, U).replace("const id = dev ? FLEET_DB_ID.dev : FLEET_DB_ID.prod;", "const id = dev ? FLEET_DB_ID.prod : FLEET_DB_ID.dev;"), "prod").reason ?? "", /doesn't take FLEET_DB_ID\.prod as its id/);
});
test("the config: no id selected for one mode is bound to the other's name anywhere in the file, nor FLEET_DB_ID's other id", () => {
  const X = "0123abcd-0000-4000-8000-0000000000aa", Y = "0123abcd-0000-4000-8000-0000000000bb";
  const withBinding = (name, id) => config.replace("export default defineConfig({", `const unused = { X_DB: bindings.d1({ name: "${name}", id: "${id}" }) };\nexport default defineConfig({`);
  // (PROD's fleet is the id of a -dev binding that isn't the share: refused; PROD's share likewise)
  assert.match(dbIds(setProdFleet(withBinding("sagebrush-other-dev", X), X), "prod").reason ?? "", /binds [0-9a-f-]+ as a DEV database and as a PROD one/);
  const prodShare = dbIds(config, "prod").share;
  assert.match(dbIds(withBinding("sagebrush-other-dev", prodShare), "prod").reason ?? "", /binds [0-9a-f-]+ as a DEV database and as a PROD one/);
  // (DEV's fleet is the id of a PROD binding: refused)
  const devFleetTo = (c, id) => c.replace(/(FLEET_DB_ID[^=]*= \{ dev: )"[^"]*"/, `$1"${id}"`);
  assert.match(dbIds(devFleetTo(withBinding("sagebrush-other", Y), Y), "dev").reason ?? "", /binds [0-9a-f-]+ as a DEV database and as a PROD one/);
  // (an unrelated binding of each mode, its own id: fine)
  assert.equal(dbIds(withBinding("sagebrush-other-dev", X), "prod").reason, undefined);
});
// ---- the narrow check's three (Codex #5665): whitespace or a comment between d1 and (, a commented-out fleet selector,
// a uuid's letter case
const PROD_SHARE_LINE = /SHARE_DB: bindings\.d1\(\{ name: "sagebrush-share", id: "([^"]*)" \}\)/;
const prodShareId = PROD_SHARE_LINE.exec(config)[1];
const setDevFleet = (c, id) => c.replace(/(FLEET_DB_ID[^=]*= \{ dev: )"[^"]*"/, `$1"${id}"`);
const SELECT = "const id = dev ? FLEET_DB_ID.dev : FLEET_DB_ID.prod;";
const F1 = "0123abcd-0000-4000-8000-0000000000f1", F2 = "0123abcd-0000-4000-8000-0000000000f2";
// (1: DEV's share binding spelled `bindings.d1 (` or `bindings.d1/* x */(`, FLEET_DB_ID.prod set to its id)
const SPACED = setProdFleet(config.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1 ({ name: "sagebrush-share-dev", id: "${devShareId}" })`), devShareId);
// (2: distinct fleet ids, the live selector's branches swapped, the original left in a comment)
const SWAPPED = setDevFleet(setProdFleet(config, F2), F1).replace(SELECT, `// ${SELECT}\n  const id = dev ? FLEET_DB_ID.prod : FLEET_DB_ID.dev;`);
// (3: DEV's share id upper case in its binding, lower case as FLEET_DB_ID.prod)
const UPPER = setProdFleet(config.replace(DEV_SHARE_LINE, `SHARE_DB: bindings.d1({ name: "sagebrush-share-dev", id: "${devShareId.toUpperCase()}" })`), devShareId);
test("the config, the narrow check's 1: whitespace or a comment between d1 and ( hides no binding, in either direction", () => {
  assert.notEqual(SPACED, config);
  assert.match(dbIds(SPACED, "prod").reason ?? "", /other mode's database/);
  for (const gap of [" ", "\n  ", "/* a comment */", " // a comment\n "]) {
    const hide = (c, line, name, id) => c.replace(line, `SHARE_DB: bindings.d1${gap}({ name: "${name}", id: "${id}" })`);
    // (the same ids as without the gap)
    const same = hide(config, DEV_SHARE_LINE, "sagebrush-share-dev", devShareId);
    assert.notEqual(same, config, JSON.stringify(gap));
    assert.deepEqual({ dev: dbIds(same, "dev"), prod: dbIds(same, "prod") }, { dev: dbIds(config, "dev"), prod: dbIds(config, "prod") }, JSON.stringify(gap));
    // (PROD's fleet is DEV's share; DEV's fleet is PROD's share; DEV's share is PROD's share: each refused)
    assert.match(dbIds(setProdFleet(same, devShareId), "prod").reason ?? "", /other mode's database/, JSON.stringify(gap));
    assert.match(dbIds(setDevFleet(hide(config, PROD_SHARE_LINE, "sagebrush-share", prodShareId), prodShareId), "dev").reason ?? "", /other mode's database/, JSON.stringify(gap));
    for (const mode of ["dev", "prod"]) assert.match(dbIds(hide(config, DEV_SHARE_LINE, "sagebrush-share-dev", prodShareId), mode).reason ?? "", /other mode's database|as a DEV database and as a PROD one/, `${mode} ${JSON.stringify(gap)}`);
  }
  // (an unreadable call with a gap: the whole config refused)
  const c = config.replace("export default defineConfig({", "const unused = { X_DB: bindings.d1 (cfg) };\nexport default defineConfig({");
  for (const mode of ["dev", "prod"]) assert.match(dbIds(c, mode).reason ?? "", /fail closed/, mode);
  // (and d1 reached any other way: an alias, a bracket, a property spaced from its object)
  for (const extra of ["const d = bindings.d1;", 'const d = bindings["d1"];', "const { d1 } = bindings;"]) {
    const x = config.replace("export default defineConfig({", `${extra}\nexport default defineConfig({`);
    for (const mode of ["dev", "prod"]) assert.match(dbIds(x, mode).reason ?? "", /fail closed/, `${mode} ${extra}`);
  }
  // (a property spaced from its object is still the call, read as a binding)
  const spaced = config.replace("export default defineConfig({", 'const d = bindings . d1 ({ name: "x", id: "y" });\nexport default defineConfig({');
  assert.equal(d1Bindings(spaced).literal.length, d1Bindings(config).literal.length + 1);
  assert.deepEqual(d1Bindings(spaced).literal.at(0), { name: "x", id: "y" });
  // (a binding inside a comment is no binding: the commented-out line changes nothing)
  const commented = config.replace("export default defineConfig({", `// X_DB: bindings.d1({ name: "sagebrush-share", id: "${devShareId}" }),\n/* bindings.d1(cfg) */\nexport default defineConfig({`);
  assert.deepEqual(dbIds(commented, "prod"), dbIds(config, "prod"));
});
test("the config, the narrow check's 2: a commented-out fleet selector doesn't satisfy the selector check", () => {
  assert.equal(dbIds(setDevFleet(setProdFleet(config, F2), F1), "prod").fleet, F2, "the distinct ids alone are fine");
  for (const mode of ["dev", "prod"]) assert.match(dbIds(SWAPPED, mode).reason ?? "", /doesn't take FLEET_DB_ID\.(dev|prod) as its id/, mode);
  // (the selector inside a block comment or a string: likewise)
  for (const hidden of [`/* ${SELECT} */`, `const s = "${SELECT}";`]) {
    const c = setDevFleet(setProdFleet(config, F2), F1).replace(SELECT, `${hidden}\n  const id = dev ? FLEET_DB_ID.prod : FLEET_DB_ID.dev;`);
    for (const mode of ["dev", "prod"]) assert.match(dbIds(c, mode).reason ?? "", /doesn't take FLEET_DB_ID|fail closed/, `${mode} ${hidden}`);
  }
});
test("the config, the narrow check's 3: a uuid's letter case hides no alias, in either direction", () => {
  assert.match(dbIds(UPPER, "prod").reason ?? "", /other mode's database/);
  const upperProd = setDevFleet(config.replace(PROD_SHARE_LINE, `SHARE_DB: bindings.d1({ name: "sagebrush-share", id: "${prodShareId.toUpperCase()}" })`), prodShareId);
  assert.match(dbIds(upperProd, "dev").reason ?? "", /other mode's database/);
  // (FLEET_DB_ID.prod upper case, DEV's binding lower: refused too; and any id bound in both modes, whichever runs)
  assert.match(dbIds(setProdFleet(config, devShareId.toUpperCase()), "prod").reason ?? "", /isn't empty or a uuid|other mode's database/);
  const X = "0123abcd-0000-4000-8000-0000000000aa";
  const twice = config.replace("export default defineConfig({", `const unused = { A: bindings.d1({ name: "x-dev", id: "${X}" }), B: bindings.d1({ name: "x", id: "${X.toUpperCase()}" }) };\nexport default defineConfig({`);
  for (const mode of ["dev", "prod"]) assert.match(dbIds(twice, mode).reason ?? "", /binds 0123abcd-0000-4000-8000-0000000000aa as a DEV database and as a PROD one/, mode);
});
test("the config, the narrow check's round 2: a line comment ends at CR, CRLF, U+2028 and U+2029 too, hiding no binding", () => {
  for (const end of ["\r", "\r\n", "\u2028", "\u2029", "\n"]) {
    const c = setProdFleet(config.replace(DEV_SHARE_LINE, `// a comment${end}SHARE_DB: bindings.d1({ name: "sagebrush-share-dev", id: "${devShareId}" })`), devShareId);
    assert.match(dbIds(c, "prod").reason ?? "", /other mode's database/, JSON.stringify(end));
    assert.equal(canonical(`a // x${end}b`).text, "a b", JSON.stringify(end));
  }
  assert.match(canonical('a = "x\u2028y";').reason ?? "", /fail closed/);
});
test("the config: a -dev binding to an upper-case copy of a PROD id is refused in both modes", () => {
  const c = config.replace("export default defineConfig({", `const unused = { X_DB: bindings.d1({ name: "sagebrush-other-dev", id: "${prodShareId.toUpperCase()}" }) };\nexport default defineConfig({`);
  for (const mode of ["dev", "prod"]) assert.match(dbIds(c, mode).reason ?? "", /as a DEV database and as a PROD one/, mode);
});
test("canonical: comments and whitespace dropped, strings kept; what a scan can't read refused", () => {
  assert.equal(canonical('const  a = "x // y";  // z\n/* w */ b . c ( \'q\' )').text, 'const a="x // y";b.c("q")');
  for (const bad of ["a = b / c;", "a = /re/;", "a = `t`;", 'a = "x\\"y";', "a = 'it\"s';", "/* open", "a = 'open"]) assert.match(canonical(bad).reason ?? "", /fail closed/, bad);
});

// (the reproductions through the step itself, against a fake cf: refused before any cf call)
for (const [what, text, mode, re] of [
  ["a line-broken binding", REPRO, "prod", /prod's FLEET_DB_ID\.prod is the other mode's database/],
  ["a space before (", SPACED, "prod", /prod's FLEET_DB_ID\.prod is the other mode's database/],
  ["a commented-out selector", SWAPPED, "prod", /doesn't take FLEET_DB_ID\.prod as its id/],
  ["a commented-out selector", SWAPPED, "dev", /doesn't take FLEET_DB_ID\.dev as its id/],
  ["an upper-case uuid", UPPER, "prod", /prod's FLEET_DB_ID\.prod is the other mode's database/],
  ["a line comment ending in a bare CR", setProdFleet(config.replace(DEV_SHARE_LINE, `// a comment\rSHARE_DB: bindings.d1({ name: "sagebrush-share-dev", id: "${devShareId}" })`), devShareId), "prod", /prod's FLEET_DB_ID\.prod is the other mode's database/],
]) test(`the step, ${mode}, the reproduction with ${what}: a fleet file named, refused before any cf call`, () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-repro-"));
  try {
    const repo = join(dir, "repo"), bin = join(dir, "bin"), calls = join(dir, "calls");
    for (const d of ["web/cloud/deploy", "web/cloud/auto-dev", "web/share/migrations", "web/cloud/share/migrations"]) cpSync(ROOT + d, join(repo, d), { recursive: true });
    mkdirSync(join(repo, "web/cloud/site"), { recursive: true });
    mkdirSync(join(repo, "web/cloud/fleet/migrations"), { recursive: true });
    writeFileSync(join(repo, CONFIG), text);
    const sql = "create table review (x);\n";
    writeFileSync(join(repo, "web/cloud/fleet/migrations/0001_review.sql"), sql);
    mkdirSync(bin);
    writeFileSync(join(bin, "npx"), `#!/bin/bash\necho "$*" >> "${calls}"\necho '[]'\n`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, COMMIT: "f".repeat(40), SCAN_NAMES: "CLOUDFLARE_API_TOKEN", CLOUDFLARE_API_TOKEN: "a-fake-token-for-the-scan", MIGRATIONS: JSON.stringify([{ name: "web/cloud/fleet/migrations/0001_review.sql", sha256: sha(sql) }]) };
    const r = spawnSync("bash", ["-e", "-c", d1StepLines(mode).map((l) => l.slice(10)).join("\n")], { cwd: repo, encoding: "utf8", env });
    assert.notEqual(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stderr, re);
    assert.equal(existsSync(calls), false, "cf was called");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
