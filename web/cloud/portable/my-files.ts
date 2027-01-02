// My files and the key chains for a site that has pages and a sign-in of its own: the part that keeps them, as a program beside
// that site, on its accounts' database. The files are encrypted in the browser; what is kept here can't be read here.
//
//   bun web/cloud/portable/my-files.ts <settings.json>          serve (127.0.0.1 only; the site's own server passes the paths on)
//   bun web/cloud/portable/my-files.ts <settings.json> check    look at the settings, the steps to come and the chains; change nothing
//
// The settings are a file that only its owner can read (0600), as it names the site. Nothing here prints that name.
//   site      the site's address as people open it: https://name, nothing after it
//   local     what the site's own server puts into Host and Origin in its place, if it does: http://name:port
//   port      where this listens
//   accounts  the accounts' database (SQLite), which the site's sign-in made (web/cloud/portable/auth/)
//   data      the folder for everything kept here: url.key, data, state, bucket, before-steps
//   key_box   true: browsers that lose one kind of key keep it sealed (SYNC_KEY_BOX "on", where this release knows it)
//   chains    the name that the key chains are signed for, if it isn't the usual one (chain-site.ts)
// Every active account of that database has My files: the list that the routes ask for is read from it each time.
//
// Passed on here: /api/cloud/ and /api/sync/v1/e2e/. Nothing else of the sync service answers, so nothing is kept in the clear.
// One program serves a data folder: it holds the folder's lock (state/server.lock) from before it writes anything till it ends. After
// one that was killed, or a disk error, a start goes as sagebrush-server's does (disk-gate.ts recovery, RUNBOOK.md, "After a disk
// error"): compared with the disk, checked, or refused.
// The database's steps (migrate.ts) run as it starts, each once. Before the first of them the database is copied, log and all,
// into data/before-steps, and the copy is read back and checked. The way back from a step is that copy: no earlier program
// runs on a database that has had it.
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { dirname, isAbsolute, join } from "node:path";
import { e2eAud } from "../../sync/e2e-chain.ts";
import { chainsAre } from "./chain-site.ts";
import { gatedD1, PortableD1 } from "./d1.ts";
import { compareSince, compareWithDisk, filesToCompare, type Armed, type Compared } from "./disk-compare.ts";
import { DiskGate, fsyncPath, integrityCheck, keepStopped, onlyItsLog, openToRead, recovery, setGate } from "./disk-gate.ts";
import { takeLock } from "./lock.ts";
import { migrate, migrationsOf, type Migration } from "./migrate.ts";
import { gatedBucket, type PortableR2Bucket } from "./r2.ts";
import { PortableDiskBucket } from "./r2-disk.ts";
import { PortableRuntime } from "./runtime.ts";
import { connect, socketHandlers } from "./sync-server.ts";
import { PortableRateLimit, registerWorkersShim, upgradeOf } from "./workers-shim.ts";

export interface Settings { site: string; local?: string; port: number; accounts: string; data: string; chains?: string; key_box?: boolean }
const WORDS = ["site", "local", "port", "accounts", "data", "chains", "key_box"];

/** The settings in `file`, each looked at; what it throws doesn't say what the file holds. */
export function settingsOf(file: string): Settings {
  const s = lstatSync(file, { throwIfNoEntry: false });
  if (!s) throw new Error("the settings' file isn't there");
  if (!s.isFile() || s.uid !== process.getuid!() || (s.mode & 0o077) !== 0) throw new Error("the settings have to be a plain file of this user's that nobody else can read (0600)");
  let c: Settings;
  try { c = JSON.parse(readFileSync(file, "utf8")); } catch { throw new Error("the settings aren't JSON"); }
  if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error("the settings aren't an object");
  const odd = Object.keys(c).filter((k) => !WORDS.includes(k));
  if (odd.length) throw new Error(`the settings have a word that isn't one: ${odd.join(", ")}`);
  const alone = (v: unknown, protocol: string) => typeof v === "string" && URL.canParse(v) && new URL(v).origin === v && new URL(v).protocol === protocol;
  if (!alone(c.site, "https:")) throw new Error("site: https:// and the name alone, in small letters, nothing after it");
  if (/^(.+\.)?localhost\.?$|^127\.|^0\.0\.0\.0$|^\[/.test(new URL(c.site).hostname)) throw new Error("site: it names this computer itself");
  if (c.local !== undefined && !alone(c.local, "http:")) throw new Error("local: http://name:port alone");
  if (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535) throw new Error("port: a number");
  if (c.key_box !== undefined && typeof c.key_box !== "boolean") throw new Error("key_box: true or false");
  for (const k of ["accounts", "data"] as const) if (typeof c[k] !== "string" || !isAbsolute(c[k])) throw new Error(`${k}: a whole path`);
  if (!existsSync(c.accounts)) throw new Error("accounts: that database isn't there");
  // (SQLite, asked anything of such a file, deletes the log)
  if (onlyItsLog(c.accounts)) throw new Error("accounts: that database is empty, with its log still beside it: it isn't opened");
  return c;
}

/** The steps of the accounts' database, in their order: the share database's, then built-in sign-in's. */
const lists = async () => [{ prefix: "share", files: await migrationsOf("share") }, { prefix: "selfhost", files: await migrationsOf("selfhost") }];
/** Those that `file` hasn't had. Only read. */
function toCome(file: string, all: { prefix: string; files: Migration[] }[]): string[] {
  const db = openToRead(file);
  try {
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'portable_migrations'").get()) throw new Error("the accounts' database has no record of its steps: it isn't one that this program knows");
    const done = new Set((db.query("SELECT name FROM portable_migrations").all() as { name: string }[]).map((r) => r.name));
    return all.flatMap(({ prefix, files }) => files.map((m) => `${prefix}/${m.name}`)).filter((n) => !done.has(n));
  } finally { db.close(); }
}
/** Every row of every table, as one sum: to hold a copy against what it was made from. */
function sumOf(db: Database): string {
  const h = createHash("sha256");
  for (const t of db.query("SELECT name, sql FROM sqlite_master ORDER BY type, name").all() as { name: string; sql: string | null }[]) {
    h.update(`${t.name}\n${t.sql}\n`);
    if (t.sql?.startsWith("CREATE TABLE")) for (const r of db.query(`SELECT * FROM "${t.name.replaceAll('"', '""')}"`).iterate()) h.update(JSON.stringify(r, (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("base64") : typeof v === "bigint" ? String(v) : v)) + "\n");
  }
  return h.digest("hex");
}
/** A copy of the database as it is now, its log taken in, in a new file of its own; checked, and read back against it. */
export function copyBefore(file: string, dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const to = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-accounts.sqlite`), db = openToRead(file);
  try {
    // (one moment of it: nobody's write comes between the copy and the sum)
    db.run("BEGIN");
    const bytes = db.serialize(), want = sumOf(db);
    db.run("COMMIT");
    // (its header says that a log goes with it, and everything of the log is in it: without that it opens as one file by itself)
    bytes[18] = bytes[19] = 1;
    putNew(to, bytes);
    const back = Database.deserialize(readFileSync(to));
    try {
      const said = (back.query("PRAGMA integrity_check").all() as { integrity_check: string }[]).map((r) => r.integrity_check).join("; ");
      if (said !== "ok") throw new Error(`the copy of the accounts' database isn't sound: ${said}`);
      if (sumOf(back) !== want) throw new Error("the copy of the accounts' database isn't the same as the database");
    } finally { back.close(); }
  } finally { db.close(); }
  return to;
}

/** The key that addresses of what is kept are made with. Where something is kept and the key is gone, or isn't whole, a new one
 *  would lose it. "": none yet, and nothing kept. */
function urlKey(data: string): string {
  const f = join(data, "url.key"), has = (d: string) => existsSync(join(data, d)) && readdirSync(join(data, d)).length > 0;
  if (!existsSync(f)) { if (has("data") || has("bucket")) throw new Error("url.key isn't in the data folder, and there are files"); return ""; }
  const key = readFileSync(f, "utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("url.key isn't a whole key");
  return key;
}
/** A new file for its owner alone, on the disk before this returns */
function putNew(file: string, text: string | Uint8Array): void {
  const fd = openSync(file, "wx", 0o600);
  try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  fsyncPath(dirname(file));
}

/** A look at the whole folder after a start that ended in the midst of writing, in a process of its own: this one opens nothing yet.
 *  `armed`: the comparison with the disk; else every database's check, the accounts' too. That one isn't compared: the site's own
 *  server writes to it meanwhile. */
function lookIn(c: Settings, armed?: Armed) {
  const r = spawnSync(process.execPath, [import.meta.path, "--look", JSON.stringify({ data: c.data, accounts: c.accounts, armed })], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 });
  try { return JSON.parse(r.stdout.trim().split("\n").at(-1) ?? ""); } catch { return { failed: `${r.signal ?? `exit ${r.status}`}` }; }
}
function look(o: { data: string; accounts: string; armed?: Armed }) {
  const dirs = [join(o.data, "data"), join(o.data, "state")], buckets = [join(o.data, "bucket")], say = (l: string) => console.error(l);
  if (o.armed) return compareWithDisk(filesToCompare(dirs, buckets, compareSince(o.armed)), say);
  const problems = integrityCheck(dirs, buckets, say), db = openToRead(o.accounts);
  try { for (const r of db.query("PRAGMA integrity_check").all() as { integrity_check: string }[]) if (r.integrity_check !== "ok") problems.push(`the accounts' database: ${r.integrity_check}`); } catch (e) { problems.push(`the accounts' database: ${(e as Error).message}`); } finally { db.close(); }
  return { problems };
}

/** `program`: this process is nothing else, and work left alone that meets a stopped disk doesn't end it (keepStopped). */
export async function serve(c: Settings, say: (line: string) => void = console.log, program = false) {
  process.umask(0o077);
  const at = (d: string) => join(c.data, d);
  for (const d of [c.data, at("state")]) mkdirSync(d, { recursive: true, mode: 0o700 });
  const lock = takeLock(at("state/server.lock"));
  if (!lock) throw new Error("a program serves this data folder already");
  let gate: DiskGate | undefined;
  try {
    const rec = recovery(at("state"), [at("data"), at("state")], [at("bucket")],
      () => { const r = lookIn(c); return Array.isArray(r.problems) ? r.problems : [`the check itself failed (${r.failed})`]; },
      (armed): Compared => { const r = lookIn(c, armed); return Array.isArray(r.lost) ? r : { lost: [], cannot: `the comparison itself failed (${r.failed})`, files: 0, bytes: 0 }; });
    if (!rec.ok) throw new Error(rec.message);
    if (rec.note) say(`The disk: ${rec.note}`);
    setGate((gate = new DiskGate(at("state"))));
    if (program) keepStopped(gate);
    const s = await served(c, say);
    return { ...s, gate, stop() {
      // (after a disk error nothing is committed or closed: the process ends as it is)
      if (gate!.poisoned) return gate!.kill(`a shutdown after a disk error: ${gate!.reason}`);
      s.server.stop(true); s.runtime.closeAll(); gate!.closeAll(); setGate(null); lock.close();
    } };
  } catch (e) {
    if (gate?.poisoned) gate.kill(`My files couldn't start after a disk error: ${gate.reason}`);
    // (every database closed, and the record "clean": the next start has nothing to look into)
    gate?.closeAll();
    setGate(null);
    lock.close();
    throw e;
  }
}

async function served(c: Settings, say: (line: string) => void) {
  const at = (d: string) => join(c.data, d);
  const vars: Record<string, string> = { AUTH_PROVIDER: "local", CLOUD_VOLUMES: "1", SITE_ORIGIN: c.site, SYNC_SITE_ORIGIN: c.site, AUTH_ORIGIN: c.site, ...(c.chains === undefined ? {} : { SYNC_CHAIN_SITE: c.chains }), ...(c.key_box ? { SYNC_KEY_BOX: "on" } : {}) };
  // ---- what stops the start comes before anything of the site's is written
  const key = urlKey(c.data);
  chainsAre(at("data"), e2eAud(vars));
  const all = await lists(), steps = toCome(c.accounts, all);
  for (const d of [at("data"), at("bucket")]) mkdirSync(d, { recursive: true, mode: 0o700 });
  if (!key) putNew(at("url.key"), randomBytes(32).toString("hex"));
  vars.SYNC_URL_KEY = key || urlKey(c.data);

  registerWorkersShim();
  if (steps.length) say(`The accounts' database as it was: ${copyBefore(c.accounts, at("before-steps"))}`);
  const d1 = new PortableD1(c.accounts), bucket = new PortableDiskBucket(at("bucket"));
  // (the site's own server has the database open too)
  d1.db.run("PRAGMA busy_timeout = 5000");
  const ran = migrate(d1.db, all);
  if (ran.length) say(`Steps of the database: ${ran.join(", ")}`);

  const { SyncVolume } = await import("../sync/volume.ts"), { SyncAccount } = await import("../sync/account.ts"), { SyncDoc } = await import("../sync/doc.ts");
  const { handleCloud } = await import("../sync/cloud-route.ts"), { handleSync } = await import("../sync/server.ts");
  const limits = { SYNC_INGRESS_IP: new PortableRateLimit(1_000_000, 60), SYNC_PREAUTH: new PortableRateLimit(600, 60), SYNC_ACCOUNT_INGRESS: new PortableRateLimit(3000, 60) };
  const active = d1.db.query("SELECT account_id FROM accounts WHERE disabled IS NULL AND deleting IS NULL");
  const envFor = (state?: any): any => Object.defineProperty({
    ...vars, ...limits,
    SHARE_DB: state ? gatedD1(d1, (w) => state.beforeOutbound(w), (w) => state.afterOutbound(w)) : d1,
    CLOUD_BUCKET: state ? gatedBucket(bucket as unknown as PortableR2Bucket, state) : bucket,
    SYNC_VOLUME: runtime.namespace("SyncVolume", state), SYNC_ACCOUNT: runtime.namespace("SyncAccount", state), SYNC_DOC: runtime.namespace("SyncDoc", state),
  }, "CLOUD_ACCOUNTS", { enumerable: true, get: () => (active.all() as { account_id: string }[]).map((r) => r.account_id).join(",") });
  const runtime: PortableRuntime = new PortableRuntime({
    dataDir: at("data"), stateDir: at("state"),
    classes: {
      SyncVolume: { construct: (state) => new SyncVolume(state as never, envFor(state)) },
      SyncAccount: { construct: (state) => new SyncAccount(state as never, envFor(state)) },
      SyncDoc: { construct: (state) => new SyncDoc(state as never, envFor(state)) },
    },
  });
  const env = envFor(), ctx = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error("my files, afterwards:", quiet(e))), passThroughOnException() {} };
  const name = new URL(c.site).host, quiet = (e: unknown) => String((e as Error)?.stack ?? e).replaceAll(name, "<the site>").slice(0, 600);

  const server = Bun.serve({
    hostname: "127.0.0.1", port: c.port, maxRequestBodySize: 65 << 20, idleTimeout: 120,
    async fetch(req, srv) {
      const u = new URL(req.url);
      try {
        // (what the site's own server made local is the site's again; any other Origin or Host stays as it came, and is refused)
        const headers = new Headers(req.headers);
        if (c.local !== undefined) {
          if (headers.get("origin") === c.local) headers.set("origin", c.site);
          if (headers.get("host") === new URL(c.local).host) headers.set("host", name);
        }
        if (headers.get("host") !== name) return new Response("wrong host", { status: 421 });
        const to = new Request(c.site + u.pathname + u.search, { method: req.method, headers, body: req.body, redirect: "manual" });
        const r = u.pathname.startsWith("/api/sync/v1/e2e/") ? await handleSync(to, env, ctx as never) : u.pathname.startsWith("/api/cloud/") ? await handleCloud(to, env) : null;
        const up = r?.status === 101 && upgradeOf(r);
        if (up) return connect(req, srv as never, up.server as never);
        return r ?? new Response("not found", { status: 404 });
      } catch (e) {
        console.error("my files:", quiet(e));
        return Response.json({ error: { code: "internal", message: "My files failed on the site" } }, { status: 500 });
      }
    },
    websocket: socketHandlers as never,
  });
  // (the accounts' own work begins once the port is this program's)
  runtime.start();
  say(`My files: on 127.0.0.1:${server.port}`);
  return { server, runtime, d1, ran };
}

if (import.meta.main) {
  const [file, word, ...more] = process.argv.slice(2);
  if (file === "--look") { console.log(JSON.stringify(look(JSON.parse(word)))); process.exit(0); }
  if (!file || more.length || (word !== undefined && word !== "check")) { console.error("usage: my-files.ts <settings.json> [check]"); process.exit(2); }
  try {
    const c = settingsOf(file);
    if (word === "check") {
      urlKey(c.data);
      chainsAre(join(c.data, "data"), e2eAud({ SYNC_CHAIN_SITE: c.chains }));
      const steps = toCome(c.accounts, await lists());
      console.log(`The settings are right. ${steps.length ? `Steps to come: ${steps.join(", ")}` : "No step is to come."}`);
    } else {
      // (a stop that comes while it starts waits for it)
      let s: Awaited<ReturnType<typeof serve>> | null = null, stop = false;
      const end = () => { stop = true; if (s) { s.stop(); process.exit(0); } };
      process.on("SIGTERM", end);
      process.on("SIGINT", end);
      s = await serve(c, console.log, true);
      if (stop) end();
    }
  } catch (e) { console.error(`My files didn't start: ${(e as Error).message}`); process.exit(3); }
}
