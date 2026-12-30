// sagebrush-server backup and restore (web/cloud/portable/backup/), as processes, on a site with two accounts, a signed-in
// admin, a pending forced change, objects with WAL frames not yet checkpointed and a bucket file:
//   - backup refuses a running server, a refused object, an unexpected entry, a symlink; then makes one archive whose
//     plaintext GNU tar lists exactly as its manifest;
//   - restore brings every file back, ends every session and pending session, advances every generation, rotates the
//     three keys, and the restored site serves: old cookies refused, both accounts sign in again;
//   - restore refuses: a wrong site's key, a key open to others, a non-empty target; takes the key on stdin;
//   - tampering, each refused with the target untouched and nothing left behind: bytes flipped in the header, payload
//     and last chunk, every record field, truncations, a swapped archive, a forged archive without the MAC key, and,
//     with the MAC key, every manifest/entry mismatch and every forbidden entry, to show each layer refuses alone;
//   - a crash after each restore step: serve refuses, check fails, restore again says what to delete, or the target
//     is complete with no old authority; without SAGEBRUSH_TEST=1 the hook does nothing;
//   - S3 (SeaweedFS on loopback, --loopback-drill): a multipart archive, the drill label, http refused without the
//     flag, a failed upload aborted and never restorable, --latest past it.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/backup-e2e.ts <run-dir>
import { Database } from "bun:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decrypt, encrypt, newKey, readKey, sealRecord, type BackupRecord } from "../backup/archive.ts";
import type { BackupManifest } from "../backup/backup.ts";
import { END, header, padding, type TarEntry } from "../backup/tar.ts";
import { restoreLeftovers } from "../backup/markers.ts";
import { DiskBackend } from "../../store/backend-disk.ts";
import { FileLedgers } from "../../store/ledger-disk.ts";
import { freePort } from "./free-port.ts";

const root = process.argv[2];
if (!root) throw new Error("usage: backup-e2e.ts <run-dir>");
// (restore refuses to work in a folder others may write to, whatever the umask of who runs this)
process.umask(0o022);
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true, mode: 0o755 });
chmodSync(root, 0o755);
const CLI = join(import.meta.dir, "..", "cli.ts");
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
// (each command bounded: a serve that should have refused would otherwise run until killed)
const run = (args: string[], env: Record<string, string> = {}, input?: string) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, ...env } as Record<string, string>, input, timeout: 120_000, killSignal: "SIGKILL" });
const otpOf = (s: string) => s.match(/One-time password[^:]*: ([0-9A-Z-]+)/)?.[1] ?? null;
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

// ---- the site
const [port, fport] = [freePort(), freePort()];
const site = join(root, "site");
const init = run(["init", "--data", site, "--admin-email", "admin@example.org", "--public-url", `http://site.localhost:${port}`, "--files-url", `http://files.localhost:${fport}`, "--listen", `127.0.0.1:${port}`, "--listen-files", `127.0.0.1:${fport}`]);
const otp0 = otpOf(init.stdout)!;
const keyFile = `${site}.backup-key`;
ok(init.status === 0 && otp0 && /Backup key: .*site\.backup-key/.test(init.stdout), `init makes the site and names its backup key${init.status ? ": " + init.stderr : ""}`);
ok(existsSync(keyFile) && (lstatSync(keyFile).mode & 0o777) === 0o600, "the key file is beside the data directory, 0600");
const cfg0 = JSON.parse(readFileSync(join(site, "config.json"), "utf8"));
const key = await readKey(keyFile);
ok(/^age1/.test(cfg0.backup_recipient) && cfg0.backup_mac_key && !JSON.stringify(cfg0).includes(key.identity), "the config holds the recipient and the MAC key, never the identity");
ok(!init.stdout.includes(key.identity) && !init.stdout.includes(cfg0.backup_mac_key), "init prints neither half of the key");
ok(run(["init", "--data", join(root, "inside"), "--admin-email", "a@example.org", "--backup-key", join(root, "inside", "k")]).status !== 0, "a backup key inside the data directory is refused");

const share = join(root, "share");
mkdirSync(join(share, "site"), { recursive: true });
writeFileSync(join(share, "site", "index.html"), "<h1>home</h1>");
{
  const { buildAssetManifest } = await import("../asset-manifest.ts");
  writeFileSync(join(share, "site-manifest.json"), JSON.stringify(await buildAssetManifest(join(share, "site"))));
  const { PortableDiskBucket } = await import("../r2-disk.ts");
  new PortableDiskBucket(join(share, "engines")).seal();
}
async function serve(dir: string): Promise<{ stop: () => Promise<void>; log: () => string }> {
  const p = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 600 && !/Serving/.test(log) && p.exitCode === null; i++) await Bun.sleep(100);
  return { log: () => log, stop: async () => { if (p.exitCode === null) { p.kill("SIGTERM"); await new Promise((r) => p.once("exit", r)); } } };
}
const origin = `http://site.localhost:${port}`;
const at = (p: string) => `http://127.0.0.1:${port}${p}`;
const cookieOf = (r: Response, name: string) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="));
const post = (p: string, fields: Record<string, string>, cookie = "") => fetch(at(p), { method: "POST", redirect: "manual", headers: { host: `site.localhost:${port}`, "content-type": "application/x-www-form-urlencoded", origin, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
const me = (cookie: string) => fetch(at("/api/share/me"), { redirect: "manual", headers: { host: `site.localhost:${port}`, origin, cookie } });
const PW = "correct horse battery staple 1";

let s = await serve(site);
ok(/Serving/.test(s.log()), `the site serves${/Serving/.test(s.log()) ? "" : ": " + s.log().slice(-1500)}`);
let r = await post("/auth/login", { email: "admin@example.org", password: otp0 });
const pendA = cookieOf(r, "__Host-sb_pending")!;
r = await post("/auth/change-password", { password: PW, confirm: PW }, pendA);
const adminCookie = cookieOf(r, "__Host-sb_session")!;
ok((await me(adminCookie)).status === 200, "the admin is signed in (a full session)");
const created = run(["admin", "--data", site, "create", "user@example.org"]);
const otpU = otpOf(created.stdout)!;
r = await post("/auth/login", { email: "user@example.org", password: otpU });
const pendU = cookieOf(r, "__Host-sb_pending")!;
ok(r.headers.get("location") === "/auth/change-password" && pendU, "the user has a pending session (a forced change not yet made)");
const bk = join(root, "backups");
{
  const running = run(["backup", "--data", site, "--to", bk]);
  ok(running.status !== 0 && /server is running/.test(running.stderr) && !existsSync(bk), "backup refuses while the server runs, and writes nothing");
}
await s.stop();

// (an object with WAL frames not yet checkpointed, and a bucket file, made offline: the backup must carry both)
const objDir = join(site, "data", "objects", "TestObject");
mkdirSync(objDir, { recursive: true, mode: 0o700 });
const objFile = join(objDir, "a".repeat(64) + ".sqlite");
const writer = new Database(objFile, { create: true });
writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('frame one'), ('frame two');");
const walBefore = lstatSync(objFile + "-wal").size;
writer.close();
// (bun:sqlite checkpoints on its last close; leave frames as a dead writer would: copy the WAL back)
{
  const w2 = new Database(objFile);
  w2.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO t VALUES ('frame three')");
  cpSync(objFile + "-wal", join(root, "wal-copy"));
  w2.close();
}
{
  const { PortableDiskBucket } = await import("../r2-disk.ts");
  const b = new PortableDiskBucket(join(site, "bucket"));
  await b.put("users/x/file.bin", new Uint8Array(randomBytes(300_000)));
  b.close();
}
// (a saved host's folder: an object of the longest name there is, and the store's own database)
const DRIVE_KEY = `vols/v_${"a".repeat(26)}/repo/data/${"ab".repeat(33).replace(/^(..)/, "$1/")}`, DRIVE_BYTES = new Uint8Array(randomBytes(70_000));
const driveBytes = async (dir: string) => { const g = await new DiskBackend(join(dir, "data", "host-drives")).get("sb", DRIVE_KEY); return g?.body ? new Uint8Array(await new Response(g.body as BodyInit).arrayBuffer()) : null; };
{
  const dir = join(site, "data", "host-drives");
  await new DiskBackend(dir).put("sb", DRIVE_KEY, DRIVE_BYTES, { size: DRIVE_BYTES.length });
  new FileLedgers(dir);
}
ok(walBefore > 0, `the object had WAL frames (${walBefore} bytes)`);

// ---- backup: its refusals, then one archive
{
  writeFileSync(join(site, "state", "refused-6869.json"), JSON.stringify({ reason: "test" }));
  const x = run(["backup", "--data", site, "--to", bk]);
  ok(x.status !== 0 && /refused by the server/.test(x.stderr), "backup refuses while an object is refused (state/refused-*.json)");
  unlinkSync(join(site, "state", "refused-6869.json"));
  writeFileSync(join(site, "stray.txt"), "x");
  const y = run(["backup", "--data", site, "--to", bk]);
  ok(y.status !== 0 && /unexpected entry/.test(y.stderr), "backup refuses an unexpected entry at the top of the data directory");
  unlinkSync(join(site, "stray.txt"));
  symlinkSync("/etc/hostname", join(site, "data", "link"));
  const z = run(["backup", "--data", site, "--to", bk]);
  ok(z.status !== 0 && /symlink/.test(z.stderr), "backup refuses a symlink");
  unlinkSync(join(site, "data", "link"));
  ok(run(["backup", "--data", site, "--to", join(site, "data", "bk")]).status !== 0, "backup refuses a destination inside the data directory");
  ok(run(["backup", "--data", site, "--to", bk, "--loopback-drill"]).status !== 0, "--loopback-drill is refused for a directory");
}
const b1 = run(["backup", "--data", site, "--to", bk]);
const id1 = b1.stdout.match(/ as ([0-9TZ-]+[0-9a-f]{8})\./)?.[1] ?? "";
ok(b1.status === 0 && id1, `backup to a directory${b1.status ? ": " + b1.stderr : ""}`);
ok(!readdirSync(objDir).some((n) => n.endsWith("-wal") && lstatSync(join(objDir, n)).size > 0), "the backup checkpointed the object's WAL");
const rec1 = JSON.parse(readFileSync(join(bk, id1, "COMPLETE.json"), "utf8")) as BackupRecord;
const arch1 = readFileSync(join(bk, id1, "backup.tar.age"));
ok(rec1.bytes === arch1.length && rec1.sha256 === sha(arch1) && !rec1.drill && rec1.source.migrations.length > 10, "COMPLETE.json records the archive's length and sha256, and the schema");
ok(!/session_key|AGE-SECRET|user@example/.test(readFileSync(join(bk, id1, "COMPLETE.json"), "utf8")) && !arch1.includes(Buffer.from("user@example.org")), "neither the record nor the archive holds a secret or an address in the clear");
// (interop: the plaintext, decrypted here into a private directory, is a tar GNU tar lists exactly as the manifest)
let manifest1: BackupManifest;
{
  const priv = join(root, "priv");
  mkdirSync(priv, { mode: 0o700 });
  const plain = new Uint8Array(await new Response(await decrypt(key.identity, new Response(arch1).body!)).arrayBuffer());
  writeFileSync(join(priv, "p.tar"), plain, { mode: 0o600 });
  const tv = spawnSync("tar", ["-tvf", join(priv, "p.tar")], { encoding: "utf8" });
  const listed = tv.stdout.trim().split("\n").map((l) => { const f = l.trim().split(/\s+/); return `${f[f.length - 1].replace(/\/$/, "")} ${f[2]}`; });
  const x = spawnSync("tar", ["-xOf", join(priv, "p.tar"), "MANIFEST.json"]);
  manifest1 = JSON.parse(String(x.stdout));
  ok(tv.status === 0 && JSON.stringify(listed.slice(1)) === JSON.stringify(manifest1.files.map((f) => `${f.path} ${f.size}`)) && listed[0].startsWith("MANIFEST.json "), "GNU tar lists the decrypted plaintext exactly as its manifest (MANIFEST.json first)");
  ok(manifest1.files.some((f) => f.path === "data/objects/TestObject/" + "a".repeat(64) + ".sqlite") && manifest1.files.some((f) => f.path.startsWith("bucket/")) && !manifest1.files.some((f) => /lock|control\.sock|-shm$/.test(f.path)), "it has the object and the bucket, and no lock, socket or -shm");
  ok(manifest1.files.some((f) => f.path === "data/host-drives/ledger.sqlite") && manifest1.files.filter((f) => f.path.startsWith("data/host-drives/buckets/")).length >= 1, "and the saved hosts' folders, with their store's database");
  rmSync(priv, { recursive: true });
}
{
  // (RUNBOOK's raw-data recovery, without this program: its exact key-filtering command makes a plain age identity
  // file; age itself is played here by the same library, and GNU tar extracts what it decrypts)
  const raw = join(root, "raw");
  mkdirSync(raw, { mode: 0o700 });
  const f = spawnSync("sh", ["-c", `umask 077; grep -v '^sagebrush-backup-mac:' ${JSON.stringify(keyFile)} > identity.txt`], { cwd: raw, encoding: "utf8" });
  const idText = readFileSync(join(raw, "identity.txt"), "utf8");
  ok(f.status === 0 && !/sagebrush-backup-mac/.test(idText) && /^AGE-SECRET-KEY-1/m.test(idText) && (lstatSync(join(raw, "identity.txt")).mode & 0o777) === 0o600, "RUNBOOK's grep makes a plain age identity file (0600), without the MAC key line");
  const identity = idText.split("\n").find((l) => l.startsWith("AGE-SECRET-KEY-1"))!;
  const plain = new Uint8Array(await new Response(await decrypt(identity, new Response(arch1).body!)).arrayBuffer());
  mkdirSync(join(raw, "site"), { mode: 0o700 });
  const x = spawnSync("tar", ["-x", "-C", join(raw, "site")], { input: plain });
  ok(x.status === 0 && manifest1.files.filter((r) => r.type === "file").every((r) => sha(readFileSync(join(raw, "site", r.path))) === r.sha256), "…which decrypts the archive, and tar extracts every file as its manifest lists");
  rmSync(raw, { recursive: true });
}

{
  // (a file that changes between the two passes: the backup fails, and the store gets no record)
  const { runBackup } = await import("../backup/backup.ts");
  const { openStore } = await import("../backup/store.ts");
  const inner = openStore(join(root, "changed-bk"), {});
  const store = { ...inner, where: inner.where, drill: false, putArchive: async (id: string, stream: ReadableStream<Uint8Array>, size: number) => {
    const f = join(site, "bucket", "index.sqlite");
    const b = readFileSync(f);
    b[b.length - 1] ^= 1;
    writeFileSync(f, b);
    try { return await inner.putArchive(id, stream, size); } finally { b[b.length - 1] ^= 1; writeFileSync(f, b); }
  }, putRecord: inner.putRecord.bind(inner) };
  let msg = "";
  try { await runBackup(site, { recipient: cfg0.backup_recipient, macKey: key.mac, store, source: { assets_n: null, cloud: null, core: null } }); } catch (e) { msg = (e as Error).message; }
  ok(/changed during the backup/.test(msg) && !readdirSync(join(root, "changed-bk")).some((d) => existsSync(join(root, "changed-bk", d, "COMPLETE.json"))), `a file changed between the passes fails the backup, and no record is written (${msg.slice(0, 80)})`);
}

// ---- restore
const into = join(root, "restored");
{
  const wrong = await newKey();
  const wf = join(root, "wrong.key");
  const { keyFileText } = await import("../backup/archive.ts");
  writeFileSync(wf, keyFileText(wrong), { mode: 0o600 });
  const x = run(["restore", "--from", bk, "--latest", "--into", into, "--key", wf]);
  ok(x.status !== 0 && /isn't authenticated by this key/.test(x.stderr) && !existsSync(into), "another site's key is refused (the record's MAC), nothing written");
  chmodSync(keyFile, 0o644);
  ok(run(["restore", "--from", bk, "--latest", "--into", into, "--key", keyFile]).status !== 0, "a key file open to others is refused");
  chmodSync(keyFile, 0o600);
  mkdirSync(join(root, "full"), { mode: 0o700 });
  writeFileSync(join(root, "full", "x"), "x");
  // (as in another person's home folder: a message, not a stack trace; root may read it anyway)
  if (process.getuid!() !== 0) {
    const shut = join(root, "shut");
    mkdirSync(shut);
    writeFileSync(join(shut, "k"), readFileSync(keyFile), { mode: 0o600 });
    // (and a newer backup only another user can read, copied here as root say: never passed over for the older one)
    const mixed = join(root, "mixed"), newer = join(mixed, "20991231T000000Z-00000000");
    cpSync(bk, mixed, { recursive: true });
    mkdirSync(newer);
    chmodSync(newer, 0);
    chmodSync(shut, 0);
    const restore = (from: string, k: string) => run(["restore", "--from", from, "--latest", "--into", into, "--key", k]);
    const k = restore(bk, join(shut, "k")), f = restore(join(shut, "b"), keyFile), n = restore(mixed, keyFile);
    chmodSync(newer, 0o700);
    // (that one unfinished now, a plain file with a backup's name, and an older backup that can't be read: none is in
    // the way of the newest finished one)
    const older = join(mixed, "20200101T000000Z-00000000");
    writeFileSync(join(mixed, "20991231T000001Z-00000000"), "");
    mkdirSync(older);
    chmodSync(older, 0);
    const past = restore(mixed, keyFile), pastDone = existsSync(into);
    rmSync(into, { recursive: true, force: true });
    chmodSync(older, 0o700);
    chmodSync(shut, 0o700);
    ok(k.status !== 0 && /^sagebrush-server: the key at .* can't be read by this user \(EACCES\): .*--key -$/.test(k.stderr.trim()) && !existsSync(into), `a key this user can't read: said in one line, with the way round it (${k.stderr.slice(0, 200)})`);
    ok(f.status !== 0 && /^sagebrush-server: [^\n]*EACCES[^\n]*$/.test(f.stderr.trim()) && !existsSync(into), `backups this user can't read: said in one line (${f.stderr.slice(0, 200)})`);
    ok(n.status !== 0 && /^sagebrush-server: [^\n]*EACCES[^\n]*20991231T000000Z/.test(n.stderr.trim()) && !existsSync(into), `--latest with a newer backup this user can't read: refused, not an older one restored (${n.status} ${n.stderr.slice(0, 200)})`);
    ok(past.status === 0 && pastDone, `…but an older one it can't read, an unfinished one and a plain file with a backup's name aren't in the way of the newest finished one (${past.status} ${past.stderr.slice(0, 200)})`);
  }
  ok(/isn't empty/.test(run(["restore", "--from", bk, "--latest", "--into", join(root, "full"), "--key", keyFile]).stderr), "a non-empty target is refused");
  ok(run(["restore", "--from", bk, "--into", into, "--key", keyFile]).status !== 0, "restore needs --id or --latest");
  // (the key is read to its 4 KiB limit and no further: a huge stdin or key file is refused, nothing written)
  const t0 = performance.now();
  const huge = run(["restore", "--from", bk, "--latest", "--into", into, "--key", "-"], {}, "x".repeat(10 * 2 ** 20));
  ok(huge.status !== 0 && /the key on stdin is larger than 4096 bytes/.test(huge.stderr) && !existsSync(into), `a 10 MiB key on stdin is refused at 4 KiB, nothing written (${Math.round(performance.now() - t0)} ms)`);
  const bigKey = join(root, "big.key");
  writeFileSync(bigKey, readFileSync(keyFile, "utf8") + "#".repeat(4096), { mode: 0o600 });
  ok(/larger than 4096 bytes/.test(run(["restore", "--from", bk, "--latest", "--into", into, "--key", bigKey]).stderr) && !existsSync(into), "a key file over 4 KiB is refused");
}
mkdirSync(into, { mode: 0o700 });
const rs = run(["restore", "--from", bk, "--id", id1, "--into", into, "--key", "-"], {}, readFileSync(keyFile, "utf8"));
ok(rs.status === 0 && /Every session and pending sign-in was ended \(2\)/.test(rs.stdout) && /everyone, 2 account\(s\), signs in again/.test(rs.stdout), `restore from the key on stdin, into an empty directory: ends the two sessions, says everyone signs in again${rs.status ? ": " + rs.stderr : ""}`);
ok(!readdirSync(root).some((n) => n.includes("RESTORE-INCOMPLETE") || n.startsWith(".restored.restore-")) && !existsSync(join(into, "RESTORE-INCOMPLETE")), "no marker or staging is left");
{
  let same = 0, diff: string[] = [];
  for (const f of manifest1.files) {
    if (f.type !== "file") continue;
    const got = sha(readFileSync(join(into, f.path)));
    if (got === f.sha256) same++;
    else diff.push(f.path);
  }
  ok(JSON.stringify(diff) === JSON.stringify(["config.json", "data/share.sqlite"]), `every file comes back byte for byte but the two restore changes (${same} the same; differ: ${diff.join(", ")})`);
  const c = JSON.parse(readFileSync(join(into, "config.json"), "utf8"));
  ok(["session_key", "control_secret", "url_key"].every((k) => c[k] !== cfg0[k] && c[k].length >= 40) && c.public_url === cfg0.public_url && c.backup_recipient === cfg0.backup_recipient, "the three keys are new; everything else in the config is the same");
  const o = new Database(join(into, "data", "objects", "TestObject", "a".repeat(64) + ".sqlite"), { readonly: true });
  ok((o.query("SELECT COUNT(*) AS n FROM t").get() as { n: number }).n === 3, "the object's rows, WAL frames included, are all there");
  ok(Buffer.compare((await driveBytes(into)) ?? new Uint8Array(), DRIVE_BYTES) === 0, "and what a host saved is read there");
  o.close();
  const db = new Database(join(into, "data", "share.sqlite"), { readonly: true });
  const old = new Database(join(site, "data", "share.sqlite"), { readonly: true });
  ok((db.query("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n === 0 && (db.query("SELECT COUNT(*) AS n FROM selfhost_pending").get() as { n: number }).n === 0, "no session and no pending session is restored");
  const gen = (d: Database) => d.query("SELECT a.account_id, a.generation, x.credential_generation FROM accounts a JOIN selfhost_accounts x USING (account_id) ORDER BY a.account_id").all() as { generation: number; credential_generation: number }[];
  ok(gen(db).length === 2 && gen(db).every((g, i) => g.generation === gen(old)[i].generation + 1 && g.credential_generation === gen(old)[i].credential_generation + 1), "every account's generation and credential generation are one ahead");
  db.close();
  old.close();
}
const ck = run(["check", "--data", into, "--share", share]);
ok(ck.status === 0 && new RegExp(`restored from backup ${id1}`).test(ck.stdout), "check passes on the restored site and says what it was restored from");
s = await serve(into);
ok(/Serving/.test(s.log()), "the restored site serves");
ok((await me(adminCookie)).status === 401, "the admin's old session cookie is refused");
ok((await post("/auth/change-password", { password: PW + "x", confirm: PW + "x" }, pendU)).headers.get("location") === "/auth/login", "the user's old pending session is refused");
r = await post("/auth/login", { email: "admin@example.org", password: PW });
const newAdmin = cookieOf(r, "__Host-sb_session");
ok(newAdmin && (await me(newAdmin)).status === 200, "the admin signs in again with their password");
r = await post("/auth/login", { email: "user@example.org", password: otpU });
ok(r.headers.get("location") === "/auth/change-password" && cookieOf(r, "__Host-sb_pending"), "the user signs in again with their one-time password, to the forced change");
await s.stop();

// ---- tampering: each refused, the target never made, nothing left behind
const tamperRoot = join(root, "tamper");
let tn = 0;
async function refusedRestore(what: string, mutate: (store: string) => void | Promise<void>, want: RegExp) {
  const store = join(tamperRoot, `s${++tn}`);
  mkdirSync(store, { recursive: true });
  cpSync(join(bk, id1), join(store, id1), { recursive: true });
  await mutate(store);
  const t = join(tamperRoot, `into${tn}`);
  const x = run(["restore", "--from", store, "--id", id1, "--into", t, "--key", keyFile]);
  const left = readdirSync(tamperRoot).filter((n) => n.startsWith(`into${tn}.`) || n.startsWith(`.into${tn}.`));
  ok(x.status !== 0 && want.test(x.stderr) && !existsSync(t) && left.length === 0, `refused: ${what}${x.status === 0 ? " (restored!)" : want.test(x.stderr) ? "" : ` (for another reason: ${x.stderr.trim().slice(0, 160)})`}${existsSync(t) ? " (target made)" : ""}${left.length ? ` (left: ${left.join(", ")})` : ""}`);
}
const A = (store: string) => join(store, id1, "backup.tar.age");
const R = (store: string) => join(store, id1, "COMPLETE.json");
const flip = (f: string, at: number) => { const b = readFileSync(f); b[at < 0 ? b.length + at : at] ^= 1; writeFileSync(f, b); };
const editRec = (f: (r: BackupRecord) => void) => (store: string) => { const x = JSON.parse(readFileSync(R(store), "utf8")); f(x); writeFileSync(R(store), JSON.stringify(x)); };
await refusedRestore("a byte flipped in the age header", (st) => flip(A(st), 40), /isn't the one its record authenticates/);
await refusedRestore("a byte flipped in the payload", (st) => flip(A(st), Math.floor(arch1.length / 2)), /isn't the one its record authenticates/);
await refusedRestore("a byte flipped in the last chunk", (st) => flip(A(st), -5), /isn't the one its record authenticates/);
for (const at of [0, 100, Math.floor(arch1.length / 2), arch1.length - 1]) await refusedRestore(`the archive truncated at ${at}`, (st) => truncateSync(A(st), at), /isn't the one its record authenticates/);
await refusedRestore("no archive", (st) => unlinkSync(A(st)), /archive is missing/);
await refusedRestore("no record", (st) => unlinkSync(R(st)), /no COMPLETE\.json/);
await refusedRestore("the record's created time changed (relabelled)", editRec((x) => (x.created = new Date().toISOString())), /isn't authenticated/);
await refusedRestore("the record's bytes changed", editRec((x) => x.bytes++), /isn't authenticated/);
await refusedRestore("the record's sha256 changed", editRec((x) => (x.sha256 = "0".repeat(64))), /isn't authenticated/);
await refusedRestore("the record's source changed", editRec((x) => (x.source.assets_n = 99)), /isn't authenticated/);
await refusedRestore("the record's drill flag changed", editRec((x) => (x.drill = true)), /isn't authenticated/);
await refusedRestore("the record's MAC changed", editRec((x) => (x.mac = x.mac.slice(0, -2) + (x.mac.endsWith("AA") ? "AB" : "AA"))), /isn't authenticated/);
// (the MAC's last character carries 4 bits and 2 unused ones: setting an unused bit spells the same bytes another way,
// which must be refused too, or the record's text can change and still pass)
const B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
await refusedRestore("the record's MAC spelled another way (the same bytes)", editRec((x) => (x.mac = x.mac.slice(0, -1) + B64U[B64U.indexOf(x.mac.slice(-1)) + 1])), /isn't authenticated/);
await refusedRestore("an extra field in the record", editRec((x) => ((x as unknown as Record<string, unknown>).extra = 1)), /unexpected fields/);
// (a swapped archive: another genuine backup's ciphertext under this id's record)
const b2 = run(["backup", "--data", site, "--to", bk]);
const id2 = b2.stdout.match(/ as ([0-9TZ-]+[0-9a-f]{8})\./)?.[1] ?? "";
ok(b2.status === 0 && id2 && id2 !== id1, `a second backup has its own id${b2.status ? ": " + b2.stderr.trim().split("\n").filter((l) => /error|Error/.test(l)).join(" / ").slice(0, 400) : ""}`);
await refusedRestore("another backup's archive under this record", (st) => cpSync(join(bk, id2, "backup.tar.age"), A(st)), /isn't the one its record authenticates/);
await refusedRestore("another backup's record under this id", (st) => cpSync(join(bk, id2, "COMPLETE.json"), R(st)), /is another backup's/);

/** An archive made here, as an attacker would (with or without the MAC key), from entries and a manifest */
async function forge(entries: { e: TarEntry; body?: Uint8Array; raw?: Uint8Array }[], m: (mf: BackupManifest) => void, macKey: Uint8Array, recordOf?: BackupManifest) {
  const mf: BackupManifest = JSON.parse(JSON.stringify(manifest1));
  m(mf);
  const mb = new TextEncoder().encode(JSON.stringify(mf));
  const parts: Uint8Array[] = [header({ path: "MANIFEST.json", type: "file", mode: 0o600, size: mb.length }), mb, padding(mb.length)];
  for (const x of entries) {
    parts.push(x.raw ?? header(x.e));
    if (x.body) parts.push(x.body, padding(x.body.length));
  }
  parts.push(END);
  const plain = Buffer.concat(parts);
  const { stream } = await encrypt(cfg0.backup_recipient, new Response(plain).body!, plain.length);
  const ct = new Uint8Array(await new Response(stream).arrayBuffer());
  const rf = recordOf ?? mf;
  const rec = sealRecord({ v: 1, id: rf.id, created: rf.created, source: rf.source, bytes: ct.length, sha256: sha(ct), drill: false }, macKey);
  return { ct, rec };
}
// (backup 1's entries exactly as it holds them, from its plaintext: a forgery starts from these)
const plain1 = new Map<string, Uint8Array>();
{
  const { TarReader } = await import("../backup/tar.ts");
  const t = new TarReader(await decrypt(key.identity, new Response(arch1).body!));
  for (let e; (e = await t.next()); ) if (e.type === "file") { const ps: Uint8Array[] = []; await t.body((c) => void ps.push(c.slice())); plain1.set(e.path, Buffer.concat(ps)); }
}
const entries1 = () => manifest1.files.map((f) => ({ e: { path: f.path, type: f.type, mode: f.mode, size: f.size } as TarEntry, body: f.type === "file" ? plain1.get(f.path)! : undefined }));
async function forged(what: string, entries: { e: TarEntry; body?: Uint8Array; raw?: Uint8Array }[], m: (mf: BackupManifest) => void, want: RegExp, macKey = key.mac, recordOf?: BackupManifest) {
  const { ct, rec } = await forge(entries, m, macKey, recordOf);
  await refusedRestore(what, (st) => { writeFileSync(A(st), ct); writeFileSync(R(st), JSON.stringify(rec)); }, want);
}
{
  // (the control: a forgery with nothing wrong but who made it restores, with the MAC key; so each refusal below is its one change)
  const { ct, rec } = await forge(entries1(), () => {}, key.mac);
  const st = join(tamperRoot, "control");
  mkdirSync(join(st, id1), { recursive: true });
  writeFileSync(join(st, id1, "backup.tar.age"), ct);
  writeFileSync(join(st, id1, "COMPLETE.json"), JSON.stringify(rec));
  ok(run(["restore", "--from", st, "--id", id1, "--into", join(tamperRoot, "control-into"), "--key", keyFile]).status === 0, "(control: a well-made archive with the MAC key restores)");
}
// (with the MAC key, a record that authenticates damaged ciphertext: age alone refuses it)
const resealed = (ct: Uint8Array) => sealRecord({ v: 1, id: rec1.id, created: rec1.created, source: rec1.source, bytes: ct.length, sha256: sha(ct), drill: false }, key.mac);
for (const [what, ct] of [["a payload byte flipped", (() => { const b = Buffer.from(arch1); b[Math.floor(b.length / 2)] ^= 1; return b; })()], ["the age stream cut at a chunk", arch1.subarray(0, arch1.length - 1000)], ["the age stream cut by one byte", arch1.subarray(0, arch1.length - 1)]] as const)
  await refusedRestore(`${what}, under a record that authenticates it (age alone refuses)`, (st) => { writeFileSync(A(st), ct); writeFileSync(R(st), JSON.stringify(resealed(new Uint8Array(ct)))); }, /doesn't decrypt/);
const attacker = await newKey();
await forged("a forged archive to the right recipient, without the MAC key (an attacker's admin)", entries1(), () => {}, /isn't authenticated/, attacker.mac);
const fileRows = () => manifest1.files.map((f, i) => [f, i] as const).filter(([f]) => f.type === "file" && f.size > 0);
const [bf, bi] = fileRows().at(-1)!;
await forged("an entry's bytes not its manifest sha256", entries1().map((x, i) => (i === bi ? { ...x, body: x.body!.map((v, j) => (j === 0 ? v ^ 1 : v)) } : x)), () => {}, /isn't the bytes its manifest lists/);
await forged("an entry's length not its manifest's", entries1().map((x, i) => (i === bi ? { e: { ...x.e, size: x.e.size + 1 }, body: Buffer.concat([x.body!, new Uint8Array([0])]) } : x)), () => {}, new RegExp(`entry ${bf.path.replace(/[.]/g, "\\.")} isn't the manifest's`));
await forged("an extra entry", [...entries1(), { e: { path: "data/extra", type: "file", mode: 0o600, size: 1 }, body: new Uint8Array([1]) }], () => {}, /entries its manifest doesn't list/);
await forged("a missing entry", entries1().slice(0, -1), () => {}, /isn't the manifest's/);
await forged("entries out of the manifest's order", (() => { const e = entries1(); const n = e.length; [e[n - 1], e[n - 2]] = [e[n - 2], e[n - 1]]; return e; })(), () => {}, /isn't the manifest's/);
await forged("an entry under another name, with the manifest's bytes for this row", entries1().map((x, i) => (i === bi ? { ...x, e: { ...x.e, path: bf.path + "x" } } : x)), () => {}, /isn't the manifest's/);
await forged("a record of another id than its path's", entries1(), (mf) => (mf.id = id2), /is another backup's/);
await forged("a manifest whose id isn't its (right) record's", entries1(), (mf) => (mf.id = id2), /manifest's id, time or source/, key.mac, manifest1);
await forged("a manifest whose time isn't its record's", entries1(), (mf) => (mf.created = new Date(0).toISOString()), /manifest's id, time or source/, key.mac, manifest1);
await forged("a manifest whose source isn't its record's", entries1(), (mf) => (mf.source = { ...mf.source, assets_n: 7 }), /manifest's id, time or source/, key.mac, manifest1);
await forged("a manifest naming something a backup never has", [...entries1(), { e: { path: "data/x", type: "file", mode: 0o600, size: 0 }, body: new Uint8Array(0) }], (mf) => mf.files.push({ path: "../escape", type: "file", mode: 0o600, size: 0, sha256: sha("") }), /component|never has/);
await forged("a manifest listing a file before its directory", entries1(), (mf) => mf.files.splice(1, 0, { path: "state/zz/x", type: "file", mode: 0o600, size: 0, sha256: sha("") }), /before its directory/);
await forged("a manifest naming a restore marker", entries1(), (mf) => mf.files.push({ path: "data/RESTORE-INCOMPLETE", type: "file", mode: 0o600, size: 0, sha256: sha("") }), /restore marker/);
{
  // (a database whose bytes are what its manifest lists, but corrupt: only quick_check finds it, before promotion)
  const objPath = "data/objects/TestObject/" + "a".repeat(64) + ".sqlite";
  const i = manifest1.files.findIndex((f) => f.path === objPath);
  const bad = Buffer.from(plain1.get(objPath)!);
  bad.fill(0x55, 4096, 8192);
  const e = entries1();
  e[i] = { ...e[i], body: bad };
  await forged("a corrupt database that SQLite can't read (its manifest's bytes)", e, (mf) => (mf.files[i].sha256 = sha(bad)), /quick_check/);
  // (and one it reads, but whose quick_check reports a problem: the header's freelist count one off)
  const off = Buffer.from(plain1.get(objPath)!);
  off.writeUInt32BE(off.readUInt32BE(36) + 1, 36);
  const e2 = entries1();
  e2[i] = { ...e2[i], body: off };
  await forged("a database whose quick_check reports a problem (its manifest's bytes)", e2, (mf) => (mf.files[i].sha256 = sha(off)), /fails quick_check: .*Freelist/);
}
{
  // (forbidden tar entries, with a manifest that lists them as the reader would have to accept them: the reader alone refuses)
  const sym = header({ path: "data/evil", type: "file", mode: 0o600, size: 0 });
  sym[156] = 0x32;
  sym.set(new TextEncoder().encode("/etc/passwd"), 157);
  sym.fill(0x20, 148, 156);
  let s2 = 0;
  for (const x of sym) s2 += x;
  sym.set(new TextEncoder().encode(s2.toString(8).padStart(6, "0")), 148);
  sym[154] = 0;
  sym[155] = 0x20;
  await forged("a symlink entry", [...entries1(), { e: { path: "data/evil", type: "file", mode: 0o600, size: 0 }, raw: sym }], (mf) => mf.files.push({ path: "data/evil", type: "file", mode: 0o600, size: 0, sha256: sha("") }), /entry type/);
}

// ---- the record's ceiling (it is read before it is authenticated): exactly 64 KiB is read, one byte more never
{
  const { RECORD_MAX } = await import("../backup/archive.ts");
  const padded = (extra: number) => (st: string) => { const t = readFileSync(R(st), "utf8").trimEnd(); writeFileSync(R(st), t + " ".repeat(RECORD_MAX - Buffer.byteLength(t) + extra)); };
  const st = join(tamperRoot, "rec-max");
  mkdirSync(st, { recursive: true });
  cpSync(join(bk, id1), join(st, id1), { recursive: true });
  padded(0)(st);
  ok(lstatSync(R(st)).size === RECORD_MAX && run(["restore", "--from", st, "--id", id1, "--into", join(tamperRoot, "rec-max-into"), "--key", keyFile]).status === 0, `a record of exactly ${RECORD_MAX} bytes (padded) is read, and restores`);
  await refusedRestore(`a record of ${RECORD_MAX + 1} bytes (one over)`, padded(1), /larger than 65536 bytes: refused unread/);
  await refusedRestore("a 50 MiB record", (st2) => writeFileSync(R(st2), "{" + " ".repeat(50 * 2 ** 20)), /larger than 65536 bytes: refused unread/);
  // (the bound is the read itself, not a declared length: a record stream with no length, 4 MiB long, is cut at the
  // ceiling and cancelled)
  const { readBounded } = await import("../backup/archive.ts");
  let pulled = 0, cancelled = false;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { if (pulled >= 4 * 2 ** 20) return c.close(); pulled += 4096; c.enqueue(new Uint8Array(4096).fill(32)); }, cancel() { cancelled = true; } });
  let m = "";
  try { await Promise.race([readBounded(endless, RECORD_MAX, "COMPLETE.json"), Bun.sleep(5000).then(() => { throw new Error("still reading after 5 s"); })]); } catch (e) { m = (e as Error).message; }
  ok(/larger than 65536/.test(m) && cancelled && pulled <= RECORD_MAX + 3 * 4096, `a 4 MiB record stream with no declared length is cut at the ceiling and cancelled (${pulled} bytes pulled)`);
}

// ---- many files: a site with 3,000 more restores (the manifest has no cap of its own: it is inside the
// authenticated archive)
{
  const many = join(root, "many");
  cpSync(site, many, { recursive: true });
  chmodSync(many, 0o700);
  cpSync(keyFile, `${many}.backup-key`);
  mkdirSync(join(many, "data", "many"), { mode: 0o700 });
  for (let i = 0; i < 3000; i++) writeFileSync(join(many, "data", "many", `f${i}`), `file ${i}`);
  const mb = run(["backup", "--data", many, "--to", join(root, "many-bk")]);
  const mid = mb.stdout.match(/ as ([0-9TZ-]+[0-9a-f]{8})\./)?.[1] ?? "";
  const mr = run(["restore", "--from", join(root, "many-bk"), "--id", mid, "--into", join(root, "many-into"), "--key", keyFile]);
  ok(mb.status === 0 && mr.status === 0 && readdirSync(join(root, "many-into", "data", "many")).length === 3000 && readFileSync(join(root, "many-into", "data", "many", "f2999"), "utf8") === "file 2999", `a site with 3,000 more files backs up and restores (${/: (\d+) files/.exec(mr.stdout)?.[1] ?? "?"} files)${mb.status || mr.status ? ": " + (mb.stderr + mr.stderr).trim().slice(0, 200) : ""}`);
}

console.log(`tamper cases: ${tn}`);

// ---- crash points: after each restore step, the instruction printed is followed, to a passing check and a serving site
const crashRoot = join(root, "crash");
mkdirSync(crashRoot);
for (const step of ["1", "2a", "2", "3", "4", "5a"]) {
  const t = join(crashRoot, `t${step}`);
  const restoreArgs = ["restore", "--from", bk, "--id", id1, "--into", t, "--key", keyFile];
  const x = run(restoreArgs, { SAGEBRUSH_TEST: "1", SAGEBRUSH_TEST_RESTORE_EXIT_AT: step });
  ok(x.status === 86, `a crash after step ${step} (exit ${x.status})`);
  const sv = run(["serve", "--data", t, "--share", share]);
  ok(sv.status !== 0 && /was interrupted/.test(sv.stderr), `…serve refuses${sv.status === 0 ? " (it served!)" : ""}`);
  const cx = run(["check", "--data", t]);
  ok(cx.status !== 0 && /FAIL a restore into/.test(cx.stdout), "…check fails, naming it");
  const again = run(restoreArgs);
  ok(again.status !== 0 && /was interrupted/.test(again.stderr), "…restore again refuses, with the same instruction");
  const promoted = step === "4" || step === "5a";
  ok(promoted ? /after the restored site was put in place/.test(sv.stderr) && /Then check it/.test(sv.stderr) : /before the restored site was put in place/.test(sv.stderr) && /Then run the same restore command again/.test(sv.stderr), `…and says the site ${promoted ? "is complete (check it)" : "was never made (restore again)"}`);
  // (the commands it printed, run exactly as printed)
  const cmds = sv.stderr.split("\n").filter((l) => l.startsWith("  rm ")).map((l) => l.trim());
  const sh = spawnSync("sh", ["-c", cmds.join("\n")], { encoding: "utf8" });
  ok(cmds.length >= 1 && sh.status === 0, `…its ${cmds.length} command(s) run (${sh.status}${sh.stderr ? ": " + sh.stderr.trim() : ""})`);
  if (!promoted) {
    const re = run(restoreArgs);
    ok(re.status === 0, `…then the same restore again succeeds${re.status ? ": " + re.stderr.trim().slice(0, 200) : ""}`);
  }
  const c2 = run(["check", "--data", t]);
  ok(c2.status === 0 && !/^FAIL/m.test(c2.stdout) && new RegExp(`restored from backup ${id1}`).test(c2.stdout), `…then check passes on it (step ${step})${c2.status ? ":\n" + c2.stdout : ""}`);
  const db = new Database(join(t, "data", "share.sqlite"), { readonly: true });
  const cf = JSON.parse(readFileSync(join(t, "config.json"), "utf8"));
  ok((db.query("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n === 0 && cf.session_key !== cfg0.session_key, `…with no session and new keys (step ${step})`);
  db.close();
  const sv2 = await serve(t);
  ok(/Serving/.test(sv2.log()) && (await me(adminCookie)).status === 401, `…and it serves, the old cookie refused (step ${step})`);
  await sv2.stop();
  ok(restoreLeftovers(t).length === 0, `…with nothing left of the crash (step ${step})`);
}
{
  const t = join(crashRoot, "no-test-flag");
  const x = run(["restore", "--from", bk, "--id", id1, "--into", t, "--key", keyFile], { SAGEBRUSH_TEST_RESTORE_EXIT_AT: "1" });
  ok(x.status === 0 && !existsSync(join(t, "RESTORE-INCOMPLETE")), "without SAGEBRUSH_TEST=1 the crash hook does nothing");
}

// ---- a disk that fails the restore, not the archive: said as it is, nothing left behind, and the same command again works
{
  const t = join(crashRoot, "full"), args = ["restore", "--from", bk, "--id", id1, "--into", t, "--key", keyFile];
  // (no file may grow at all: the marker is made, and its first byte refused)
  const x = spawnSync("bash", ["-c", `trap '' XFSZ; ulimit -f 0; exec "$@"`, "-", process.execPath, CLI, ...args], { encoding: "utf8", timeout: 120_000 });
  ok(x.status !== 0 && /EFBIG/.test(x.stderr) && restoreLeftovers(t).length === 0 && !existsSync(t), `a restore whose marker can't be written: says why, and leaves none (${x.status}: ${x.stderr.trim().slice(0, 300)}; ${restoreLeftovers(t).join()})`);
  const shim = join(root, "disk-fail.so"), cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(import.meta.dir, "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
  if (cc.status !== 0) throw new Error("building the shim failed: " + cc.stderr);
  const y = run(args, { LD_PRELOAD: shim, SB_ROFS_MATCH: "/state" });
  ok(y.status !== 0 && /EROFS/.test(y.stderr) && !/decrypt/.test(y.stderr) && restoreLeftovers(t).length === 0 && !existsSync(t), `a disk that refuses one of its folders: said as the disk's, not the key's (${y.status}: ${y.stderr.trim().slice(0, 300)})`);
  // (its marker isn't synced, and can't be removed either: the first error is said, then the other)
  writeFileSync(join(root, "failing"), "");
  const w = run(args, { LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: join(root, "failing"), SB_FSYNC_FAIL_MATCH: "RESTORE-INCOMPLETE", SB_ROFS_MATCH: "RESTORE-INCOMPLETE" });
  ok(w.status !== 0 && /EIO.*cleaning up.*EROFS/s.test(w.stderr) && restoreLeftovers(t).length === 1, `a marker the disk neither keeps nor lets go of: what failed first is said first (${w.status}: ${w.stderr.trim().slice(0, 300)})`);
  for (const f of restoreLeftovers(t)) rmSync(f);
  const z = run(args);
  ok(z.status === 0, `…and the same restore again succeeds (${z.stderr.trim().slice(0, 200)})`);
}

// ---- the site's files are the ones its database lists, or it is neither served nor backed up
{
  const { PortableDiskBucket } = await import("../r2-disk.ts");
  const bucket = join(site, "bucket"), aside = join(root, "bucket-aside"), other = join(root, "backups-files");
  const files = () => (existsSync(bucket) ? readdirSync(join(bucket, "data")).sort().join() : "no folder");
  const checked = () => run(["check", "--data", site]).stdout.split("\n").filter((l) => /files? the site's database lists|doesn't name|another size|has its size/.test(l)).join(" / ");
  const db = new Database(join(site, "data", "share.sqlite"));
  const list = (n: number) => db.run("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES ('a', ?, 1, ?, 1)", [`h${n}`, `a/x/${n}`]);
  const b = new PortableDiskBucket(bucket);
  for (const n of [1, 2]) { await b.put(`a/x/${n}`, "x"); list(n); }
  b.close();
  // (closed each time: one left open is closed whenever its memory is taken back, and has the index to itself just then)
  const put = async (key: string, value: string) => { const b = new PortableDiskBucket(bucket); await b.put(key, value); b.close(); };
  const copyNames = () => [join(site, "data"), bucket].flatMap((d) => readdirSync(d).filter((f) => f.includes(".before-")).map((f) => join(d, f)));
  const whole = checked();
  list(3);
  const cut = readdirSync(join(bucket, "data")).filter((f) => lstatSync(join(bucket, "data", f)).size === 1).map((f) => join(bucket, "data", f))[0];
  writeFileSync(cut, "");
  writeFileSync(join(bucket, "data", "0".repeat(32)), "x");
  const some = checked();
  db.run("DELETE FROM holdings WHERE sha256 = 'h3'");
  unlinkSync(join(bucket, "data", "0".repeat(32)));
  writeFileSync(cut, "x");
  ok(/^ok .*\(2\) \/ ok .*\(\d+\)$/.test(whole) && /^FAIL 1 of the 3 files.* \/ FAIL 1 of the \d+ files .*another size.* \/ note 1 file\(s\) in .*doesn't name/.test(some), `check counts the files listed that aren't there, those of another size, and those that nothing names (${whole}; ${some})`);
  // (another store in its place: none at all, or one never used)
  cpSync(bucket, aside, { recursive: true });
  const said: string[] = [];
  for (const make of [() => {}, () => new PortableDiskBucket(bucket).close()]) {
    rmSync(bucket, { recursive: true });
    make();
    const before = files(), c = checked(), v = await serve(site);
    await v.stop();
    const k = run(["backup", "--data", site, "--to", other]);
    const none = /none of the 2 files the site's database lists/;
    said.push(`${/^FAIL/.test(c) && none.test(c)} ${!/Serving/.test(v.log()) && none.test(v.log())} ${k.status !== 0 && none.test(k.stderr) && !existsSync(other)} ${files() === before}`);
    if (!existsSync(bucket)) mkdirSync(bucket);
  }
  rmSync(bucket, { recursive: true });
  cpSync(aside, bucket, { recursive: true });
  ok(said.every((x) => x === "true true true true"), `a site without the files it lists: check fails, serve and backup refuse, and nothing is made (${said})`);
  // (the way out without a backup: only with the number of files that are gone, and only their rows go.  h1 stays, h2's
  // file is gone; of the versions, one lost its list and has a file left, one lost both)
  {
    const at = (key: string) => { const i = new Database(join(bucket, "index.sqlite"), { readonly: true }); const r = i.query("SELECT id FROM objects WHERE key = ?").get(new TextEncoder().encode(key)) as { id: string } | null; i.close(); return r && join(bucket, "data", r.id); };
    const forget = (...a: string[]) => run(["forget-files", "--data", site, ...a]);
    const rows = () => [(db.query("SELECT sha256 FROM holdings WHERE account_id = 'a' ORDER BY 1").all() as { sha256: string }[]).map((r) => r.sha256), (db.query("SELECT hash FROM versions ORDER BY 1").all() as { hash: string }[]).map((r) => r.hash), (db.query("SELECT version FROM version_blobs ORDER BY 1").all() as { version: string }[]).map((r) => r.version)].join(" ");
    const none = forget();
    for (const [v, h] of [["v1", "h1"], ["v2", "h2"]]) {
      db.run("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES (?, 'c', 'a', 1, 1, ?, 1)", [v, `a/m/${v}`]);
      db.run("INSERT INTO version_blobs VALUES (?, ?)", [v, h]);
    }
    // (v0: an older version of v2's share, with its list; v3: a share of its own, all of it gone)
    await put("a/m/v0", "x");
    for (const [v, c, created] of [["v0", "c2", 0], ["v2", "c2", 1], ["v3", "c3", 1]] as [string, string, number][]) {
      db.run("INSERT INTO collections (id, owner, title, created, updated, latest) VALUES (?, 'a', 't', 1, 1, ?) ON CONFLICT (id) DO UPDATE SET latest = excluded.latest", [c, v]);
      if (v === "v2") db.run("UPDATE versions SET collection = 'c2' WHERE hash = 'v2'");
      else db.run("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES (?, ?, 'a', ?, 1, ?, 1)", [v, c, created, `a/m/${v}`]);
      db.run("INSERT INTO upload_receipts (owner, attempt_hash, request_digest, collection, version, state, created) VALUES ('a', ?, 'd', ?, ?, 'committed', 1)", [v, c, v]);
    }
    db.run("UPDATE versions SET title = 'First' WHERE hash = 'v0'");
    const shares = () => [db.query("SELECT id || ' ' || latest AS x FROM collections WHERE owner = 'a' ORDER BY id").all(), db.query("SELECT version || ' ' || state AS x FROM upload_receipts WHERE owner = 'a' ORDER BY 1").all()].flat().map((r) => (r as { x: string }).x).join(", ");
    unlinkSync(at("a/x/2")!);
    const before = [rows(), files()].join("|"), asked = forget(), wrong = forget("--count", "7"), same = [rows(), files()].join("|") === before;
    const done = forget("--count", "3"), copy = readdirSync(join(site, "data")).filter((f) => /^share\.sqlite\.before-\d{8}T\d{9}Z$/.test(f));
    const c = copy.length === 1 ? new Database(join(site, "data", copy[0]), { readonly: true }) : null, had = c && (c.query("SELECT count(*) AS n FROM holdings WHERE account_id = 'a'").get() as { n: number }).n;
    c?.close();
    ok(none.status === 0 && /No file is missing/.test(none.stdout) && asked.status !== 0 && /3 file\(s\).*are gone[^]*--count 3$/m.test(asked.stderr) && wrong.status !== 0 && /not 7: nothing was changed/.test(wrong.stderr) && same, `forget-files says how many files are gone, and changes nothing without that number (${none.stdout.trim()}; ${asked.stderr.trim()}; ${wrong.stderr.trim()}; ${same})`);
    ok(done.status === 0 && /1 version\(s\) of shares have lost their list/.test(done.stdout) && rows() === "h1 v0,v1 v1" && files() === before.split("|")[1] && !at("a/x/2") && !!at("a/x/1") && had === 2 && (lstatSync(join(site, "data", copy[0])).mode & 0o777) === 0o600, `with it, only the rows of what is gone go: a version with a file left stays, every file stays, and a copy is kept (${done.status} ${done.stdout.trim()} ${done.stderr.trim()}; ${rows()}; ${had})`);
    const { title, updated } = db.query("SELECT title, updated FROM collections WHERE id = 'c2'").get() as { title: string; updated: number };
    ok(shares() === "c2 v0, v0 committed, v2 retired, v3 retired" && title === "First" && updated === 0, `a share whose newest version is gone shows the one before, with its title and date (${title}, ${updated}), one without any is gone, and their uploads' receipts are retired (${shares()})`);
    const more = forget(), left = checked();
    ok(more.status === 0 && /Nothing more can be taken out.*1 version\(s\).*check goes on counting/.test(more.stdout) && /^FAIL 1 of the 3 files/.test(left), `asked again it says what is left, as check does (${more.stdout.trim()}; ${left})`);
    const part = run(["backup", "--data", site, "--to", join(root, "backups-part")]);
    ok(part.status === 0 && /^WARNING: the site has lost 1 file\(s\)/m.test(part.stderr), `a backup of a site that lost some of its files says so (${part.status} ${part.stderr.trim()})`);
    const s1 = await serve(site);
    await s1.stop();
    // (another process has the store's index, or the site's database, to itself for a moment, as `check` when it ends: the
    // start waits for it)
    const waited: string[] = [];
    for (const f of [join(bucket, "index.sqlite"), join(site, "data", "share.sqlite")]) {
      const other = spawn(process.execPath, ["-e", `const d = new (require("bun:sqlite").Database)(${JSON.stringify(f)}); ${f.endsWith("index.sqlite") ? 'd.run("PRAGMA locking_mode = EXCLUSIVE"); ' : ""}d.run("BEGIN IMMEDIATE"); console.log("held"); setTimeout(() => { d.run("ROLLBACK"); d.close(); }, 2000)`], { stdio: ["ignore", "pipe", "inherit"] });
      await new Promise((r) => other.stdout.once("data", r));
      const s = await serve(site);
      await s.stop();
      waited.push(/Serving/.test(s.log()) ? "Serving" : `not served: ${s.log().slice(-900)}`);
    }
    ok(waited.join() === "Serving,Serving", `a start waits for a database that another process has locked for a moment (${waited.join("; ")})`);
    // (all of them gone, with the folder: refused, the step taken, served)
    rmSync(bucket, { recursive: true });
    const refused = await serve(site);
    await refused.stop();
    const all = Number(forget().stderr.match(/--count (\d+)$/m)?.[1]), step = forget("--count", String(all));
    const s2 = await serve(site);
    await s2.stop();
    const saved = run(["backup", "--data", site, "--to", join(root, "backups-after")]);
    // (each part apart: one line for all six said nothing of which it was)
    const end = (r: { status: number | null; signal: unknown; stdout: string; stderr: string }) => `${r.status} ${r.signal} ${r.stdout.trim().slice(-600)} | ${r.stderr.trim().slice(-600)}`;
    ok(/Serving/.test(s1.log()), `with its files short of one the site is served (${s1.log().slice(-900)})`);
    ok(!/Serving/.test(refused.log()), `without any of them it isn't (${refused.log().slice(-900)})`);
    ok(all === 3 && step.status === 0, `the step for that is taken (${all}; ${end(step)})`);
    ok(/Serving/.test(s2.log()), `after it the site is served again (${s2.log().slice(-900)})`);
    ok(saved.status === 0 && !saved.stderr.includes("WARNING"), `and backed up, with no warning (${end(saved)})`);
    // (files whose index is gone: nobody can say what they are)
    rmSync(bucket, { recursive: true });
    cpSync(aside, bucket, { recursive: true });
    list(1);
    for (const x of ["", "-wal", "-shm"]) rmSync(join(bucket, "index.sqlite") + x, { force: true });
    const f0 = files(), lostIndex = forget();
    ok(lostIndex.status !== 0 && /no index that says what they are. Move that folder out/.test(lostIndex.stderr) && files() === f0, `with files and no index it asks for the folder to be moved away (${lostIndex.stderr.trim()})`);
    rmSync(bucket, { recursive: true });
    cpSync(aside, bucket, { recursive: true });
    list(2);
    // (files that are there, and only look gone: nothing is taken, with the number or without)
    const index = join(bucket, "index.sqlite"), afresh = () => { chmodSync(bucket, 0o700); rmSync(bucket, { recursive: true }); cpSync(aside, bucket, { recursive: true }); };
    const inIndex = (sql: string, ...a: unknown[]) => { const i = new Database(index); i.query(sql).run(...(a as string[])); i.close(); };
    const key = (k: string) => new TextEncoder().encode(k);
    const all2 = rows(), stopped = (re: RegExp) => [forget(), forget("--count", "1"), forget("--count", "2")].every((r) => r.status !== 0 && re.test(r.stderr)) && rows() === all2;
    const cannot = /can't be looked at.*(ELOOP|EACCES).*Nothing was changed/;
    renameSync(bucket, `${bucket}-x`);
    symlinkSync(bucket, bucket);
    const loop = stopped(cannot), loopCheck = checked() + run(["check", "--data", site]).stdout.split("\n").filter((l) => /ELOOP/.test(l)).join();
    unlinkSync(bucket);
    renameSync(`${bucket}-x`, bucket);
    chmodSync(bucket, 0);
    // (root reads it all the same)
    const shut = process.getuid!() === 0 || stopped(cannot);
    chmodSync(bucket, 0o700);
    ok(loop && shut && /FAIL .*ELOOP/.test(loopCheck), `a store that can't be looked at isn't gone: forget-files stops, check fails (${loop} ${shut} ${loopCheck})`);
    const file2 = at("a/x/2")!, older = (f: string) => new RegExp(`doesn't name: they may be the same ones[^]*${f}`);
    inIndex("DELETE FROM objects WHERE key = ?", key("a/x/2"));
    const one = stopped(older(file2)), warned = checked();
    inIndex("DELETE FROM objects");
    const every = stopped(older(file2)) && /^FAIL.*data folder has \d+ files that its index doesn't name: they may be the same ones/.test(checked());
    afresh();
    inIndex("UPDATE objects SET id = ? WHERE key = ?", "f".repeat(32), key("a/x/2"));
    const replaced = stopped(older(file2));
    renameSync(file2, join(root, "kept-file"));
    const moved = forget();
    afresh();
    // (a version's list, there but not in the index, while its file is in both; and a link to a file kept elsewhere)
    await put("a/m/v9", "x");
    db.run("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES ('v9', 'c9', 'a', 1, 1, 'a/m/v9', 1)");
    db.run("INSERT INTO version_blobs VALUES ('v9', 'h1')");
    const list9 = at("a/m/v9")!;
    inIndex("DELETE FROM objects WHERE key = ?", key("a/m/v9"));
    const listOnly = forget();
    for (const t of ["versions WHERE hash", "version_blobs WHERE version"]) db.run(`DELETE FROM ${t} = 'v9'`);
    unlinkSync(list9);
    renameSync(file2, join(root, "linked-file"));
    symlinkSync(join(root, "linked-file"), file2);
    inIndex("DELETE FROM objects WHERE key = ?", key("a/x/2"));
    const linked = stopped(older(file2));
    unlinkSync(join(root, "linked-file"));
    afresh();
    unlinkSync(file2);
    symlinkSync(join(root, "linked-file"), file2);
    const nowhere = stopped(/can't be looked at.*link to something that isn't there/), one1 = run(["backup", "--data", site, "--to", other]);
    renameSync(bucket, `${bucket}-x`);
    symlinkSync(join(root, "linked-file"), bucket);
    const unmounted = stopped(/can't be looked at.*bucket is a link to something that isn't there/), one2 = run(["backup", "--data", site, "--to", other]);
    unlinkSync(bucket);
    renameSync(`${bucket}-x`, bucket);
    const plain = [one1, one2].every((r) => r.status !== 0 && /^sagebrush-server: .*link to something that isn't there$/.test(r.stderr.trim()));
    unlinkSync(file2);
    mkdirSync(file2);
    const folder = forget();
    afresh();
    ok(listOnly.status !== 0 && older(list9).test(listOnly.stderr) && linked && nowhere && unmounted && plain && folder.status === 0 && folder.stdout.includes(file2) && rows() === all2, `nor does it pass over a version's list that is there, a link to a file, one that leads nowhere, or a folder in a file's place (${listOnly.stderr.trim().slice(0, 200)}; ${linked} ${nowhere} ${unmounted} ${plain}; ${one1.stderr.trim().slice(0, 200)}; ${one2.stderr.trim().slice(0, 200)}; ${folder.stdout.trim()})`);
    ok(one && every && replaced && /older than they are/.test(warned) && /\b1 file\(s\) of this site are gone[^]*--count 1$/.test(moved.stderr.trim()), `an index older than its files (one row missing, all of them, another file's name in it): forget-files stops and names the files; with them moved away it goes on (${one} ${every} ${replaced}; ${warned}; ${moved.stderr.trim()})`);
    writeFileSync(file2, "");
    const short = forget();
    afresh();
    ok(short.status === 0 && /No file is missing[^]*1 more file\(s\) are there with another size[^]*\/data\/[0-9a-f]{32}$/.test(short.stdout.trim()) && rows() === all2, `a file of another size is named, and left (${short.stdout.trim()})`);
    // (no room for both copies: none is left, and nothing is changed)
    const { forgetFiles, lostFiles } = await import("../store-forget.ts"), { storeLost } = await import("../store-check.ts");
    const shareDb = join(site, "data", "share.sqlite");
    for (const x of copyNames()) unlinkSync(x);
    unlinkSync(file2);
    writeFileSync(`${shareDb}.before-S`, "mine");
    const lost2 = lostFiles(shareDb, bucket);
    let failed = "";
    try { if (typeof lost2 !== "string") forgetFiles(shareDb, bucket, lost2, "S"); } catch (e) { failed = (e as Error).message; }
    ok(/before-S exists/.test(failed) && copyNames().join() === `${shareDb}.before-S` && !!at("a/x/2") && rows() === all2, `when a copy can't be made, those begun are removed and nothing is changed (${failed}; ${copyNames()})`);
    afresh();
    // (the site's own files are gone, and one that its database doesn't list is there: it stands for none of them)
    await put("s/other", "y");
    for (const k of ["a/x/1", "a/x/2"]) unlinkSync(at(k)!);
    const only = storeLost(shareDb, bucket), counted = checked();
    afresh();
    ok(/none of the 2 files .* is there \(if the folder/.test(only ?? "") && /FAIL 2 of the \d+ files .*another size/.test(counted), `another file in the store doesn't stand for the site's own, and check says how many are gone (${only}; ${counted})`);
    // (killed in the first write of its index, and never used)
    const young = join(root, "young"), y = join(young, "index.sqlite");
    mkdirSync(join(young, "data"), { recursive: true });
    const d = new Database(y, { create: true });
    d.run("PRAGMA journal_mode = WAL");
    d.close();
    const journal = Buffer.alloc(512);
    journal.write("d9d505f920a163d7", "hex");
    writeFileSync(`${y}-journal`, journal);
    const none0 = join(root, "none.sqlite");
    new Database(none0, { create: true }).run("CREATE TABLE x (y)");
    let begun = "";
    try { const l = lostFiles(none0, young); begun = `${storeLost(none0, young)} ${typeof l === "string" ? l : l.count} ${existsSync(`${y}-journal`)}`; } catch (e) { begun = (e as Error).message; }
    ok(begun === "null 0 true", `a store whose index was killed in its first write, with no file yet, isn't lost (${begun})`);
    rmSync(`${y}-journal`);
    writeFileSync(y, "");
    writeFileSync(`${y}-wal`, "log");
    const logOnly = storeLost(none0, young);
    ok(/index\.sqlite is empty, with its log still beside it$/.test(logOnly ?? "") && readFileSync(`${y}-wal`, "utf8") === "log", `one whose index is empty with its log beside it is lost, and keeps the log (${logOnly})`);
    const bare = join(root, "bare.sqlite"), said2: string[] = [];
    writeFileSync(bare, "");
    writeFileSync(`${bare}-wal`, "log");
    // (the same by the commands; and with a record that isn't clean)
    const twin = join(root, "twin"), log = join(twin, "data", "share.sqlite-wal"), record = join(twin, "state", "disk-state.json");
    cpSync(site, twin, { recursive: true });
    const onTwin = () => [["forget-files"], ["check"], ["backup", "--to", other]].map(([c, ...a]) => run([c, "--data", twin, ...a]));
    const was = readFileSync(record, "utf8");
    writeFileSync(record, was.replace('"clean"', '"armed"'));
    const armed = run(["forget-files", "--data", twin]);
    writeFileSync(record, was);
    writeFileSync(join(twin, "data", "share.sqlite"), "");
    writeFileSync(log, "log");
    const empty = onTwin();
    ok(/record isn't "clean" \(armed\)/.test(armed.stderr) && empty.every((r) => r.status !== 0 && /empty, with its log still beside it/.test(r.stdout + r.stderr) && !/^ +at /m.test(r.stderr)) && readFileSync(log, "utf8") === "log", `forget-files, check and backup stop at an empty database with its log, and forget-files at a record that isn't clean (${armed.stderr.trim()}; ${empty.map((r) => r.stderr.trim().slice(0, 160)).join("; ")})`);
    rmSync(twin, { recursive: true });
    for (const f of [storeLost, lostFiles]) try { f(bare, bucket); said2.push("read"); } catch (e) { said2.push((e as Error).message); }
    ok(said2.every((x) => /empty, with its log still beside it/.test(x)) && existsSync(`${bare}-wal`), `a database that is empty with its log beside it isn't opened, and keeps the log (${said2.join("; ")})`);
    for (const x of copyNames()) unlinkSync(x);
  }
  const back = await serve(site);
  await back.stop();
  ok(/Serving/.test(back.log()), "with its files again it serves");
  for (const x of ["holdings", "versions", "version_blobs"]) db.run(`DELETE FROM ${x}`);
  db.close();
}

// ---- S3: SeaweedFS on loopback, labelled a drill
{
  const { startTestS3 } = await import("./s3-server.ts");
  const s3 = await startTestS3(root, "backups");
  const env = { SAGEBRUSH_S3_ACCESS_KEY_ID: s3.config.accessKeyId, SAGEBRUSH_S3_SECRET_ACCESS_KEY: s3.config.secretAccessKey };
  try {
    const dest = "s3://backups/site-a";
    ok(/must be https/.test(run(["backup", "--data", site, "--to", dest, "--s3-endpoint", s3.config.endpoint], env).stderr), "an http endpoint is refused without --loopback-drill");
    ok(/must be https/.test(run(["backup", "--data", site, "--to", dest, "--s3-endpoint", s3.config.endpoint.replace("127.0.0.1", "s3.invalid"), "--loopback-drill"], env).stderr), "…and with it, to a host that isn't this machine");
    ok(/SAGEBRUSH_S3_ACCESS_KEY_ID/.test(run(["backup", "--data", site, "--to", dest, "--s3-endpoint", s3.config.endpoint, "--loopback-drill"]).stderr), "credentials come from the environment only");
    // (more than one part: a 20 MiB file)
    const { PortableDiskBucket } = await import("../r2-disk.ts");
    const b = new PortableDiskBucket(join(site, "bucket"));
    await b.put("users/x/big.bin", new Uint8Array(randomBytes(20 * 2 ** 20)));
    b.close();
    const b3 = run(["backup", "--data", site, "--to", dest, "--s3-endpoint", s3.config.endpoint, "--loopback-drill"], env);
    const id3 = b3.stdout.match(/ as ([0-9TZ-]+[0-9a-f]{8})\./)?.[1] ?? "";
    ok(b3.status === 0 && /^DRILL/.test(b3.stdout) && id3, `a backup to S3 over loopback, labelled DRILL${b3.status ? ": " + b3.stderr : ""}`);
    // (a failed upload: the stream errors after two parts; the upload is aborted, no record, never the latest)
    const { openStore, PART } = await import("../backup/store.ts");
    const st = openStore(dest, { endpoint: s3.config.endpoint, loopbackDrill: true }, env);
    let sent = 0;
    const failing = new ReadableStream<Uint8Array>({ pull(c) { if (sent >= 2 * PART + 5) return c.error(new Error("disk went away")); sent += 2 ** 20; c.enqueue(new Uint8Array(2 ** 20)); } });
    const badId = "29991231T235959Z-deadbeef";
    let threw = false;
    try { await st.putArchive(badId, failing, 3 * PART); } catch { threw = true; }
    const { PortableS3Bucket } = await import("../r2-s3.ts");
    const raw = new PortableS3Bucket({ ...s3.config, bucket: "backups" });
    const listed = (await raw.list({ prefix: `site-a/${badId}` })).objects.map((o) => o.key);
    ok(threw && listed.length === 0, `a failed upload throws and leaves no object (${listed.join(", ")})`);
    ok((await st.latest()) === id3, "--latest is the finished backup, never an unfinished one");
    const t = join(root, "from-s3");
    const rr = run(["restore", "--from", dest, "--latest", "--into", t, "--key", keyFile, "--s3-endpoint", s3.config.endpoint, "--loopback-drill"], env);
    ok(rr.status === 0 && /^DRILL backup/.test(rr.stdout) && sha(readFileSync(join(t, "bucket", readdirSync(join(t, "bucket")).find((n) => n === "index.sqlite")!))).length === 64, `restore from S3 (--latest), labelled a drill${rr.status ? ": " + rr.stderr : ""}`);
    const rec3 = JSON.parse(await (await raw.get(`site-a/${id3}/COMPLETE.json`) as unknown as { text(): Promise<string> }).text()) as BackupRecord;
    {
      // (an oversized COMPLETE.json in the bucket: refused before anything is written)
      const big = "29990101T000000Z-0badc0de";
      await raw.put(`site-a/${big}/COMPLETE.json`, "{" + " ".repeat(2 * 2 ** 20));
      const t2 = join(root, "from-s3-big");
      const x2 = run(["restore", "--from", dest, "--id", big, "--into", t2, "--key", keyFile, "--s3-endpoint", s3.config.endpoint, "--loopback-drill"], env);
      ok(x2.status !== 0 && /larger than 65536 bytes: refused unread/.test(x2.stderr) && !existsSync(t2) && restoreLeftovers(t2).length === 0, `an oversized COMPLETE.json in S3 is refused, the target untouched and nothing left${x2.status === 0 ? " (restored!)" : ""}`);
      const x3 = run(["restore", "--from", dest, "--latest", "--into", t2, "--key", keyFile, "--s3-endpoint", s3.config.endpoint, "--loopback-drill"], env);
      ok(x3.status !== 0 && /larger than 65536/.test(x3.stderr) && !existsSync(t2), "…also when it is the lexically latest id (--latest takes it, and refuses it)");
      // (a store that declares a small record but sends a large one: the bounded read refuses it, not the length)
      const liar = openStore(dest, { endpoint: s3.config.endpoint, loopbackDrill: true }, env);
      (liar as unknown as { s3: { get: () => Promise<unknown> } }).s3.get = async () => ({ size: 10, body: new Response(new Uint8Array(2 ** 20).fill(32)).body });
      let lm = "";
      try { await liar.getRecord(id3); } catch (e) { lm = (e as Error).message; }
      ok(/larger than 65536 bytes: refused unread/.test(lm), `an S3 record declared 10 bytes but sent as 1 MiB is cut at the ceiling (${lm.slice(0, 60)})`);
    }
    ok(rec3.drill === true && rec3.bytes > PART, `the record says drill, and the archive took more than one part (${rec3.bytes} bytes, parts of ${PART})`);
  } finally {
    await s3.stop();
  }
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
