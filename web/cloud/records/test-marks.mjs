// ci: web-sync.1 order=16
// Every table of the site's databases and objects has a mark: kept in the nightly records, or left out and why (marks.ts).
//   node --test web/cloud/records/test-marks.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { migrations } from "../share/migrations.mjs";

const cloud = join(dirname(fileURLToPath(import.meta.url)), "..");
const built = execFileSync("bun", ["build", join(cloud, "records/marks.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
const { ACCOUNT, DOCUMENT, FLEET, RESTORE_ENDS, RESTORE_SETS, RESTORE_WRITES, SHARE, STORES, VOLUME, Whole, lines, unmarked } = await import(`data:text/javascript;base64,${Buffer.from(built).toString("base64")}`);
const made = (files) => { const db = new DatabaseSync(":memory:"); for (const f of files) db.exec(readFileSync(f, "utf8")); return db; };
const share = () => made(migrations().map((m) => m.path));
const fleet = () => { const d = join(cloud, "fleet/migrations"); return made(readdirSync(d).sort().map((f) => join(d, f))); };
const asker = (db) => (sql) => db.prepare(sql).all();
const tables = (db) => asker(db)("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name).filter((n) => !n.startsWith("sqlite_"));
const read = (db, marks) => [...lines(asker(db), marks)].map((l) => JSON.parse(l));
const same = (a, b, what) => assert.deepEqual([...a].sort(), [...b].sort(), what);

test("the databases: each table their migrations make has a mark, and each mark a table", () => {
  same(tables(share()), Object.keys(SHARE)); same(tables(fleet()), Object.keys(FLEET));
  for (const [db, marks] of [[share(), SHARE], [fleet(), FLEET]]) read(db, marks);
});

// (an object makes its tables as it goes, so they are read in its source; `${name}` is the two forms of a document's)
const inSource = (...files) => new Set(files.flatMap((f) => [...readFileSync(join(cloud, f), "utf8").matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\$\{name\}|(?!IF\b)\w+)/g)].flatMap((m) => m[1] === "${name}" ? ["clients", "ranges", "clients_v3", "ranges_v3"] : [m[1]])).filter((t) => !t.startsWith("test_")));
test("the objects: the same, as their source has it", () => {
  // (agent_rates: made by an earlier release only)
  same([...inSource("sync/account.ts", "../sync/e2e-chain.ts"), "agent_rates"], Object.keys(ACCOUNT));
  same(inSource("sync/volume.ts", "sync/feed.ts", "sync/cloud-limits.ts"), Object.keys(VOLUME));
  same(inSource("sync/doc.ts"), Object.keys(DOCUMENT));
});

// The Workers' settings, evaluated as cf does for `mode`, with their entries left out: of each Worker its name and stores.
// An object is known by the Worker whose class it is, as two Workers may each have a class of one name
const web = join(cloud, ".."), NO_STORE = new Set(["assets", "text", "secret", "rateLimit", "worker", "versionMetadata"]);
const recorder = new Proxy({}, { get: (_, type) => (o) => ({ ...o, type }) });
globalThis.CF = { bindings: recorder, exports: recorder, triggers: recorder, defineConfig: (c) => c };
const settings = (function walk(d) { return readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (/^(node_modules|dist.*|\..*)$/.test(e.name) ? [] : walk(join(d, e.name))) : /^(cloudflare\.config\.\w+|wrangler\.\w+)$/.test(e.name) ? [join(d, e.name)] : []); })(web);
const object = (worker, cls) => `durableObject ${worker}/${cls}`;
/** wrangler's file: its top level and each of its environments is a Worker, DEV's if its name says so */
function wrangler(text, mode) {
  const top = runInNewContext(`(${text}\n)`), KNOWN = ["name", "main", "compatibility_date", "workers_dev", "preview_urls", "observability", "logpush", "routes", "env", "ratelimits", "vars", "assets", "r2_buckets", "d1_databases", "durable_objects", "migrations"];
  return [top, ...Object.entries(top.env ?? {}).map(([k, c]) => ({ name: `${top.name}-${k}`, migrations: top.migrations, ...c }))].filter((c) => c.name.endsWith("-dev") === (mode === "dev")).map((c) => ({ name: c.name, stores: [
    ...(c.r2_buckets ?? []).map((b) => `r2 ${b.bucket_name}`), ...(c.d1_databases ?? []).map((b) => `d1 ${b.database_name}`),
    ...(c.durable_objects?.bindings ?? []).map((b) => object(b.script_name ?? c.name, b.class_name)),
    ...(c.migrations ?? []).flatMap((m) => [...(m.new_classes ?? []), ...(m.new_sqlite_classes ?? []), ...(m.renamed_classes ?? []).map((r) => r.to), ...(m.transferred_classes ?? []).map((r) => r.to)]).map((cls) => object(c.name, cls)),
    ...Object.keys(c).filter((k) => !KNOWN.includes(k)).map((k) => `setting ${k}`),
  ] }));
}
async function config(file, mode) {
  const js = execFileSync("bun", ["build", file, "--format", "esm", "--target", "browser", "--external", "cf/config", "--external", "./src/*", "--external", "./entry.mjs"], { encoding: "utf8" })
    .replace(/import \* as (\w+) from "[^"]+"[^;\n]*;/g, "const $1 = {};").replace(/import \{([^}]*)\} from "cf\/config";/g, (_, n) => `const {${n.replaceAll(" as ", ": ")}} = globalThis.CF;`);
  const { worker } = (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)).default;
  let w;
  try { w = typeof worker === "function" ? worker({ mode }) : worker; } catch (e) { if (mode === "production" && /builds only with --mode dev/.test(e.message)) return []; throw e; }
  const bound = Object.values(w.env ?? {}).filter((b) => !NO_STORE.has(b.type)).map((b) => (b.type === "durableObject" ? object(b.worker ?? w.name, b.exportName) : `${b.type} ${b.name ?? "?"}`));
  return [{ name: w.name, stores: [...bound, ...Object.entries(w.exports ?? {}).map(([cls, x]) => (x.type === "durableObject" ? object(w.name, cls) : `${x.type} ${cls}`))] }];
}
const of = async (mode) => (await Promise.all(settings.map((f) => (/\.jsonc?$/.test(f) ? wrangler(readFileSync(f, "utf8"), mode) : config(f, mode))))).flat();
const unlisted = (workers) => [...new Set(workers.flatMap((w) => w.stores))].filter((s) => !Object.hasOwn(STORES, s));
test("every database, bucket and object that a production Worker's settings name is in the records, copied, or left out and why", async () => {
  const prod = await of("production"), named = new Set(prod.flatMap((w) => w.stores));
  // (that they were read at all)
  for (const w of ["sagebrush-site", "sagebrush-files", "sagebrush-keys", "sagebrush-linux", "sagebrush-support", "sagebrush-preview", "sagebrush-cocalc-entry"]) assert.ok(prod.some((p) => p.name === w), w);
  for (const s of ["d1 sagebrush-share", "r2 sagebrush-share", "durableObject sagebrush-site/SyncAccount", "durableObject sagebrush-site/SyncDoc"]) assert.ok(named.has(s), s);
  assert.deepEqual(unlisted(prod), [], "without a mark in STORES (web/cloud/records/marks.ts): is it kept, or left out?");
  // (and none is listed that no Worker has, on DEV either)
  const known = new Set([...named, ...(await of("dev")).flatMap((w) => w.stores.map((s) => s.replace(/-dev(?=\/|$)/, "")))]);
  assert.deepEqual(Object.keys(STORES).filter((s) => !known.has(s)), []);
  same(Object.values(STORES).filter((s) => s.rows).map((s) => Object.keys(s.rows).join()), [SHARE, FLEET, ACCOUNT, VOLUME, DOCUMENT].map((m) => Object.keys(m).join()));
});
test("a production environment in a file of DEV's, and a class of the site's name in another Worker, are seen", () => {
  const store = readFileSync(join(cloud, "store/wrangler.jsonc"), "utf8"), preview = readFileSync(join(web, "preview/wrangler.jsonc"), "utf8"), entry = readFileSync(join(web, "cocalc-entry-worker/wrangler.jsonc"), "utf8");
  const put = (text, more) => { const i = text.indexOf("{\n") + 1; assert.ok(i > 0); return text.slice(0, i) + more + "," + text.slice(i); }, seen = (text) => unlisted(wrangler(text, "production")), B = '"r2_buckets": [{ "binding": "BUCKET", "bucket_name": "sagebrush-new" }]';
  for (const t of [store, preview, entry]) assert.deepEqual(seen(t), []);
  assert.deepEqual(seen(put(store, `"env": { "production": { "name": "sagebrush-store", ${B}, "migrations": [] } }`)), ["r2 sagebrush-new"]);
  // (named by its environment, and with the file's own classes)
  assert.deepEqual(seen(put(store, `"env": { "production": { ${B} } }`)), ["r2 sagebrush-new", "durableObject sagebrush-store-dev-production/VolumeLedger"]);
  assert.deepEqual(seen(put(store, `"env": { "dev": { ${B} } }`)), []);
  const LOCAL = '"durable_objects": { "bindings": [{ "name": "A", "class_name": "SyncAccount" }] }', MADE = '"migrations": [{ "tag": "v1", "new_sqlite_classes": ["SyncAccount"] }]', mine = ["durableObject sagebrush-preview/SyncAccount"];
  for (const more of [LOCAL, MADE, `${LOCAL}, ${MADE}`]) assert.deepEqual(seen(put(preview, more)), mine);
  assert.deepEqual(seen(put(preview, LOCAL.replace('"class_name"', '"script_name": "sagebrush-site", "class_name"'))), []);
  assert.deepEqual(seen(put(preview, '"kv_namespaces": []')), ["setting kv_namespaces"]);
});

// The objects' tables, made by the same statements as in their source; of a column added later, its name
const objects = () => {
  const out = {}, added = [], sqls = {};
  for (const [kind, files] of Object.entries({ account: ["sync/account.ts", "../sync/e2e-chain.ts"], volume: ["sync/volume.ts", "sync/feed.ts", "sync/cloud-limits.ts"], document: ["sync/doc.ts"] })) for (const f of files) {
    const source = readFileSync(join(cloud, f), "utf8");
    for (const [, , sql, name] of source.matchAll(/(["`])(CREATE TABLE (?:IF NOT EXISTS )?(\$\{name\}|\w+) \((?:\\.|(?!\1)[^\\])*)\1/g)) {
      const db = new DatabaseSync(":memory:"); db.exec(sql.replaceAll("\\\"", '"').replace("${name}", "x"));
      const [t] = tables(db), names = name === "${name}" ? (/next_cseq/.test(sql) ? ["clients", "clients_v3"] : ["ranges", "ranges_v3"]) : [name];
      for (const n of names) sqls[n] ??= sql, ((out[kind] ??= {})[n] ??= new Set()), asker(db)(`SELECT name FROM pragma_table_xinfo('${t}')`).forEach((c) => out[kind][n].add(c.name));
    }
    for (const [, t, c] of source.matchAll(/ALTER TABLE (\S+) ADD COLUMN (\S+)/g)) if (/^\w+$/.test(t + c)) out[kind][t].add(c); else added.push(`${t} ${c}`);
  }
  return { ...out, added, sqls };
};
test("a kept column that sounds like a key, a code or a sign-in was looked at, in the databases and in the objects", () => {
  // Hashes and public keys, none of which lets anybody in: names of accounts and files, certificates, entries of a chain
  const seen = {
    share: {
      versions: ["hash", "manifest_key"], holdings: ["key"], r2_deletes: ["key"], purges: ["account_hash"], tombstones: ["account_hash"], sync_accounts: ["account_hash"],
      sync_admin_requests: ["account_hash"], upload_receipts: ["attempt_hash"], grants: ["request_hash"], admin_view_targets: ["target_hash"], admin_views: ["target_hash"],
      // (of a grant that was ended: only so that the same request can come again)
      host_drives: ["ended_hash"],
      // (the name of a payment page at Stripe, whose address isn't kept)
      billing_checkouts: ["session_id"],
    },
    fleet: {
      // (a computer's public keys)
      fleet_hosts: ["sign_key"], fleet_host_self_revocations: ["sign_key"], fleet_pairings: ["enc_key", "sign_key"],
      fleet_chain_hashes: ["hash"], fleet_grants: ["hash"], fleet_transfer_results: ["grant_hash", "request_key"],
    },
    account: {
      // (where files are stored; why a change was refused)
      holdings: ["key"], outbox: ["key"], files: ["keys"], refused: ["code"],
      // (the recovery code's public key, by its id; which of a volume's keys)
      e2e_head: ["recovery_key"], e2e_volume_wraps: ["key_gen"], e2e_volume_before: ["key_gen"], e2e_keyrings: ["hash"], e2e_checkpoint: ["hash", "state_hash"], e2e_record: ["hash"],
    },
    volume: {}, document: {},
  };
  const { added, sqls, ...made } = objects(), of = (db) => Object.fromEntries(tables(db).map((t) => [t, asker(db)(`SELECT name FROM pragma_table_xinfo('${t}')`).map((c) => c.name)]));
  // (columns added by a name that isn't in the statement: these are in the tables' own statements, or counts)
  same(added, ["ops ${c}", "${t} ct_sha256", "${t} ${c}"]);
  const all = { share: [of(share()), SHARE], fleet: [of(fleet()), FLEET], account: [made.account, ACCOUNT], volume: [made.volume, VOLUME], document: [made.document, DOCUMENT] };
  for (const [kind, [columns, marks]] of Object.entries(all)) {
    const found = {};
    for (const [t, m] of Object.entries(marks)) if (typeof m !== "string") {
      const cs = [...(columns[t] ?? [])]; assert.ok(cs.length, `${kind}: ${t}`);
      for (const c of Object.keys(m.without ?? {})) assert.ok(cs.includes(c), `${kind}: ${t} has no column ${c}`);
      const names = cs.filter((c) => !(m.without && c in m.without) && /hash|token|secret|key|code|password|_ct$|session|jwk|sid$/.test(c));
      if (names.length) found[t] = names.sort();
    }
    assert.deepEqual(found, Object.fromEntries(Object.entries(seen[kind]).map(([t, c]) => [t, c.sort()])), kind);
  }
});
test("a restore ends the grants it brings back, each of RESTORE_ENDS (its row: test-second-copy.mjs, people's computers); nothing else reads a night to restore it", () => {
  for (const t of Object.keys(RESTORE_ENDS)) assert.ok([SHARE, FLEET, ACCOUNT, VOLUME, DOCUMENT].some((m) => Object.hasOwn(m, t) && typeof m[t] !== "string"), `${t} isn't kept`);
  assert.deepEqual(Object.keys(RESTORE_ENDS), ["fleet_grants"]);
  // (whatever restores reads the night's lines, by nightLines)
  const root = join(cloud, "../.."), readers = execFileSync("git", ["grep", "-l", "--untracked", "-w", "nightLines", "--", "*.ts", "*.mjs", "*.js", "*.tsx"], { cwd: root, encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(readers.filter((f) => !/\/(test-[\w-]+|rig)\.mjs$/.test(f)), ["web/cloud/records/night.ts", "web/cloud/records/putback.ts"], "before the site is opened it must end the rows of RESTORE_ENDS and run RESTORE_SETS (web/cloud/records/marks.ts): put a row for each that is red when it doesn't");
});

test("a column that is left out can be null, or a restore has something to write there: no session's hash, and never the same twice", () => {
  const { sqls } = objects(), needs = {}, of = (db) => (t) => asker(db)(`SELECT name, "notnull" AS n, dflt_value AS d FROM pragma_table_xinfo('${t}')`);
  const object = (t) => { const db = new DatabaseSync(":memory:"); db.exec(sqls[t].replaceAll('\\"', '"').replace("${name}", t)); return of(db)(t); };
  for (const [marks, columns] of [[SHARE, of(share())], [FLEET, of(fleet())], [ACCOUNT, object], [VOLUME, object], [DOCUMENT, object]]) for (const [t, m] of Object.entries(marks)) for (const c of Object.keys(m.without ?? {})) {
    const x = columns(t).find((r) => r.name === c); if (x.n && x.d === null) (needs[t] ??= []).push(c);
  }
  assert.deepEqual(needs, Object.fromEntries(Object.entries(RESTORE_WRITES).map(([t, w]) => [t, Object.keys(w)])));
  // (put back as a restore will: two holds, begun by one session)
  const db = new DatabaseSync(":memory:"); db.exec(sqls.ck_holds); const put = db.prepare("INSERT INTO ck_holds (hold, doc, epoch, at_seq, sha256, bytes, held, state, reserve_deadline, expires, due, session) VALUES (?, ?, 1, 1, 's', 1, 1, 'intent', 1, 1, 1, ?)"), S = "a".repeat(64);
  put.run("h1", "d1", S); put.run("h2", "d2", S);
  const back = new DatabaseSync(":memory:"); let cols, t; back.exec(sqls.ck_holds);
  for (const l of lines(asker(db), ACCOUNT)) { const r = JSON.parse(l); if (r.table) [cols, t] = [r.columns, r.table]; else if (Array.isArray(r)) { const w = RESTORE_WRITES[t]; back.prepare(`WITH r (${cols.join()}) AS (VALUES (${cols.map(() => "?").join()})) INSERT INTO ${t} (${[...cols, ...Object.keys(w)].join()}) SELECT ${[...cols, ...Object.values(w)].join()} FROM r`).run(...r); } }
  assert.deepEqual(asker(back)("SELECT hold, session FROM ck_holds ORDER BY 1").map((r) => [r.hold, r.session]), [["h1", "restored:h1"], ["h2", "restored:h2"]]);
});

test("after a restore new shares wait to be looked at, whatever the night has: approval off, on, or never set; and nothing else is changed", () => {
  for (const had of [null, "off", "on", ""]) {
    const db = share(), meta = () => Object.fromEntries(asker(db)("SELECT k, v FROM meta ORDER BY k").map((r) => [r.k, r.v]));
    db.exec("INSERT INTO meta (k, v) VALUES ('records_night', '7')"); if (had !== null) db.prepare("INSERT INTO meta (k, v) VALUES ('share_approval', ?)").run(had);
    for (const sql of RESTORE_SETS) db.exec(sql);
    assert.deepEqual(meta(), { records_night: "7", share_approval: "on" }, `${had}`);
  }
});

test("a table without a mark: refused, and nothing is read", () => {
  const db = share(); db.exec("CREATE TABLE new_thing (x)");
  assert.deepEqual(unmarked(tables(db), SHARE), ["new_thing"]);
  const it = lines(asker(db), SHARE); assert.throws(() => it.next(), /no mark for new_thing/);
  // (a name that every object has isn't a mark)
  db.exec("DROP TABLE new_thing; CREATE TABLE toString (x)"); assert.throws(() => lines(asker(db), SHARE).next(), /no mark for toString/);
});
test("a mark that leaves out a column which was renamed: refused", () => {
  const db = share(); db.exec("ALTER TABLE host_drives RENAME COLUMN restore_hash TO put_back_hash");
  assert.throws(() => lines(asker(db), SHARE).next(), /host_drives has no column restore_hash/);
});

test("what's left out isn't in the lines: sessions, a computer's grant, a browser's last session, a document's signing key", () => {
  const db = share();
  db.exec("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES ('a1', 'a@example.org', 'A', 1, 1)");
  db.exec("INSERT INTO sessions (token_hash, account_id, created, expires) VALUES ('SECRET-1', 'a1', 1, 2)");
  db.exec("INSERT INTO host_drives (volume, account_id, host, grant_hash, restore_hash, created) VALUES ('v1', 'a1', 'h1', 'SECRET-2', 'SECRET-3', 1)");
  const text = [...lines(asker(db), SHARE)].join("\n");
  assert.ok(text.includes("a@example.org") && text.includes('"v1"')); assert.ok(!text.includes("SECRET"));
  const acct = new DatabaseSync(":memory:"); acct.exec("CREATE TABLE devices (device TEXT PRIMARY KEY, name TEXT, session_hash TEXT); INSERT INTO devices VALUES ('d1', 'Firefox', 'SECRET-5'); CREATE TABLE ck_holds (hold TEXT PRIMARY KEY, session TEXT NOT NULL); INSERT INTO ck_holds VALUES ('h1', 'SECRET-6')");
  const mine = [...lines(asker(acct), ACCOUNT)].join("\n"); assert.ok(mine.includes("Firefox") && mine.includes('"h1"')); assert.ok(!mine.includes("SECRET"));
  const doc = new DatabaseSync(":memory:"); doc.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID; INSERT INTO meta VALUES ('ck_key', 'SECRET-4'), ('epoch', '3')");
  assert.deepEqual(read(doc, DOCUMENT).slice(1), [["epoch", "3"], { end: "meta", rows: 1 }, { whole: ["meta"] }]);
});
test("values come back as they were: bytes, text, nothing, whole numbers and others; one that JSON would change is refused", () => {
  const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE batches (seq INTEGER PRIMARY KEY, body BLOB, n, t TEXT, twice INTEGER GENERATED ALWAYS AS (seq * 2))");
  const body = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256), put = db.prepare("INSERT INTO batches (seq, body, n, t) VALUES (?, ?, ?, ?)");
  put.run(1, body, 1.5, 'a "quoted"\nline\u2028é'); put.run(9007199254740991, new Uint8Array(0), null, "");
  const [head, one, two, end, whole] = read(db, DOCUMENT); assert.deepEqual(whole, { whole: ["batches"] });
  assert.deepEqual(head.columns, ["seq", "body", "n", "t"]); assert.deepEqual(end, { end: "batches", rows: 2 });
  assert.deepEqual(new Uint8Array(Buffer.from(one[1].b64, "base64")), body); assert.deepEqual([one[0], one[2], one[3]], [1, 1.5, 'a "quoted"\nline\u2028é']);
  assert.deepEqual(two, [9007199254740991, { b64: "" }, null, ""]);
  const ask = (sql) => sql.startsWith('SELECT "seq"') ? [{ seq: 2 ** 53, body: null, n: null, t: null }] : asker(db)(sql);
  assert.throws(() => [...lines(ask, DOCUMENT)], /can't be written exactly/);
});
test("lines that aren't whole are refused, whatever is missing or too much", () => {
  const T = '{"table":"t","columns":["a","b"]}', E = '{"end":"t","rows":1}', W = '{"whole":["t"]}', all = (...ls) => { const w = new Whole(); for (const l of ls) w.take(l); return w.end(); };
  assert.deepEqual(all(T, "[1,2]", E, W), { t: 1 }); assert.deepEqual(all('{"whole":[]}'), {});
  for (const ls of [[], [T], [T, "[1,2]"], [T, "[1,2]", E], [T, E, W], [T, "[1]", E, W], [T, "[1,2,3]", E, W], [T, "[1,2]", W], ["[1,2]", W], [T, T, E, W], [T, "[1,2]", E, T, "[1,2]", E, W], [T, "[1,2]", E, '{"whole":[]}'],
    [T, "[1,2]", E, '{"whole":["t","u"]}'], [T, "[1,2]", E, W, W], [T, "[1,2]", E, W, T], [T, "[1,2]\n", E, W], [T, "null", E, W], [T, "secret", E, W], [T, "[1,2]", '{"end":"u","rows":1}', W]])
    assert.throws(() => all(...ls), (e) => /^(not a line of the records|a row of no table, or of another form|a table that isn't whole|the lines end too soon)$/.test(e.message), JSON.stringify(ls));
});
