// The admin command that deletes one account (auth/delete.ts), through the real `init`, `serve` and `admin`.  Two people
// each synced a data file and a notebook on an earlier release (a server set up as its `serve` was), and share one:
//   - without --confirm it says what the account holds and changes nothing; another email in --confirm deletes nothing;
//   - refused with the server stopped, and for the last active admin;
//   - a part that can't be deleted yet is named, the command fails, the account stays disabled and can't be enabled; the
//     server goes on at its next start, after a SIGKILL too, and the same command ends it;
//   - then no row of the site's database names the account, no stored file is left of it, and its links are gone; the
//     other person's rows and files are the same, byte for byte, and their link works;
//   - stored files that a killed server had only taken out of the index are removed too;
//   - once it is over, what the account synced and shared is nowhere on the disk as text: not in the databases' logs
//     either, while the server still runs, and after a SIGKILL.
//
//   bun web/cloud/portable/test/account-delete.ts <run-dir>

import { exitWithParent } from "./watchdog";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { Database } from "bun:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { sweepHeld } from "../store-check.ts";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "cli.ts");
if (process.argv[2] === "--earlier") {
  exitWithParent();
  const dir = process.argv[3], c = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  const [hostname, port] = c.listen.split(":");
  await startSyncServer({
    dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")), hostname, port: Number(port),
    auth: { mode: "builtin", origin: new URL(c.public_url).origin },
    vars: { SESSION_KEY: c.session_key, DEFAULT_LIMITS: JSON.stringify(c.default_limits), SYNC_PLAN: JSON.stringify({ ...c.default_limits, sync: { enabled: true, version_bytes: 10 * 2 ** 20, read_bytes_per_day: 10 * 2 ** 30 } }), SYNC_ADMIT: "all", SYNC_URL_KEY: c.url_key, AUTH_PROVIDER: "local" },
  });
  console.log("Serving");
  await new Promise(() => {});
}
const root = process.argv[2];
if (!root) throw new Error("usage: account-delete.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true, mode: 0o755 });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
type Row = Record<string, any>;
const run = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
const freePort = () => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const n = l.port;
  l.stop(true);
  return n;
};
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const otpOf = (s: string) => s.match(/One-time password[^:]*: ([0-9A-Z-]+)/)?.[1] ?? "";

const port = freePort(), fport = freePort(), site = join(root, "site"), origin = `http://site.localhost:${port}`, share = join(root, "share");
const init = run("init", "--data", site, "--admin-email", "admin@example.org", "--public-url", origin, "--files-url", `http://files.localhost:${fport}`, "--listen", `127.0.0.1:${port}`, "--listen-files", `127.0.0.1:${fport}`);
ok(init.status === 0, `init: ${init.stderr}`);
mkdirSync(join(share, "site"), { recursive: true });
writeFileSync(join(share, "site", "index.html"), "<h1>home</h1>");
writeFileSync(join(share, "site-manifest.json"), JSON.stringify(await (await import("../asset-manifest.ts")).buildAssetManifest(join(share, "site"))));
new PortableDiskBucket(join(share, "engines")).seal();

let said = () => "";
async function start(args: string[]) {
  const p = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  said = () => log;
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 300 && !/Serving/.test(log) && p.exitCode === null; i++) await Bun.sleep(100);
  ok(/Serving/.test(log), `it serves: ${log.slice(-800)}`);
  return async (sig: "SIGTERM" | "SIGKILL" = "SIGTERM") => {
    const gone = new Promise((r) => p.once("exit", r));
    p.kill(sig);
    await gone;
    for (const l of log.split("\n")) if (/failed|usedBytes|didn't go on/.test(l)) console.log("server:", l.slice(0, 300));
  };
}
const serve = () => start([CLI, "serve", "--data", site, "--share", share]);
const base = { host: `site.localhost:${port}`, origin };
const call = (cookie: string, method: string, p: string, body?: string | Uint8Array, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${port}${p}`, { method, redirect: "manual", headers: { ...base, cookie, "content-type": "application/json", ...headers }, body });
const cookieOf = (r: Response, name: string) => r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="))!;
const form = (p: string, f: Record<string, string>, cookie = "") => call(cookie, "POST", p, new URLSearchParams(f).toString(), { "content-type": "application/x-www-form-urlencoded" });
const PW = "a long password for this test";
async function firstSignIn(email: string, otp: string) {
  const pending = cookieOf(await form("/auth/login", { email, password: otp }), "__Host-sb_pending");
  return cookieOf(await form("/auth/change-password", { password: PW, confirm: PW }, pending), "__Host-sb_session");
}
const db = <T>(f: (d: Database) => T, write = false): T => {
  const d = new Database(join(site, "data", "share.sqlite"), write ? { readwrite: true } : { readonly: true });
  try {
    return f(d);
  } finally {
    d.close();
  }
};

// ---- two people, each with a synced file and notebook, and a share
const A = "gone@example.org", B = "stays@example.org", C = "read@example.org";
const otps = new Map([A, B, C].map((e) => [e, otpOf(run("admin", "--data", site, "create", e).stdout)]));
let stop = await start([import.meta.path, "--earlier", site]);
const admin = await firstSignIn("admin@example.org", otpOf(init.stdout));
type Person = { email: string; id: string; cookie: string; file: Uint8Array; words: string; collection: string; shared: Uint8Array;
  /** texts of theirs that lie on the disk: a notebook's words, a synced file's path, a share's title and its file's name */
  texts: string[] };
async function person(email: string): Promise<Person> {
  const cookie = await firstSignIn(email, otps.get(email)!);
  const id = db((d) => (d.query("SELECT account_id FROM selfhost_accounts WHERE email_canon = ?").get(email) as Row).account_id) as string;
  const file = new Uint8Array(randomBytes(70_000)), words = `notebook words of ${email} ${randomBytes(9).toString("hex")}`, shared = new Uint8Array(randomBytes(40_000));
  const [path, title, name] = ["synced", "title", "shared"].map((x) => `${x}-${randomBytes(9).toString("hex")}`);
  ok((await call(cookie, "POST", "/api/sync/v1/enable", "{}")).status === 200, `${email}: sync on`);
  ok((await call(cookie, "PUT", `/api/sync/v1/blob/${sha(file)}`, file, { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(file) })).status === 201, `${email}: a file synced`);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/sync/v1/account`, { headers: { ...base, cookie } } as never), msgs: Row[] = [];
  ws.onmessage = (e) => msgs.push(JSON.parse(String(e.data)));
  await new Promise((r) => (ws.onopen = r));
  const wait = async (m: (x: Row) => boolean) => {
    for (let i = 0; i < 1000; i++) {
      const x = msgs.find(m);
      if (x) return x;
      await Bun.sleep(10);
    }
    throw new Error(`no answer: ${JSON.stringify(msgs.slice(-3))}`);
  };
  let req = 10;
  const ask = (m: Row) => (ws.send(JSON.stringify({ ...m, req: ++req })), ((q) => wait((x) => x.req === q))(req));
  ws.send(JSON.stringify({ t: "hello", v: 3, device: "account-delete-dev", name: "d", index_after: 0 }));
  await wait((m) => m.t === "welcome");
  const doc = randomBytes(6).toString("hex"), body = new TextEncoder().encode(JSON.stringify({ words })), client = "clientTEST1";
  const ops = await ask({ t: "ops", ops: [{ dseq: 1, t: 1, by: "person", op: "create", path: `/${path}.csv`, kind: "file", fid: "0123456789abcdef", sha256: sha(file), size: file.length }] });
  await ask({ t: "doc_claim", doc, epoch: 1, client });
  const b = await ask({ t: "batch", doc, epoch: 1, kind: "board", patches: [{ cseq: 1, id: "1".padStart(11, "0") + "_" + client, parents: [], size: body.length }], body: Buffer.from(body).toString("base64"), fgen: { [client]: 0 } });
  ok(ops.t === "ack" && b.t === "ack", `${email}: the file listed, a notebook synced (${ops.t}, ${JSON.stringify(b).slice(0, 200)})`);
  ws.close();
  await call(cookie, "PUT", `/api/share/blob/${sha(shared)}`, shared, { "content-type": "application/octet-stream" });
  const made = (await (await call(cookie, "POST", "/api/share/first-upload", JSON.stringify({ title, license: "MIT", files: [{ path: `${name}.bin`, sha256: sha(shared), size: shared.length }], attempt: randomBytes(16).toString("hex") }))).json()) as Row;
  ok(made.collection, `${email}: shares one (${JSON.stringify(made).slice(0, 200)})`);
  return { email, id, cookie, file, words, collection: made.collection, shared, texts: [words, path, title, name] };
}
const a = await person(A), b = await person(B), c = await person(C);
await stop();
// (what this site didn't make here: a relay token each, a connected computer, and a WorkOS identity)
db((d) => {
  for (const p of [a, b, c]) {
    d.query("INSERT INTO relay_tokens (id, hash, account_id, label, created) VALUES (?, ?, ?, 'box', 1)").run("rt" + p.id.slice(0, 8), sha(p.id), p.id);
    d.query("INSERT INTO remotes (remote_id, account, kind, jwk, jkt, name, created) VALUES (?, ?, 'runner', '{}', 'x', 'box', 1)").run("r" + p.id.slice(0, 8), p.id);
    d.query("INSERT INTO identities (identity_id, issuer, subject, account_id, created) VALUES (?, 'test', ?, ?, 1)").run("i" + p.id.slice(0, 8), "s" + p.id.slice(0, 8), p.id);
  }
}, true);

// ---- what is stored, read from the disk
const hash = (p: Person) => sha("sagebrush-account\n" + p.id);
const plain = (_k: string, v: unknown) => (v instanceof Uint8Array ? sha(v) : v);
const objectFile = (cls: string, name: string) => join(site, "data", "objects", cls, sha(name) + ".sqlite");
const tablesOf = (d: Database) => (d.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Row[]).map((r) => String(r.name));
/** The tables of the site's database with a row that names the person: by id, email, or hash */
const named = (p: Person, by: string[]) => db((d) => tablesOf(d).filter((t) => (d.query(`SELECT * FROM "${t}"`).all() as Row[]).some((r) => by.some((x) => JSON.stringify(r).includes(x)))));
/**
 * The person's stored files.  The bucket is closed again at once: onDisk and indexLeft read the databases' own files here,
 * which ends this process's locks on them (POSIX), and a connection left open would then keep an index of the log that the
 * server has since replaced: later reads here failed with "disk I/O error".
 */
const bucketOf = async (p: Person) => {
  const k = new PortableDiskBucket(join(site, "bucket"), { readonly: true }), out: string[] = [];
  try {
    for (const pre of ["s", "a"]) for (const o of (await k.list({ prefix: `${pre}/${hash(p).slice(0, 32)}/`, limit: 1000 })).objects) out.push(`${o.key} ${await k.get(o.key).then(async (x) => (x ? sha(new Uint8Array(await x.arrayBuffer())) : "none")).catch((e) => `unreadable: ${e.code}`)}`);
    return out.sort();
  } finally {
    k.close();
  }
};
/** All that is stored of a person: their rows, their sync account's own tables, their files' bytes */
const everything = async (p: Person) => {
  const acct = new Database(objectFile("SyncAccount", "acct:" + hash(p)), { readonly: true });
  // (but its alarm: an old one that was due has run)
  const sync = tablesOf(acct).filter((t) => t !== "_cf_portable_alarm").map((t) => [t, acct.query(`SELECT * FROM "${t}"`).all()]);
  acct.close();
  return JSON.stringify([db((d) => tablesOf(d).map((t) => [t, (d.query(`SELECT * FROM "${t}"`).all() as Row[]).filter((r) => [p.id, p.email, hash(p)].some((x) => JSON.stringify(r).includes(x)))])), sync, await bucketOf(p)], plain);
};
/** The bytes of a text anywhere under the data directory, as they lie on the disk */
const onDisk = (text: string) => {
  const hits: string[] = [], walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const q = join(d, f);
      try {
        const s = statSync(q);
        if (s.isDirectory()) walk(q);
        else if (s.isFile() && readFileSync(q).includes(text)) hits.push(q.slice(site.length + 1));
      } catch (e) {
        // (a file the running server has just removed)
        if ((e as { code?: string }).code !== "ENOENT") throw e;
      }
    }
  };
  walk(site);
  return hits;
};
const textsLeft = (p: Person) => p.texts.flatMap((t) => onDisk(t).map((f) => `${t.split(/[ -]/)[0]} in ${f}`));
ok([a, b].every((p) => p.texts.every((t) => onDisk(t).length > 0)), `before: each text of both is on the disk (${textsLeft(a)}; ${textsLeft(b)})`);
/** What the stored files' index says of each person's files (keys, file names, ETags), and what of it its bytes still hold */
const indexed = (() => {
  const d = new Database(join(site, "bucket", "index.sqlite"), { readonly: true });
  const rows = d.query("SELECT CAST(key AS TEXT) AS key, id, etag FROM objects").all() as Row[];
  d.close();
  return new Map([a, b, c].map((p) => [p, rows.filter((r) => String(r.key).split("/")[1] === hash(p).slice(0, 32)).flatMap((r) => [r.key, r.id, r.etag] as string[])]));
})();
const indexLeft = (p: Person) => {
  const bytes = ["index.sqlite", "index.sqlite-wal"].map((f) => join(site, "bucket", f)).filter((f) => existsSync(f)).map((f) => readFileSync(f));
  return indexed.get(p)!.filter((x) => bytes.some((y) => y.includes(x)));
};
ok([a, b, c].every((p) => indexed.get(p)!.length >= 9 && indexLeft(p).length === indexed.get(p)!.length), `before: the index's bytes hold each person's (${[a, b, c].map((p) => `${indexLeft(p).length} of ${indexed.get(p)!.length}`)})`);
ok(onDisk(a.words).length > 0 && (await bucketOf(a)).length >= 3, `before: the notebook's words and the files are there (${onDisk(a.words)}, ${(await bucketOf(a)).length})`);

// ---- the preview, and the refusals
stop = await serve();
const beforeA = await everything(a);
const del = (...x: string[]) => run("admin", "--data", site, "delete", ...x);
{
  const r = del(A);
  console.log(r.stdout.trim());
  ok(r.status === 0 && /1 data file \(70000 bytes\); with notebooks and boards \d+ bytes in all/.test(r.stdout) && Number(r.stdout.match(/boards (\d+) bytes/)?.[1]) > 70_000 && /1 share, 2 stored files/.test(r.stdout) && /saved by its hosts, encrypted: 0 folders \(0 bytes\)/.test(r.stdout) && /1 connected computer, 1 relay token, 1 session/.test(r.stdout) && /Nothing was deleted/.test(r.stdout), `it says what the account holds: ${r.stdout}${r.stderr}`);
  const w = del(A, "--confirm", B), v = del(A, "--confirm");
  ok(w.status !== 0 && /nothing was deleted/.test(w.stderr), `another email in --confirm: refused (${w.stderr.trim()})`);
  ok(/Nothing was deleted/.test(v.stdout), "--confirm with no email: only the preview");
  const l = del("admin@example.org", "--confirm", "admin@example.org");
  ok(l.status !== 0 && /last active admin/.test(l.stderr), `the last active admin: refused (${l.stderr.trim()})`);
  ok(del("nobody@example.org", "--confirm", "nobody@example.org").status !== 0, "an unknown account: refused");
  ok((await everything(a)) === beforeA && (await call(a.cookie, "GET", "/api/share/me")).status === 200, "after all of these nothing has changed");
}

// ---- a part that can't be deleted yet (an upload still being received): named, and the command can go on later
await stop();
{
  const r = run("admin", "--data", site, "delete", A);
  ok(r.status !== 0 && /isn't running/.test(r.stderr), `refused with the server stopped (${r.stderr.trim()})`);
}
db((d) => d.query("INSERT INTO reservations (id, account_id, key, bytes, expires) VALUES ('r1', ?, ?, 5, 4000000000)").run(a.id, `a/${hash(a).slice(0, 32)}/late`), true);
const beforeB = await everything(b);
stop = await serve();
const secret = JSON.parse(readFileSync(join(site, "config.json"), "utf8")).control_secret;
const control = async (cmd: Row) => (await (await fetch("http://localhost/", { unix: join(site, "control.sock"), method: "POST", headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify(cmd) } as RequestInit)).json()) as Row;
{
  const r = await control({ op: "delete", email: A, confirm: A });
  ok(r.ok && r.deleted?.done === false && r.deleted.left.some((x: string) => /upload that hasn't ended/.test(x)), `a part that is still there is named (${JSON.stringify(r)})`);
  ok((await call(a.cookie, "GET", "/api/share/me")).status === 401 && (await form("/auth/login", { email: A, password: PW })).status !== 303, "meanwhile the person is signed out, and can't sign in");
  const e = run("admin", "--data", site, "enable", A);
  ok(e.status !== 0 && /being deleted/.test(e.stderr), `and can't be enabled again (${e.stderr.trim()})`);
}
await stop("SIGKILL");
ok(textsLeft(a).length > 0, "the killed server left some of it on the disk, for the next one");
db((d) => d.query("UPDATE reservations SET expires = 1 WHERE id = 'r1'").run(), true);
stop = await serve();
const present = () => db((d) => !!d.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ?").get(a.id));
for (let i = 0; i < 1200 && present(); i++) await Bun.sleep(100);
ok(!present(), "after a SIGKILL, the next start goes on with it, and ends it");
ok(!textsLeft(a).length, `and then, with the server running, nothing of it is on the disk (${textsLeft(a)})`);
ok(!indexLeft(a).length, `nor in the bytes of the stored files' index (${indexLeft(a)})`);
ok(del(A).status !== 0, "the command then finds no such account");

// ---- all of it is gone, and nothing of the other person's
ok((await fetch(`http://127.0.0.1:${port}/api/share/c/${a.collection}`, { headers: base })).status === 404, "its link is gone");
const link = await fetch(`http://127.0.0.1:${fport}/c/${b.collection}/${sha(b.shared)}`, { headers: { host: `files.localhost:${fport}` } });
ok(link.status === 200 && sha(new Uint8Array(await link.arrayBuffer())) === sha(b.shared), `the other person's link works, byte for byte (${link.status})`);
ok((await call(b.cookie, "GET", "/api/share/me")).status === 200, "the other person is still signed in");
await stop();
ok((await bucketOf(a)).length === 0, `no stored file is left (${await bucketOf(a)})`);
ok(named(a, [a.id]).join() === "selfhost_audit", `its id is only in the log of admin commands, as who changed its password (${named(a, [a.id])})`);
ok(named(a, [a.email]).join() === "selfhost_audit", `its email is only in the log of admin commands (${named(a, [a.email])})`);
console.log("rows by its hash, in:", named(a, [hash(a)]).join(", "));
ok(onDisk(a.words).length === 0, `its notebook's words are nowhere on the disk, free pages of the databases included (${onDisk(a.words)})`);
ok(onDisk(b.words).length === 1, `the other person's are where they were (${onDisk(b.words)})`);
{
  // (their last_active and such are theirs; nothing here did anything as them but the two reads above)
  const was = JSON.parse(beforeB), is = JSON.parse(await everything(b));
  ok(JSON.stringify(was[2]) === JSON.stringify(is[2]), "the other person's files are the same, byte for byte");
  for (const [i, [t, rows]] of (was[1] as [string, Row[]][]).entries()) ok(JSON.stringify(rows) === JSON.stringify(is[1][i][1]), `their sync account's ${t}: ${JSON.stringify(rows).slice(0, 900)} -> ${JSON.stringify(is[1][i][1]).slice(0, 900)}`);
  for (const [i, [t, rows]] of (was[0] as [string, Row[]][]).entries()) ok(JSON.stringify(rows) === JSON.stringify(is[0][i][1]) || ["accounts", "sessions"].includes(t), `their rows in ${t}: ${JSON.stringify(rows).slice(0, 200)} -> ${JSON.stringify(is[0][i][1]).slice(0, 200)}`);
}

// ---- as a kill between the index's change and the files' removal leaves it: the files there, and nothing naming them; and
// a database's log that can't be emptied, as something else reads it: it isn't done till then, and the next server ends it
const unnamed = () => {
  const d = new Database(join(site, "bucket", "index.sqlite"), { readonly: true });
  try {
    const ids = new Set((d.query("SELECT id FROM objects").all() as Row[]).map((r) => r.id));
    return readdirSync(join(site, "bucket", "data")).filter((f) => !ids.has(f));
  } finally {
    d.close();
  }
};
ok(!unnamed().length, `after the first deletion, every stored file is one the index names (${unnamed()})`);
{
  const d = new Database(join(site, "bucket", "index.sqlite"), { readwrite: true });
  d.run("PRAGMA secure_delete=ON");
  for (const k of ["s", "a"]) d.query("DELETE FROM objects WHERE CAST(key AS TEXT) LIKE ?").run(`${k}/${hash(c).slice(0, 32)}/%`);
  d.close();
  ok(unnamed().length >= 3 && !(await bucketOf(c)).length, `the files of the next are there, and the index names none (${unnamed().length})`);
}
// (and what the server didn't make there: it stays, and stops nothing)
const foreign = ["0123456789abcdef0123456789abcdef", "a copy.tmp", "lost+found"];
for (const f of [foreign[0], foreign[2]]) mkdirSync(join(site, "bucket", "data", f));
writeFileSync(join(site, "bucket", "data", foreign[1]), "x");
stop = await serve();
{
  const [file] = onDisk(c.words).filter((f) => /SyncDoc/.test(f)), reader = new Database(join(site, file.replace(/-wal$/, "")), { readonly: true });
  reader.run("BEGIN");
  reader.query("SELECT COUNT(*) FROM sqlite_master").get();
  let r = await control({ op: "delete", email: C, confirm: C });
  for (let i = 0; i < 20 && r.deleted?.left && !/database's log/.test(r.deleted.left.join()); i++) r = await control({ op: "delete", email: C, confirm: C });
  ok(r.deleted?.done === false && r.deleted.left.length === 1 && /database's log/.test(r.deleted.left[0]), `a log that can't be emptied is named (${JSON.stringify(r)})`);
  await stop("SIGKILL");
  reader.run("COMMIT");
  reader.close();
  ok(textsLeft(c).some((x) => /SyncDoc/.test(x)), `it is still in the log of a database nothing opens again (${textsLeft(c)})`);
  stop = await serve();
  const there = () => db((d) => !!d.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ?").get(c.id));
  for (let i = 0; i < 600 && there(); i++) await Bun.sleep(100);
  ok(!there() && !textsLeft(c).length, `the next server empties it, and ends the deletion (${textsLeft(c)})`);
  ok(unnamed().sort().join() === foreign.join(), `and the files nothing named are gone, but for what the server didn't make (${unnamed()})`);
  ok((await call(b.cookie, "GET", "/api/share/me")).status === 200, "and the site still serves");
}
await stop();

// ---- the command from start to end, in one go; and the same email again, a new account
stop = await serve();
{
  const r = del(B, "--confirm", B);
  ok(r.status === 0 && /^Deleted: stays@example\.org/m.test(r.stdout), `the other account deleted by one command: ${r.stdout}${r.stderr}`);
  ok(!textsLeft(b).length, `nothing of it is on the disk, with the server running (${textsLeft(b)})`);
  await stop("SIGKILL");
  ok(!textsLeft(b).length, `nor after a SIGKILL right then (${textsLeft(b)})`);
  ok([a, b, c].every((p) => !indexLeft(p).length), `nor is anything of the three in the index's bytes (${[a, b, c].map((p) => indexLeft(p))})`);
  stop = await serve();
  const again = await firstSignIn(B, otpOf(run("admin", "--data", site, "create", B).stdout));
  const mine = (await (await call(again, "GET", "/api/share/me")).json()) as Row;
  ok(mine.account_id && mine.account_id !== b.id, "the same email can have a new account, an empty one");
  ok((await call(admin, "GET", "/api/share/me")).status === 200, "the admin is still signed in");
}
await stop();
ok((await bucketOf(b)).length === 0 && named(b, [b.id]).join() === "selfhost_audit", `nothing of it is left (${await bucketOf(b)}; ${named(b, [b.id])})`);

// ---- a file of the site that its index doesn't name (an older index put back): no cleanup may take it.  What waits is
// done by itself once the index is right again
{
  const D = "fourth@example.org", E = "fifth@example.org", data = join(site, "bucket", "data"), left = "ab".repeat(16), key = "a/kept/1";
  const index = <T>(f: (d: Database) => T) => { const d = new Database(join(site, "bucket", "index.sqlite"), { readwrite: true }); try { return f(d); } finally { d.close(); } };
  const bytes = (k: string) => new TextEncoder().encode(k);
  const bucket = new PortableDiskBucket(join(site, "bucket"));
  await bucket.put(key, "a file somebody shared");
  await bucket.put("a/kept/2", "another");
  bucket.close();
  const row = index((d) => d.query("SELECT * FROM objects WHERE key = ?").get(bytes(key)) as Row), columns = Object.keys(row);
  index((d) => d.query("DELETE FROM objects WHERE key = ?").run(bytes(key)));
  db((d) => d.query("INSERT INTO holdings (account_id, sha256, size, key, created) SELECT account_id, ?, 22, ?, ? FROM selfhost_accounts WHERE email_canon = 'admin@example.org'").run(sha("a file somebody shared"), key, Math.floor(Date.now() / 1000)), true);
  db((d) => d.query("INSERT INTO holdings (account_id, sha256, size, key, created) SELECT account_id, ?, 7, 'a/kept/2', ? FROM selfhost_accounts WHERE email_canon = 'admin@example.org'").run(sha("another"), Math.floor(Date.now() / 1000)), true);
  // (and one that a deletion cut short left)
  writeFileSync(join(data, left), "left");
  const has = () => [row.id, left].map((f) => existsSync(join(data, f))).join(), owed = () => db((d) => (d.query("SELECT count(*) AS n FROM selfhost_meta WHERE k = 'sweep_owed'").get() as Row).n);
  const note = () => run("check", "--data", site).stdout.split("\n").filter((l) => /^note .*index doesn't name/.test(l) && !/file\(s\) in/.test(l)).join();
  const before = note();
  stop = await serve();
  const gone = [D, E].map((x) => { run("admin", "--data", site, "create", x); return del(x, "--confirm", x).status; });
  await stop();
  const times = said().split("are kept for now").length - 1;
  ok(gone.join() === "0,0" && has() === "true,true" && owed() === 1 && times === 1, `while a file of the site is missing from the index, a deletion ends and removes no file that the index doesn't name; the log says so once (${gone}; ${has()}; ${owed()}; ${times})`);
  const during = note(), since = () => db((d) => (d.query("SELECT v FROM selfhost_meta WHERE k = 'sweep_owed'").get() as Row).v);
  db((d) => d.query("UPDATE selfhost_meta SET v = '1700000000' WHERE k = 'sweep_owed'").run(), true);
  stop = await serve();
  await Bun.sleep(300);
  await stop();
  ok(since() === "1700000000", `a try that is held back doesn't move since when (${since()})`);
  ok(has() === "true,true" && owed() === 1 && /while 1 of the files/.test(before) && !/has waited/.test(before) && /while 1 of the files.*has waited for this since \d{4}-.*right index is back/.test(during), `check says what holds it back, since when, and what ends it (${has()}; ${before}; ${during})`);
  index((d) => d.query(`INSERT INTO objects (${columns.join()}) VALUES (${columns.map(() => "?").join()})`).run(...columns.map((c) => row[c])));
  // (the index is right, but the file it names is cut short, or a link: the good copy is one that it doesn't name)
  const good = join(data, "ef".repeat(16)), kept: string[] = [];
  renameSync(join(data, row.id), good);
  for (const make of [() => writeFileSync(join(data, row.id), "a"), () => symlinkSync(good, join(data, row.id))]) {
    make();
    const why = note();
    stop = await serve();
    await Bun.sleep(300);
    await stop();
    kept.push(`${existsSync(good)} ${existsSync(join(data, left))} ${owed()} ${/while 1 of the files/.test(why)}`);
    rmSync(join(data, row.id));
  }
  renameSync(good, join(data, row.id));
  ok(kept.every((x) => x === "true true 1 true"), `nor does it remove the good copy of a file that is cut short, or the one that a link leads to (${kept})`);
  const after = note();
  stop = await serve();
  for (let i = 0; i < 100 && owed(); i++) await Bun.sleep(100);
  await stop();
  ok(has() === "true,false" && owed() === 0 && /nothing holds that back/.test(after) && note() === "", `with the index right again the server does it by itself: what was left goes, the site's file stays (${has()}; ${owed()}; ${after})`);
}
// ---- the same for a file that somebody synced on an earlier release: it is listed in the account's own database only
{
  const F = "sixth@example.org", G = "seventh@example.org", H = "eighth@example.org", data = join(site, "bucket", "data"), left = "cd".repeat(16), others = `s/${"0".repeat(32)}/kept`;
  const made = run("admin", "--data", site, "create", F), account = db((d) => (d.query("SELECT account_id FROM selfhost_accounts WHERE email_canon = ?").get(F) as Row).account_id);
  ok(made.status === 0 && account, `${F} is made (${made.stderr})`);
  const key = `s/${sha("sagebrush-account\n" + account).slice(0, 32)}/kept`;
  const bucket = new PortableDiskBucket(join(site, "bucket"));
  await bucket.put(key, "a file somebody synced");
  bucket.close();
  // (its own database, with the one table that is asked for)
  const own = join(site, "data", "objects", "SyncAccount", "e".repeat(64) + ".sqlite"), acct = new Database(own, { create: true });
  acct.run("PRAGMA journal_mode=WAL");
  acct.run("CREATE TABLE holdings (sha256 TEXT PRIMARY KEY, key TEXT NOT NULL, size INTEGER NOT NULL)");
  acct.query("INSERT INTO holdings VALUES (?, ?, 22)").run(sha("a file somebody synced"), key);
  acct.close();
  const list = (k: string) => { const d = new Database(own, { readwrite: true }); try { d.query("INSERT INTO holdings VALUES (?, ?, 7)").run(sha(k), k); } finally { d.close(); } };
  const index = <T>(f: (d: Database) => T) => { const d = new Database(join(site, "bucket", "index.sqlite"), { readwrite: true }); try { return f(d); } finally { d.close(); } };
  // (synced long ago: new, and with no record of their accounts, they would say that the database is older than its files)
  const long = () => index((d) => d.query("UPDATE objects SET uploaded = 1 WHERE CAST(key AS TEXT) LIKE 's/%'").run());
  long();
  const bytes = new TextEncoder().encode(key), row = index((d) => d.query("SELECT * FROM objects WHERE key = ?").get(bytes) as Row), columns = Object.keys(row);
  const has = () => [row.id, left].map((f) => existsSync(join(data, f))).join(), owed = () => db((d) => (d.query("SELECT count(*) AS n FROM selfhost_meta WHERE k = 'sweep_owed'").get() as Row).n);
  const checked = () => { const r = run("check", "--data", site); return { status: r.status, said: (r.stdout + r.stderr).split("\n").filter((l) => /synced on an earlier release/.test(l)).join("\n") }; };
  const whole = checked();
  ok(/^ok .*synced on an earlier release is in its store \(1\)/m.test(whole.said), `check counts what people synced (${whole.said})`);
  index((d) => d.query("DELETE FROM objects WHERE key = ?").run(bytes));
  writeFileSync(join(data, left), "left");
  const remove = async (x: string) => { stop = await serve(); run("admin", "--data", site, "create", x); const r = del(x, "--confirm", x).status; await stop(); return r; };
  // (G has a synced file too that no list names, neither an account's own nor the site's)
  const remains = async (id: string) => { const b = new PortableDiskBucket(join(site, "bucket"), { readonly: true }); try { return (await b.list({ prefix: `s/${sha("sagebrush-account\n" + id).slice(0, 32)}/`, limit: 9 })).objects.length; } finally { b.close(); } };
  run("admin", "--data", site, "create", G);
  const gid = db((d) => (d.query("SELECT account_id FROM selfhost_accounts WHERE email_canon = ?").get(G) as Row).account_id);
  const more = new PortableDiskBucket(join(site, "bucket"));
  await more.put(`s/${sha("sagebrush-account\n" + gid).slice(0, 32)}/unlisted`, "synced, and listed nowhere");
  more.close();
  long();
  const had = await remains(gid);
  const status = await remove(G), bad = checked();
  ok(status === 0 && has() === "true,true" && owed() === 1 && /1 of the files synced on an earlier release aren't where/.test(said()), `while a synced file is missing from the index, a deletion removes no file that the index doesn't name (${status}; ${has()}; ${owed()}; ${said().slice(-400)})`);
  ok(had === 1 && (await remains(gid)) === 0, `a deletion takes what was synced for the account and that nothing lists (${had}; ${await remains(gid)})`);
  ok(bad.status !== 0 && /^FAIL .*1 of the 1 files that people synced.*may be the same ones/m.test(bad.said), `check fails, as the missing one may be there (${bad.status}; ${bad.said})`);
  const none = run("forget-files", "--data", site);
  ok(/^Nothing more can be taken out/.test(none.stdout) && /1 file\(s\) that people synced on an earlier release/.test(none.stdout), `forget-files leaves an account's own list as it is, and says so (${none.status}; ${none.stdout}${none.stderr})`);
  // (an account's database that can't be read: nobody can say what it lists)
  const kept = readFileSync(own);
  writeFileSync(own, "not a database".repeat(100));
  const broken = checked(), index2 = sweepHeld(join(site, "data", "share.sqlite"), join(site, "bucket"));
  // (one that is empty beside its log: opened, it would lose the log, which has all there is of it)
  writeFileSync(own, "");
  writeFileSync(own + "-wal", "a log");
  const emptied = checked(), index3 = sweepHeld(join(site, "data", "share.sqlite"), join(site, "bucket")), to = join(root, "backups");
  mkdirSync(to, { mode: 0o755 });
  run("backup-key", "--data", site, "--out", join(root, "backup-key"));
  const copied = run("backup", "--data", site, "--to", to);
  ok(/^FAIL .*with its log still beside it/m.test(emptied.said) && /with its log still beside it/.test(index3 ?? "") && copied.status !== 0 && /with its log still beside it/.test(copied.stderr) && readFileSync(own + "-wal", "utf8") === "a log", `nor is one opened that is empty beside its log, by check, the cleanup or a backup (${emptied.said}; ${index3}; ${copied.status} ${copied.stderr.slice(-300)})`);
  rmSync(own + "-wal");
  writeFileSync(own, kept);
  ok(/^FAIL .*can't be compared.*SyncAccount/m.test(broken.said) && /can't be compared/.test(index2 ?? ""), `an account's database that can't be read holds the cleanup back too, and check names it (${broken.said}; ${index2})`);
  index((d) => d.query(`INSERT INTO objects (${columns.join()}) VALUES (${columns.map(() => "?").join()})`).run(...columns.map((c) => row[c])));
  // (there, but cut short: the good copy is one that the index doesn't name)
  const good = join(data, "ef".repeat(16));
  renameSync(join(data, row.id), good);
  writeFileSync(join(data, row.id), "a");
  const cut = checked();
  stop = await serve();
  await Bun.sleep(300);
  await stop();
  ok(has() === "true,true" && existsSync(good) && owed() === 1 && /while 1 of the files synced on an earlier release/.test(cut.said), `the good copy of a synced file that is cut short stays (${has()}; ${existsSync(good)}; ${owed()}; ${cut.said})`);
  ok(cut.status !== 0 && !/^ok/m.test(cut.said), `and check doesn't call that file there (${cut.status}; ${cut.said})`);
  rmSync(join(data, row.id));
  renameSync(good, join(data, row.id));
  stop = await serve();
  for (let i = 0; i < 100 && owed(); i++) await Bun.sleep(100);
  await stop();
  ok(has() === "true,false" && owed() === 0, `with the index right again the server does it by itself, and the synced file stays (${has()}; ${owed()})`);
  // (gone for good: said, but no reason to stop an upgrade)
  rmSync(join(data, row.id));
  const held = sweepHeld(join(site, "data", "share.sqlite"), join(site, "bucket"));
  ok(!/^ok/m.test(checked().said) && /^note 1 of the 1 files that people synced.*: 1 of sixth@example\.org \(/m.test(checked().said), `check counts it as gone, and says whose it is (${checked().said})`);
  ok(/^1 of the files synced/.test(held ?? ""), `a file that the index names and that isn't there holds the cleanup back (${held})`);
  index((d) => d.query("DELETE FROM objects WHERE key = ?").run(bytes));
  const lost = checked();
  ok(!/^FAIL/m.test(lost.said) && /^note 1 of the 1 files that people synced.*are gone.*: 1 of sixth@example\.org \(/m.test(lost.said), `a synced file that is gone for good is a note, which says whose it is (${lost.said})`);
  list(others);
  const two = checked();
  // (one of them still in the index, the other not)
  index((d) => d.query(`INSERT INTO objects (${columns.join()}) VALUES (${columns.map(() => "?").join()})`).run(...columns.map((c) => row[c])));
  const mixed = checked();
  index((d) => d.query("DELETE FROM objects WHERE key = ?").run(bytes));
  ok(mixed.said === two.said && mixed.status !== 0, `whether the index still names them or not (${mixed.status}; ${mixed.said})`);
  ok(/^note 2 of the 2 .*: 1 of sixth@example\.org, 1 of an account that isn't here any more \(0{32}\)/m.test(two.said), `and so for each account (${two.said})`);
  const last = await remove(H);
  ok(last === 0 && owed() === 1, `and it holds the cleanup back, as nobody can say more (${last}; ${owed()})`);
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
