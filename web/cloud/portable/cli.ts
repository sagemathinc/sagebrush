// sagebrush-server: a self-hosted site's one command.
//   sagebrush-server init --data DIR --admin-email EMAIL [--auth builtin|workos] [--public-url URL] [--listen HOST:PORT]
//                         [--files-url URL] [--listen-files HOST:PORT] [--trusted-proxy ADDR] [--relay] [--signup]
//   sagebrush-server relay --data DIR on [--accounts EMAIL,EMAIL]|off     the site's own relay for people's hosts (off unless
//                         init had --relay): on from the server's next start; off at once, ending what is open
//   sagebrush-server drive --data DIR on [--accounts EMAIL,EMAIL] [--bytes N]|off   a place for people's hosts' folders, saved
//                         encrypted in the data directory (off at first); from the server's next start
//   sagebrush-server signup --data DIR on|off       whether people can make their own accounts (built-in sign-in; off
//                                                  unless init had --signup); from the server's next start
//   sagebrush-server outputs --data DIR on --url URL [--listen HOST:PORT] | off     a hostname of its own for the frame that
//                         notebooks' outputs are drawn in (off at first); from the server's next start
//   sagebrush-server serve --data DIR [--share DIR] [--previous DIR]
//   sagebrush-server check --data DIR [--share DIR]
//   sagebrush-server --version
//   sagebrush-server admin --data DIR <create|reset|disable|enable|promote|demote|set-limit|list> [EMAIL] [--admin]
//                          [--storage BYTES --max-file BYTES]
//   sagebrush-server admin --data DIR delete EMAIL [--confirm EMAIL]
//   sagebrush-server admin --data DIR relay-token EMAIL [--label NAME] | relay-tokens EMAIL | relay-revoke EMAIL ID
//   sagebrush-server backup --data DIR --to DEST [--s3-endpoint URL] [--loopback-drill]
//   sagebrush-server restore --from DEST (--id ID | --latest) --into DIR --key FILE|- [--s3-endpoint URL] [--loopback-drill]
//   sagebrush-server backup-key --data DIR --out FILE
//   sagebrush-server forget-files --data DIR [--count N]      for a site that lost files and has no backup: says how many
//                          are gone; with that number, takes their rows out (a copy of the database is kept)
// DEST: a directory or s3://BUCKET[/PREFIX] (backup/store.ts: https, credentials from the environment only).  The
// backup key (an age identity and a MAC key) is made by init beside the data directory, never in it: backup needs only
// the config's public half; restore needs the key file (or stdin), never argv.
// The data directory (0700) holds config.json (0600: the session key and the control secret, generated here, never
// in argv or a log), the databases, the object store, the control socket and two lock files.  init runs once; a crash
// part way resumes on the next init without new secrets; a second admin is never made.  While the server runs it holds
// the server lock, and admin goes through its control socket (so a reset or a disable ends sessions and sockets as
// the web admin's do); with the server stopped, admin works on the database directly (offline recovery: no sockets
// can exist then).
import { Database } from "bun:sqlite";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { spawnSync } from "node:child_process";
import { canonEmail } from "./auth/email.ts";
import { makeOtp, makeVerifier, normalizeOtp } from "./auth/password.ts";
import { bootstrap, byEmail } from "./auth/store.ts";
import { runCommand, type ControlRequest } from "./auth/control.ts";
import { migrate, migrationsOf } from "./migrate.ts";
import { BackupError, macKeyFrom, macKeyText, newKey, readKey, recipientOf, selfTest, writeKeyFile } from "./backup/archive.ts";
import { restoreMarkers, unfinishedMessage } from "./backup/markers.ts";
import { compareSince, compareWithDisk, filesToCompare, tryRoots, type Armed, type Compared } from "./disk-compare.ts";
import { hashOf } from "./auth/deletion-begun.ts";
import { aheadNoted, aheadSaid, storeAhead } from "./store-age.ts";
import { ONLY_ITS_LOG, OLDER, storeCounts, storeLost, SWEEP_OWED, sweepHeld, syncedCounts } from "./store-check.ts";
import { listenAt, listenOutputs, originProblem, outputsProblems } from "./outputs-listener.ts";
import { DiskGate, freshSite, siteBegun, halfMade, indexLost, integrityCheck, keepStopped, onlyItsLog, openDatabase, openToRead, readRecord, recovery, setGate, syncNew } from "./disk-gate.ts";

export interface SiteConfig {
  v: 1;
  auth: "builtin" | "workos";
  public_url: string;
  listen: string;
  session_key: string;
  control_secret: string;
  /** signs sync's file links (SYNC_URL_KEY) */
  url_key: string;
  /**
   * The one reverse proxy (TLS in front of this server) whose X-Forwarded-For is believed: requests from that exact
   * peer address count as the address the proxy appended (sign-in's per-address limit); every other peer's header is
   * ignored.  Listening on loopback, it is 127.0.0.1 unless init says otherwise (a proxy on this machine; only this
   * machine can reach the server then); null: the socket's peer, always.
   */
  trusted_proxy?: string | null;
  /** the site's own relay for people's hosts (web/cloud/hostrelay), and who may use it: every account ("*"), or these
   * emails.  Absent: off.  `sagebrush-server relay on|off` changes it. */
  relay?: { accounts: "*" | string[] };
  /** the site's own store for people's hosts' folders (host-drives.ts): who may use it, its two keys (made by the first
   * `sagebrush-server drive on`), and the bytes each host's copy may take.  `on` false: off, its keys kept (without them
   * what's stored can't be reached again). */
  drives?: { on: boolean; accounts: "*" | string[]; store_key: string; admin_key: string; bytes?: number };
  /** sign-up (built-in sign-in only): whoever can reach the site can make a user account.  Absent or false: only an
   * admin makes them.  `sagebrush-server signup on|off` changes it, from the server's next start. */
  signup?: boolean;
  /** every account's limits unless the admin sets its own (JSON as core's DEFAULT_LIMITS); 5 GiB by default */
  default_limits: { storage_bytes: number; max_file_bytes: number };
  /**
   * The files origin: user content (shared files, sync's signed reads), served by its own listener on a hostname that
   * is never the site's (cookies are host-scoped, not port-scoped: two ports of one host share the site's cookies)
   */
  files_url?: string;
  listen_files?: string;
  /** the outputs' origin: the frame that notebooks' outputs are drawn in, and nothing else (outputs-listener.ts), on a
   * hostname that is neither of the other two's.  Both or neither; absent: off.  `sagebrush-server outputs on|off` changes them. */
  outputs_url?: string;
  listen_outputs?: string;
  /** how many files one address may be sent at once (files-listener.ts: 100 unless set here) */
  downloads_per_address?: number;
  /** the UTC hour the daily jobs run at or after (default 9) */
  daily_hour_utc?: number;
  /** the backup key's public half (age1…: backups are encrypted to it) and its MAC key (base64url, 32 bytes: a
   * backup's record is authenticated with it); the key file beside the data directory holds the identity and the same
   * MAC key */
  backup_recipient?: string;
  backup_mac_key?: string;
}

/**
 * The problems with a config's two origins, if any.  Each must be an origin (http or https, no credentials, path,
 * query or fragment), HTTPS unless it is a local loopback name (localhost, *.localhost, 127.0.0.1, ::1: local testing
 * only), whatever the auth mode and whatever the listen address (a TLS proxy in front listens on loopback too); and the
 * two must differ by hostname (cookies aren't port-scoped).
 */
export function originProblems(c: SiteConfig): string[] {
  if (!c.files_url || !c.listen_files) return ["this config has no files origin: add files_url and listen_files to config.json (see RUNBOOK.md)"];
  const out: string[] = [];
  const parsed: URL[] = [];
  for (const [what, raw] of [["public_url", c.public_url], ["files_url", c.files_url]] as const) {
    out.push(...originProblem(what, raw));
    try { parsed.push(new URL(raw)); } catch {}
  }
  if (parsed.length === 2 && parsed[0].hostname === parsed[1].hostname) out.push(`the site and the files origin share the hostname ${parsed[0].hostname}: they must differ by hostname (cookies aren't port-scoped), e.g. site.localhost and files.localhost`);
  if (c.outputs_url !== undefined || c.listen_outputs !== undefined) {
    if (!c.outputs_url || !c.listen_outputs) out.push("outputs_url and listen_outputs go together: both, or neither (sagebrush-server outputs on|off)");
    else {
      out.push(...outputsProblems(c.outputs_url, { public_url: c.public_url, files_url: c.files_url }));
      if (!listenAt(c.listen_outputs)) out.push("listen_outputs is HOST:PORT");
      else if ([c.listen, c.listen_files].includes(c.listen_outputs)) out.push(`listen_outputs (${c.listen_outputs}) is another listener's`);
    }
  }
  return out;
}

const GB = 2 ** 30;
const die = (msg: string): never => {
  console.error(`sagebrush-server: ${msg}`);
  process.exit(2);
};
const arg = (argv: string[], k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const paths = (dir: string) => ({
  config: join(dir, "config.json"),
  data: join(dir, "data"),
  state: join(dir, "state"),
  bucket: join(dir, "bucket"),
  control: join(dir, "control.sock"),
  initLock: join(dir, "init.lock"),
  serverLock: join(dir, "server.lock"),
});

/** The data directory, made 0700 if absent (its parent fsynced); refused if it's a symlink, not a directory, not ours,
 * or open to others */
function dataDir(raw: string | undefined): string {
  if (!raw) die("--data DIR is required");
  const dir = resolve(raw!);
  if (!existsSync(dir)) {
    mkdirSync(dir, { mode: 0o700, recursive: false });
    const fd = openSync(dirname(dir), "r");
    fsyncSync(fd);
    closeSync(fd);
  }
  const st = lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) die(`${dir} isn't a directory`);
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) die(`${dir} isn't owned by this user`);
  if ((st.mode & 0o077) !== 0) die(`${dir} is open to other users (chmod 700 it)`);
  if (restoreMarkers(dir).length) die(unfinishedMessage(dir));
  return dir;
}

/**
 * An exclusive lock held as long as the returned handle is open: SQLite's reserved lock on its own file (BEGIN
 * IMMEDIATE, nothing written), which the operating system drops if the process dies.  Null if another process holds it.
 * (Not BEGIN EXCLUSIVE: that also waits out every shared lock, and each contender holds one for a moment on its way
 * in, so two at once could both be refused, e.g. two inits, neither making the admin.  Only one can hold the reserved
 * lock, and a shared one never blocks it.  Nothing is written, so a crash leaves no journal to roll back.)
 * A held lock is tried again for up to `waitMs`: check's probe of the server lock holds it for a moment, and a serve
 * starting then, or another check's probe, must wait that out rather than take it for a running server.  A server
 * holds it for its life, so it is still refused `waitMs` later.
 */
export function takeLock(file: string, waitMs = 250): Database | null {
  const db = new Database(file, { create: true });
  db.exec("PRAGMA busy_timeout = 0");
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
      return db;
    } catch {
      if (Date.now() >= until) { db.close(); return null; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

/** check's disk-state sample: `read()` and whether a server runs, taken together, without holding the server lock
 * across the read (a slow read under it would refuse a serve starting then, and a second check would take it for a
 * running server).  `probe` takes the lock and lets it go at once: "free", "held" (a server holds it) or "absent" (no
 * lock file).  A sample is the lock probed, the record read, the lock probed again; it stands when both probes say the
 * same (no lock file before and a free lock after is a first server that started, and maybe crashed, during the read).
 * Not running with an unclean record (`unclean`), it is taken again: a server that started and stopped cleanly during
 * the read wrote "clean" since, while a crashed server's "armed" stays.  At most three samples; each its own pair.
 */
export function sampleRecord<R>(probe: () => "free" | "held" | "absent", read: () => R, unclean: (rec: R) => boolean): { rec: R; running: boolean } {
  for (let tries = 0; ; tries++) {
    const before = probe();
    const rec = read();
    const after = probe();
    const running = after === "held";
    if ((after === before && (running || !unclean(rec))) || tries >= 2) return { rec, running };
  }
}

/** config.json, written whole: a 0600 temp file, fsynced, renamed, the directory fsynced.  Its writer holds init's lock
 * from before it read the config it changes, so that no other command's change is lost. */
function writeConfig(dir: string, c: SiteConfig) {
  const p = paths(dir);
  const tmp = p.config + ".tmp";
  const fd = openSync(tmp, "w", 0o600);
  writeFileSync(fd, JSON.stringify(c, null, 2) + "\n");
  fsyncSync(fd);
  closeSync(fd);
  renameSync(tmp, p.config);
  const d = openSync(dir, "r");
  fsyncSync(d);
  closeSync(d);
}
export function readConfig(dir: string): SiteConfig {
  siteThere(dir);
  const p = paths(dir).config;
  const st = lstatSync(p);
  if ((st.mode & 0o077) !== 0) die(`${p} is readable by others (chmod 600 it)`);
  return JSON.parse(readFileSync(p, "utf8")) as SiteConfig;
}

/**
 * The backup key file (beside the data directory, never inside it): an existing one is read and kept (an init that
 * crashed after writing it resumes with the same key), a missing one made (0600, exclusively).
 */
async function ensureKeyFile(dir: string, raw: string | undefined): Promise<{ file: string; recipient: string; mac: Uint8Array }> {
  const file = resolve(raw ?? `${dir}.backup-key`);
  if (file === dir || file.startsWith(dir + "/")) die("the backup key goes outside the data directory (a backup of the directory mustn't carry the key that opens it)");
  // (an init stopped between making the file and writing it: an empty file holds no key)
  if (existsSync(file) && lstatSync(file).isFile() && lstatSync(file).size === 0) unlinkSync(file);
  if (existsSync(file)) {
    const k = await readKey(file).catch((e) => die(`${file}: ${(e as Error).message}`));
    return { file, recipient: await recipientOf(k.identity), mac: k.mac };
  }
  const k = await newKey();
  try {
    writeKeyFile(file, k);
  } catch (e) {
    die(`can't write the backup key at ${file} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}): pass --backup-key FILE, in a directory this user can write, outside the data directory`);
  }
  return { file, recipient: k.recipient, mac: k.mac };
}

/** The share database with every migration applied, built-in sign-in's included */
async function openDb(dir: string): Promise<Database> {
  const p = paths(dir);
  mkdirSync(p.data, { recursive: true, mode: 0o700 });
  const db = openDatabase(join(p.data, "share.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000");
  syncNew(join(p.data, "share.sqlite"));
  migrate(db, [{ prefix: "share", files: await migrationsOf("share") }, { prefix: "selfhost", files: await migrationsOf("selfhost") }, { prefix: "site", files: await migrationsOf("site") }]);
  return db;
}

const keyNote = (file: string) => `\nBackup key: ${file}. It decrypts this site's backups: keep a copy somewhere other than this machine and the backup bucket.`;

async function init(argv: string[]) {
  // (before anything is written: the directory, the lock, the backup key)
  if (argv.includes("--signup") && arg(argv, "auth") === "workos") die("--signup is for the built-in sign-in (with WorkOS, accounts are made there)");
  const dir = dataDir(arg(argv, "data"));
  const email = canonEmail(arg(argv, "admin-email") ?? "");
  if (!email) die("--admin-email must be an email address this site accepts (plain ASCII)");
  const lockDb = takeLock(paths(dir).initLock);
  if (!lockDb) die("another init, or a command that changes or backs up the config, is running for this directory");
  // (an existing config is kept: a crash after it was written resumes here with the same secrets; it is checked like a
  // new one before the admin is made)
  let c: SiteConfig;
  if (existsSync(paths(dir).config)) {
    c = readConfig(dir);
    const bad = originProblems(c);
    if (bad.length) die(bad.join("; "));
  }
  else {
    const auth = (arg(argv, "auth") ?? "builtin") as SiteConfig["auth"];
    if (auth !== "builtin" && auth !== "workos") die("--auth is builtin or workos");
    const key = await ensureKeyFile(dir, arg(argv, "backup-key"));
    const listen = arg(argv, "listen") ?? "127.0.0.1:8787";
    const proxy = arg(argv, "trusted-proxy") ?? (listen.startsWith("127.0.0.1:") ? "127.0.0.1" : null);
    if (proxy !== null && !isIP(proxy)) die("--trusted-proxy is one IP address (the reverse proxy's, as this server sees it)");
    c = {
      ...(argv.includes("--relay") ? { relay: { accounts: "*" as const } } : {}),
      ...(argv.includes("--signup") ? { signup: true } : {}),
      v: 1, auth, public_url: arg(argv, "public-url") ?? "http://site.localhost:8787", listen, trusted_proxy: proxy,
      files_url: arg(argv, "files-url") ?? "http://files.localhost:8788", listen_files: arg(argv, "listen-files") ?? "127.0.0.1:8788",
      session_key: randomBytes(32).toString("base64url"), control_secret: randomBytes(32).toString("base64url"), url_key: randomBytes(32).toString("base64url"),
      default_limits: { storage_bytes: 5 * GB, max_file_bytes: 95 * 2 ** 20 },
      backup_recipient: key.recipient, backup_mac_key: macKeyText(key.mac),
    };
    const bad = originProblems(c);
    if (bad.length) die(bad.join("; "));
    // (stored normalized: lowercase scheme and host, no default port)
    c = { ...c, public_url: new URL(c.public_url).origin, files_url: new URL(c.files_url!).origin };
    writeConfig(dir, c);
  }
  // (set up before, and maybe cut short right after: nothing is opened to write, and the disk-state record is left for
  // serve to decide.  Exit 3, for a script that runs init again: this address is an admin's already)
  if (setUp(dir, email)) {
    if (c.auth === "workos") return console.log(`Already set up; ${email} is invited as the admin (WorkOS).`);
    console.error(`sagebrush-server: this site is already set up, and ${email} is an admin of it. For a new one-time password, run: sagebrush-server admin reset ${email}`);
    process.exit(3);
  }
  if (setUp(dir)) die("this site is already set up, with another admin. To get a new one-time password for an admin, run: sagebrush-server admin reset EMAIL");
  // (recorded as being written to before the first database is: whatever keeps the record from being made stops init here,
  // while it can still be run again; "clean" at the end, when they are closed)
  siteBegun(paths(dir).state);
  const db = await openDb(dir);
  if (c.auth === "builtin") {
    const otp = makeOtp();
    // (offline, once: init holds its lock and no server runs, so the process's scrypt gate is free; busy can't happen,
    // and if it did nothing would be made)
    const v = await makeVerifier(normalizeOtp(otp));
    if (!v) die("couldn't make the password's verifier: try again");
    if (!bootstrap(db, email, v)) die("this site is already set up");
    console.log(`Site set up in ${dir}.\nAdmin: ${email}\nOne-time password (shown only now): ${otp}\nStart the server with: sagebrush-server serve --data ${dir}\nThen sign in at ${c.public_url}/auth/login and choose a password.${keyNote(resolve(arg(argv, "backup-key") ?? `${dir}.backup-key`))}`);
  } else {
    if (!bootstrap(db, email, null)) die("this site is already set up");
    console.log(`Site set up in ${dir}.\nAdmin: ${email}, invited: the first WorkOS sign-in with that verified address becomes the admin.${keyNote(resolve(arg(argv, "backup-key") ?? `${dir}.backup-key`))}`);
  }
  db.close();
  // (the disk-state record, "clean", and the reserve a full disk gives back: disk-gate.ts)
  freshSite(paths(dir).state);
  lockDb.close();
}

async function admin(argv: string[]) {
  const dir = dataDir(arg(argv, "data"));
  const c = readConfig(dir);
  const rest = argv.filter((x, i) => !x.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")));
  const [op, email, id] = rest;
  if (op === "relay-token") {
    const wrong = relayProblem(c.relay);
    if (wrong) die(wrong);
    // (before the token is made: it is shown once, with the relay's address)
    const badOrigin = originProblems(c);
    if (badOrigin.length) die(badOrigin.join("; "));
    if (!c.relay) die("the relay is off: turn it on first (sagebrush-server relay --data DIR on)");
    if (c.relay!.accounts !== "*" && !c.relay!.accounts.includes(canonEmail(email ?? "") ?? "")) die("the relay isn't on for that account (sagebrush-server relay --data DIR on --accounts ...)");
  }
  const cmd: ControlRequest = { op, email, role: argv.includes("--admin") ? "admin" : "user", storage: Number(arg(argv, "storage")), max_file: Number(arg(argv, "max-file")), label: arg(argv, "label"), id, confirm: arg(argv, "confirm") };
  const lockDb = takeLock(paths(dir).serverLock);
  let answer;
  if (lockDb) {
    // (the server isn't running: offline, on the database itself; no socket can exist to revoke.  Only on a site whose
    // disk-state record is "clean", and through a disk gate of its own, as the server would)
    const rec = readRecord(paths(dir).state);
    if (rec?.state !== "clean") die(`this site's disk-state record isn't "clean" (${rec ? rec.state : "none"}): start the server first, which checks it (RUNBOOK.md, "After a disk error")`);
    const g = new DiskGate(paths(dir).state);
    setGate(g);
    // (a disk error: recorded, and the process ends by SIGKILL, holding every database as it is; anything else closes
    // cleanly, the record then "clean" again)
    try {
      const db = await openDb(dir);
      answer = await runCommand(db, async () => {}, cmd, c.auth);
      db.close();
    } catch (e) {
      if (g.poisoned) g.kill(`admin stopped after a disk error: ${g.reason}`);
      g.closeAll();
      throw e;
    }
    g.closeAll();
    setGate(null);
    lockDb.close();
  } else {
    const ask = async (c2: unknown = cmd) => (await fetch("http://localhost/", { unix: paths(dir).control, method: "POST", headers: { authorization: `Bearer ${c.control_secret}`, "content-type": "application/json" }, body: JSON.stringify(c2) } as RequestInit)).json();
    answer = await ask();
    // (a deletion goes on in the server; asked again until it's done, for three minutes at most: what was synced goes in
    // steps half a minute apart)
    if (answer.deleted?.done === false) console.log("Deleting.  This can take a minute or two.");
    const begun = answer.deleted?.done === false;
    for (const until = Date.now() + 180_000; answer.deleted?.done === false && Date.now() < until; ) answer = await ask();
    // (the server's own job may have ended it between two questions: the account is then no longer there)
    if (begun && !answer.ok) {
      const l = await ask({ op: "list" });
      if (l.accounts && !l.accounts.some((a: { email: string }) => a.email === canonEmail(email))) answer = { ok: true, deleted: { done: true } };
    }
  }
  if (!answer.ok) die(answer.error);
  if (answer.accounts) for (const a of answer.accounts) console.log(`${a.email}\t${a.role}\t${a.status}${a.must_change ? "\t(password to set)" : ""}`);
  if (answer.otp) console.log(`One-time password for ${email} (shown only now): ${answer.otp}`);
  if (answer.relay_tokens) for (const t of answer.relay_tokens) console.log(`${t.id}\t${t.label}\t${t.revoked ? "revoked" : t.last_used ? `last used ${new Date(t.last_used * 1000).toISOString()}` : "not used yet"}`);
  if (answer.relay_token) console.log(`Relay token for ${email} (shown only now): ${answer.relay_token}\nIt lets one host register as that account's: the first that uses it.  On the host, put it in SB_RELAY_TOKEN and start the host with:\n  --relay ${relayAt(c)} --site ${originOf(c)}`);
  if (answer.holds) {
    const h = answer.holds, n = (k: number, what: string) => `${k} ${what}${k === 1 ? "" : "s"}`;
    console.log(`${email} holds, on this site:
  synced by an earlier release: ${n(h.synced_files, "data file")} (${h.synced_bytes} bytes)${h.synced_total === null ? "; its notebooks couldn't be counted" : `; with notebooks and boards ${h.synced_total} bytes in all, as storage is counted`}
  shared: ${n(h.shares, "share")}, ${n(h.shared_files, "stored file")} (${h.shared_bytes} bytes); their links stop working
  saved by its hosts, encrypted: ${n(h.host_folders, "folder")} (${h.host_bytes === null ? "their size isn't known now" : `${h.host_bytes} bytes`})
  ${n(h.remotes, "connected computer")}, ${n(h.relay_tokens, "relay token")}, ${n(h.sessions, "session")}
Nothing was deleted.  To delete the account and all of this, for good, run the same command with: --confirm ${email}
Backups made before keep their copy.`);
    return;
  }
  if (answer.deleted) {
    if (!answer.deleted.done) die(`not finished: ${email} is disabled, and this is still there: ${answer.deleted.left.join("; ")}.  The server goes on by itself once a day; to go on sooner, run the same command again in five minutes`);
    console.log(`Deleted: ${email}, and everything this site held for it.  Backups made before keep their copy.`);
    return;
  }
  if (!answer.accounts && !answer.otp && !answer.relay_tokens && !answer.relay_token) console.log("Done.");
}

/** The installed release's shared files: --share, or share/ beside the binary's bin/ (the artifact's layout) */
function shareDir(argv: string[]): string {
  const given = arg(argv, "share") ?? process.env.SAGEBRUSH_SHARE;
  const dir = resolve(given ?? join(dirname(process.execPath), "..", "share"));
  if (!existsSync(join(dir, "site-manifest.json"))) die(`no site files at ${dir} (site-manifest.json): run the installed binary, or pass --share DIR`);
  return dir;
}

async function serve(argv: string[]) {
  const dir = dataDir(arg(argv, "data"));
  const c = readConfig(dir);
  const p = paths(dir);
  const bad = originProblems(c);
  const relayBad = relayProblem(c.relay);
  if (relayBad) bad.push(relayBad);
  const drivesBad = drivesProblem(c.drives);
  if (drivesBad) bad.push(drivesBad);
  const downloadsBad = downloadsProblem(c.downloads_per_address);
  if (downloadsBad) bad.push(downloadsBad);
  if (bad.length) die(bad.join("; "));
  const share = shareDir(argv);
  const lockDb = takeLock(p.serverLock);
  if (!lockDb) die("the server is already running for this directory");
  // (this process holds the server lock, so no other server is listening on the control socket: one left at its path
  // is a killed server's (SIGKILL, docker rm -f, a crash, a power cut) and is removed; anything else there is refused)
  const left = (() => { try { return lstatSync(p.control); } catch { return null; } })();
  if (left && !left.isSocket()) die(`${p.control} is in the way: it isn't a socket (remove it)`);
  if (left) {
    try {
      unlinkSync(p.control);
    } catch (e) {
      die(`${p.control}, left by a server that was killed, can't be removed: ${(e as Error).message}`);
    }
  }
  // (before any database is opened: a write whose outcome on disk is unknown is decided by comparing the disk with the
  // cache, or by a reboot, and then a check.  This process holds the server lock: no other server is writing)
  const rec = recovery(p.state, [p.data, p.state], [p.bucket], () => integrityChild(dir), (armed) => compareChild(dir, armed));
  if (!rec.ok) die(rec.message);
  if (rec.note) console.log(`Disk state: ${rec.note}.`);
  if (!setUp(dir)) die(UNFINISHED);
  const g = new DiskGate(p.state);
  setGate(g);
  keepStopped(g);
  // (a start that fails for any reason but the disk's leaves nothing undecided: every database is closed, the record
  // "clean", so the next start needs no reboot)
  const fail = (why: string): never => {
    if (!g.poisoned) g.closeAll();
    return die(why);
  };
  // (a stop is heard from here on, before the first write arms the record: a signal while the site is still starting, or
  // just as it says that it serves, also leaves the record "clean".  Before this, in the comparison and the check above,
  // it ends the process as it is, with the record as it was)
  let site: Awaited<ReturnType<typeof import("./sync-server.ts").startSyncServer>> | undefined, outputs: ReturnType<typeof listenOutputs> | undefined, ctl: { stop(closeActive?: boolean): unknown } | undefined;
  const stop = () => {
    // (after a disk error nothing is committed, closed or checkpointed: the process ends as it is)
    if (g.poisoned) return g.kill(`a shutdown after a disk error: ${g.reason}`);
    site?.daily?.stop();
    ctl?.stop(true);
    site?.server.stop(true);
    site?.filesServer?.stop(true);
    outputs?.stop(true);
    // (every pending group commit committed and every database closed, its errors seen; then the record is "clean".  With
    // the site not up yet, nobody has been told of a commit: what is open is closed, as after a start that fails)
    site?.runtime.closeAll();
    g.closeAll();
    lockDb.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    await serveSite();
  } catch (e) {
    // (a disk error while starting: no unwinding to an exit, which would close and checkpoint what the gate holds)
    if (g.poisoned) g.kill(`the server couldn't start after a disk error: ${g.reason}`);
    fail(`the server couldn't start: ${(e as Error).message}`);
  }
  async function serveSite() {
    const [host, portS] = c.listen.split(/:(?=\d+$)/);
    const [fhost, fportS] = c.listen_files!.split(/:(?=\d+$)/);
    const pub = new URL(c.public_url);
    const { startSyncServer } = await import("./sync-server.ts");
    const { PortableDiskBucket } = await import("./r2-disk.ts");
    const { PortableAssets } = await import("./assets.ts");
    mkdirSync(p.state, { recursive: true, mode: 0o700 });
    // (the engines, read-only: a write is refused, never made.  With --previous (the release installed before this one:
    // its install directory), its engines too, after this release's own, until the next upgrade: a tab still running the
    // old release keeps working until it reloads)
    const disks = [new PortableDiskBucket(join(share, "engines"), { readonly: true })];
    const previous = arg(argv, "previous");
    if (previous) {
      const prev = join(resolve(previous), "share", "engines");
      if (!existsSync(join(prev, "index.sqlite"))) fail(`--previous ${previous}: no share/engines there`);
      disks.push(new PortableDiskBucket(prev, { readonly: true }));
    }
    const engines = new Proxy(disks[0], {
      get(t, k) {
        if (k === "put" || k === "delete") return async () => { throw new Error("the engines are read-only"); };
        if (k === "get" || k === "head") return async (key: string, ...rest: unknown[]) => {
          for (const d of disks) {
            const o = await (d as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[k as string](key, ...rest);
            if (o) return o;
          }
          return null;
        };
        const v = (t as unknown as Record<string | symbol, unknown>)[k];
        return typeof v === "function" ? (v as Function).bind(t) : v;
      },
    });
    const assets = new PortableAssets(join(share, "site"), JSON.parse(readFileSync(join(share, "site-manifest.json"), "utf8")));
    const lost = storeLost(join(p.data, "share.sqlite"), p.bucket);
    if (lost) throw new Error(`${lost}. Restore the site from a backup (RUNBOOK.md)`);
    // (first: if its port can't be had, nothing else has been started)
    if (c.outputs_url) outputs = listenOutputs({ ...listenAt(c.listen_outputs!)!, url: c.outputs_url, site: pub.origin });
    const s = await startSyncServer({
      dataDir: p.data, stateDir: p.state, bucket: new PortableDiskBucket(p.bucket), hostname: host, port: Number(portS),
      auth: c.auth === "builtin" ? { mode: "builtin", origin: pub.origin, signup: c.signup === true } : undefined,
      site: { origin: pub.origin, filesOrigin: new URL(c.files_url!).origin, assets, engines, filesHostname: fhost, filesPort: Number(fportS), downloadsPerAddress: c.downloads_per_address, dailyHourUtc: c.daily_hour_utc ?? 9 },
      vars: { SESSION_KEY: c.session_key, DEFAULT_LIMITS: JSON.stringify(c.default_limits), SYNC_PLAN: JSON.stringify({ ...c.default_limits, sync: { enabled: true, version_bytes: 10 * 2 ** 20, read_bytes_per_day: 10 * GB } }), AUTH_PROVIDER: "local" },
      trustedProxy: c.trusted_proxy ?? undefined,
      // (nobody's files are synced on a self-hosted site: they would be readable on its server.  What an earlier release
      // synced stays stored: SYNC_PLAN keeps sync on, as an account that reads a plan without it takes its membership as
      // ended, and is read-only from then on)
      sync: false,
      relay: c.relay,
      drives: c.drives && { ...c.drives, off: !c.drives.on },
    });
    site = s;
    const { controlHandler } = await import("./auth/control.ts");
    ctl = Bun.serve({ unix: p.control, fetch: controlHandler(s.d1.db, s.revoke, c.control_secret, c.auth, s.relay, s.del) });
    (await import("node:fs")).chmodSync(p.control, 0o600);
    console.log(`Serving ${c.public_url} (listening on ${c.listen}), files at ${c.files_url} (on ${c.listen_files}).${c.outputs_url ? ` Outputs' frame at ${c.outputs_url} (on ${c.listen_outputs}).` : ""}${c.relay ? ` The relay is on, for ${relayFor(c.relay)}.` : ""}${s.locked.length ? ` ${s.locked.length} account(s) left locked by an unfinished change: run the same admin command again.` : ""}`);
  }
}

/** The installed download's provenance (its MANIFEST.json, as assemble.ts writes it), or nulls from a source checkout */
function installed(): { assets?: { n: number; cloud: string; core: string; engine?: string }; server?: { cloud: string; core: string } } {
  const share = resolve(process.env.SAGEBRUSH_SHARE ?? join(dirname(process.execPath), "..", "share"));
  try {
    return JSON.parse(readFileSync(join(share, "..", "MANIFEST.json"), "utf8"));
  } catch {
    return {};
  }
}

/** The backup's locks: the server stopped (its lock free) and nothing changing the config (init's lock); held until the
 * process ends */
function coldLocks(dir: string): Database[] {
  siteThere(dir);
  const server = takeLock(paths(dir).serverLock);
  if (!server) die("the server is running for this directory: stop it first (a backup is a cold copy)");
  const initL = takeLock(paths(dir).initLock);
  if (!initL) die("an init, or another command that changes or backs up the config, is running for this directory");
  return [server!, initL!];
}

async function backup(argv: string[]) {
  const dir = dataDir(arg(argv, "data"));
  const c = readConfig(dir);
  const to = arg(argv, "to");
  if (!to) die("--to DEST is required (a directory, or s3://BUCKET[/PREFIX])");
  if (!c.backup_recipient || !c.backup_mac_key) die("this site has no backup key yet: run sagebrush-server backup-key --data DIR --out FILE");
  const { openStore } = await import("./backup/store.ts");
  const { runBackup } = await import("./backup/backup.ts");
  try {
    const store = openStore(to!, { endpoint: arg(argv, "s3-endpoint"), loopbackDrill: argv.includes("--loopback-drill") });
    if (!store.where.startsWith("s3://") && (resolve(to!) === dir || resolve(to!).startsWith(dir + "/"))) die("--to is inside the data directory");
    await selfTest();
    const locks = coldLocks(dir);
    const m = installed();
    // (the checkpoints write: through a disk gate of its own, as the server would.  A disk error is recorded and ends
    // the process by SIGKILL; anything else closes cleanly)
    const g = new DiskGate(paths(dir).state);
    setGate(g);
    let r;
    try {
      r = await runBackup(dir, { recipient: c.backup_recipient!, macKey: macKeyFrom(c.backup_mac_key!), store, source: { assets_n: m.assets?.n ?? null, cloud: m.server?.cloud ?? null, core: m.server?.core ?? null } });
    } catch (e) {
      if (g.poisoned) g.kill(`the backup stopped after a disk error: ${g.reason}`);
      g.closeAll();
      throw e;
    }
    g.closeAll();
    setGate(null);
    for (const l of locks) l.close();
    console.log(`${store.drill ? "DRILL (http on this machine, not a backup to rely on): " : ""}Backed up ${dir}: ${r.files} files (${r.databases} databases), ${r.record.bytes} bytes encrypted, to ${store.where} as ${r.record.id}.`);
    if (r.without) console.error(`WARNING: the site has lost ${r.without} file(s), or parts of them, and this backup is without them too. Run check, and see RUNBOOK.md, section 12.`);
  } catch (e) {
    if (e instanceof BackupError || (e as Error).name === "S3Error" || /^(E[A-Z0-9]+|SQLITE_\w+)$/.test((e as NodeJS.ErrnoException).code ?? "")) die((e as Error).message);
    throw e;
  }
}

async function restore(argv: string[]) {
  const from = arg(argv, "from"), into = arg(argv, "into"), keyAt = arg(argv, "key"), id = arg(argv, "id");
  if (!from || !into || !keyAt) die("restore needs --from DEST, --into DIR (new, or empty) and --key FILE (or --key - for stdin)");
  if (!id === !argv.includes("--latest")) die("restore needs exactly one of --id ID and --latest");
  const { openStore } = await import("./backup/store.ts");
  const { runRestore } = await import("./backup/restore.ts");
  try {
    const store = openStore(from!, { endpoint: arg(argv, "s3-endpoint"), loopbackDrill: argv.includes("--loopback-drill") });
    await selfTest();
    const key = await readKey(keyAt!).catch((e) => {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") die(`the key at ${keyAt} can't be read by this user (${code}): pass it on standard input instead, with --key -`);
      throw e;
    });
    const known = new Set<string>();
    for (const l of ["share", "selfhost", "site"] as const) for (const m of await migrationsOf(l)) known.add(`${l}/${m.name}`);
    const r = await runRestore({ store, id: id ?? null, into: into!, key, knownMigrations: known });
    console.log(`${r.record.drill ? "DRILL backup: " : ""}Restored ${r.record.id} (made ${r.record.created}) into ${resolve(into!)}: ${r.files} files.\nEvery session and pending sign-in was ended (${r.sessionsEnded}), every account's generation advanced, and the site's session, control and file-link signing keys replaced: everyone, ${r.accounts} account(s), signs in again, and signed file links from before no longer work.\nStart it with: sagebrush-server serve --data ${resolve(into!)}`);
  } catch (e) {
    if (e instanceof BackupError || (e as Error).name === "S3Error" || /^E[A-Z0-9]+$/.test((e as NodeJS.ErrnoException).code ?? "")) die((e as Error).message);
    throw e;
  }
}

/**
 * serve's check before a site whose last server was killed is served again, in a process of its own: every database's
 * integrity_check and the bucket's files; with --compare AT,UPTIME, the files compared with the disk instead (disk-compare.ts).
 * Progress goes to stderr, the answer to stdout's last line.
 */
async function integrity(argv: string[]) {
  const raw = arg(argv, "data");
  if (!raw) die("--data DIR is required");
  const p = paths(resolve(raw!));
  const say = (line: string) => console.error(line);
  const at = arg(argv, "compare");
  if (at !== undefined) {
    const [when, up] = at.split(",");
    const r = compareWithDisk(filesToCompare([p.data, p.state], [p.bucket], compareSince({ at: when, up: up ? Number(up) : undefined })), say);
    console.log(JSON.stringify(r));
    process.exit(0);
  }
  const problems = integrityCheck([p.data, p.state], [p.bucket], say);
  console.log(JSON.stringify({ problems }));
  process.exit(problems.length ? 1 : 0);
}

/** `integrity` as a child process (this same binary, or this script from source), its progress in this one's stderr */
function integrityRun(dir: string, more: string[] = []) {
  const self = import.meta.path.startsWith("/$bunfs/") ? [process.execPath] : [process.execPath, import.meta.path];
  return spawnSync(self[0], [...self.slice(1), "integrity", "--data", dir, ...more], { encoding: "utf8", env: process.env, stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 });
}

function compareChild(dir: string, armed: Armed): Compared {
  console.log("This site's server was killed while it was writing.  Comparing its files with the disk, then checking every database; a large site takes minutes.");
  const r = integrityRun(dir, ["--compare", `${armed.at},${armed.up ?? ""}`]);
  try {
    const c = JSON.parse(r.stdout.trim().split("\n").at(-1) ?? "") as Compared;
    if (r.status === 0 && Array.isArray(c.lost) && (c.cannot === null || typeof c.cannot === "string")) return c;
  } catch {}
  return { lost: [], cannot: `the comparison itself failed (${r.signal ?? `exit ${r.status}`})`, files: 0, bytes: 0 };
}

function integrityChild(dir: string): string[] {
  const r = integrityRun(dir);
  try {
    return (JSON.parse(r.stdout.trim().split("\n").at(-1) ?? "") as { problems: string[] }).problems;
  } catch {
    return [`the check itself failed (${r.signal ?? `exit ${r.status}`}): ${(r.stdout ?? "").trim().slice(0, 500)}`];
  }
}

/** A new backup key for a site: the key file written (exclusively), then the config's half.  Backups made before
 * need the old key file. */
async function backupKey(argv: string[]) {
  const dir = dataDir(arg(argv, "data"));
  const out = arg(argv, "out");
  if (!out) die("--out FILE is required (outside the data directory)");
  const file = resolve(out!);
  if (file === dir || file.startsWith(dir + "/")) die("the backup key goes outside the data directory");
  if (existsSync(file)) die(`${file} exists: choose a new file (a key file is never replaced)`);
  const locks = coldLocks(dir);
  const c = readConfig(dir);
  const k = await newKey();
  writeKeyFile(file, k);
  writeConfig(dir, { ...c, backup_recipient: k.recipient, backup_mac_key: macKeyText(k.mac) });
  for (const l of locks) l.close();
  console.log(`A new backup key: ${file}. Backups from now on need it${c.backup_recipient ? "; those made before need the previous key file" : ""}. Keep a copy somewhere other than this machine and the backup bucket.`);
}

/** The one deliberate step after files were lost for good: serve never takes it by itself */
async function forget(argv: string[]) {
  const dir = dataDir(arg(argv, "data")), given = arg(argv, "count"), p = paths(dir), shareDb = join(p.data, "share.sqlite");
  const { forgetFiles, lostFiles } = await import("./store-forget.ts");
  const locks = coldLocks(dir);
  const markers = restoreMarkers(dir);
  if (markers.length) die(unfinishedMessage(dir));
  const rec = readRecord(p.state);
  if (rec?.state !== "clean") die(`this site's disk-state record isn't "clean" (${rec?.state ?? "none"}): start the server first, which checks it (RUNBOOK.md, "After a disk error")`);
  if (!setUp(dir)) die(UNFINISHED);
  let lost: ReturnType<typeof lostFiles>, synced: number;
  try {
    lost = lostFiles(shareDb, p.bucket);
    synced = syncedCounts(shareDb, p.bucket).gone;
  } catch (e) {
    return die(`the site's files can't be looked at, so nobody can say what is gone: ${(e as Error).message}. Nothing was changed`);
  }
  if (typeof lost === "string") return die(lost);
  const kept = lost.kept.length ? `  ${lost.kept.length} version(s) of shares have lost their list of files, but not the files: they are left as they are, their links don't work, and check goes on counting their lists as missing until their owners delete those shares.` : "";
  const cut = lost.cut.length ? `\n${lost.cut.length} more file(s) are there with another size than they were stored with, and are left as they are. To go on without them for good, move them to a folder outside the site's directory and run this again:\n${lost.cut.map((f) => `  ${f}`).join("\n")}` : "";
  const old = synced ? `\n${synced} file(s) that people synced on an earlier release aren't where the site's index says. They stay listed, in their accounts' own databases, until those accounts are deleted.` : "";
  if (!lost.count) return console.log(`${lost.kept.length || synced ? "Nothing more can be taken out of the site's lists." : "No file is missing: nothing to do."}${kept}${cut}${old}`);
  const what = `${lost.count} file(s) of this site are gone (looked for in ${p.bucket})`;
  if (given === undefined) return die(`${what}.${kept}${cut}${old}\nIf they are on a disk that isn't mounted, or in a backup, stop here: mount it, or restore the backup.\nTo go on without them for good, run the same command with --count ${lost.count}`);
  if (given !== String(lost.count)) die(`${what}, not ${given}: nothing was changed`);
  const g = new DiskGate(p.state);
  setGate(g);
  let copies: string[];
  try {
    copies = forgetFiles(shareDb, p.bucket, lost, new Date().toISOString().replace(/[-:.]/g, ""));
  } catch (e) {
    if (g.poisoned) g.kill(`stopped after a disk error: ${g.reason}`);
    g.closeAll();
    return die(`${(e as Error).message}: run it again`);
  }
  g.closeAll();
  setGate(null);
  for (const l of locks) l.close();
  console.log(`The site no longer lists ${lost.count} file(s) that are gone. No file was removed.${kept}${cut}${old}\nAs it was before: ${copies.join(", ")}. Delete ${copies.length > 1 ? "these copies" : "this copy"} when all is well: people deleted later are still in it.`);
}

/**
 * Changes nothing (it writes and removes a small file in each data directory, to see whether the disk can be compared):
 * one line per finding, exit 1 if any fails.  The directory's and config's permissions, the two origins
 * (hostnames differ, HTTPS beyond loopback), the trusted proxy, the migrations recorded, drift (an active account core
 * has disabled), the installed files against the release's MANIFEST.json, and the daily jobs' last attempt and success.
 */
async function check(argv: string[]) {
  let failed = 0;
  const say = (good: boolean, what: string) => {
    if (!good) failed++;
    console.log(`${good ? "ok  " : "FAIL"} ${what}`);
  };
  const raw = arg(argv, "data");
  if (!raw) die("--data DIR is required");
  const dir = resolve(raw!);
  const markers = restoreMarkers(dir);
  say(markers.length === 0, markers.length ? unfinishedMessage(dir) : "no unfinished restore");
  // ("armed" is a running server's normal state; stopped, the record must say "clean".  Otherwise no database is opened
  // below: what reached the disk is unknown until serve has compared and checked it, or a reboot)
  let diskGood = false;
  {
    // (the record and whether a server runs, taken together: sampleRecord, the lock never held across the read)
    const lockFile = paths(dir).serverLock;
    const probe = () => {
      if (!existsSync(lockFile)) return "absent";
      const l = takeLock(lockFile);
      l?.close();
      return l ? "free" : "held";
    };
    const { rec, running } = sampleRecord(probe, () => readRecord(paths(dir).state), (r) => r?.state !== "clean");
    const good = rec?.state === "clean" || (running && rec?.state === "armed");
    diskGood = good;
    say(good, good ? `the disk-state record: ${rec!.state}${running ? " (the server is running)" : ""}` : `the disk-state record: ${rec ? `${rec.state} since ${rec.at}${rec.reason ? `: ${rec.reason}` : ""}` : "missing or unreadable"} (serve compares and checks everything when it starts, or says why it can't: RUNBOOK.md, "After a disk error")`);
    // (whether a kill while writing needs a reboot here: the small file serve would write first, in the same folders)
    const p = paths(dir);
    if (good) {
      const bad = tryRoots([p.data, p.state, p.bucket], {}, undefined, true);
      // (an error of the disk's own isn't a note: serve would record it, and stop)
      if (bad && "lost" in bad) say(false, `the disk: ${bad.lost}: fix it, then reboot (RUNBOOK.md, "After a disk error")`);
      else if (bad?.disk) say(false, `the disk takes no writes: ${bad.cannot} (RUNBOOK.md, "After a disk error")`);
      else console.log(bad === null ? "note this disk can be compared: a server killed while writing starts again by itself" : `note this disk can't be compared (${bad.cannot}): a server killed while writing starts again only after a reboot`);
    }
  }
  const st = existsSync(dir) ? lstatSync(dir) : null;
  say(!!st && st.isDirectory() && !st.isSymbolicLink() && (st.mode & 0o077) === 0 && (typeof process.getuid !== "function" || st.uid === process.getuid()), `the data directory ${dir}: ours, a real directory, 0700`);
  const cst = existsSync(paths(dir).config) ? lstatSync(paths(dir).config) : null;
  say(!!cst && (cst.mode & 0o077) === 0, "config.json: present and 0600");
  if (!cst) return process.exit(1);
  const c = JSON.parse(readFileSync(paths(dir).config, "utf8")) as SiteConfig;
  const bad = originProblems(c);
  say(bad.length === 0, bad.length ? bad.join("; ") : `the site at ${c.public_url}, the files origin at ${c.files_url}: different hostnames`);
  if (c.files_url && c.public_url) {
    const ph = new URL(c.public_url).hostname, fh = new URL(c.files_url).hostname;
    const reg = (h: string) => h.split(".").slice(-2).join(".");
    console.log(`note the files hostname is ${reg(ph) === reg(fh) ? "on the same registrable domain as the site (same-site: the site's Origin checks are what protect it; RUNBOOK.md explains)" : "on its own registrable domain (cross-site)"}`);
  }
  if (bad.length === 0 && c.outputs_url) console.log(`note notebooks' outputs have a hostname of their own: ${c.outputs_url} (on ${c.listen_outputs})`);
  say(c.trusted_proxy == null || isIP(c.trusted_proxy) !== 0, `the trusted proxy: ${c.trusted_proxy ?? "none (the socket's peer)"}`);
  const relayBad = relayProblem(c.relay);
  const downloadsBad = downloadsProblem(c.downloads_per_address);
  if (downloadsBad) say(false, downloadsBad);
  const drivesBad = drivesProblem(c.drives);
  if (drivesBad) say(false, drivesBad);
  else console.log(c.drives?.on ? `note hosts' folders can be saved here, for ${relayFor(c.drives)}` : "note hosts' folders can't be saved here (sagebrush-server drive on)");
  if (relayBad) say(false, relayBad);
  else console.log(c.relay ? `note the relay for people's hosts is on, for ${relayFor(c.relay)}` : "note the relay for people's hosts is off");
  console.log(c.backup_recipient ? `note backups are encrypted to ${c.backup_recipient.slice(0, 12)}…; its key file isn't checked here (keep it off this machine too)` : "note no backup key: run sagebrush-server backup-key before the first backup");
  const dbFile = join(paths(dir).data, "share.sqlite"), store = paths(dir).bucket;
  try {
    const lost = diskGood ? storeLost(dbFile, store) : indexLost(store, false);
    if (lost) say(false, `${lost}: restore the site from a backup, or see RUNBOOK.md, section 12`);
    if (diskGood) {
      const n = storeCounts(dbFile, store);
      // (one that is there, but not whole: the next line says so)
      if (n.missing || (!lost && !n.notWhole)) say(n.missing === 0, n.missing ? `${n.missing} of the ${n.listed} files the site's database lists aren't in ${store}: restore the site from a backup, or see RUNBOOK.md, section 12` : `every file the site's database lists is in its store (${n.listed})`);
      if (!lost || n.damaged) say(n.damaged === 0, n.damaged ? `${n.damaged} of the ${n.indexed} files in ${store} are missing or have another size than they were stored with: restore the site from a backup, or see RUNBOOK.md, section 12` : `every file in its store has its size (${n.indexed})`);
      // (it can fail by itself, on one account's database: the rest is said all the same)
      let s = { listed: 0, gone: 0, notWhole: 0 }, of = "";
      try {
        const c = syncedCounts(dbFile, store);
        s = c;
        if (c.gone) of = `: ${whose(dbFile, c.of)}`;
        // (with nothing in the store that could be them they are gone for good, and must not hold up an upgrade)
        if (s.gone && n.unnamed) say(false, `${s.gone} of the ${s.listed} files that people synced on an earlier release aren't where the index of ${store} says, and it has files that the index doesn't name: they may be the same ones${of}. See RUNBOOK.md, section 12`);
        else if (s.gone) console.log(`note ${s.gone} of the ${s.listed} files that people synced on an earlier release are gone from ${store}: only a backup can have them${of} (RUNBOOK.md, section 12)`);
        // (one that is there with another size: said above, with the rest of the store)
        else if (s.listed && !s.notWhole) say(true, `every file that people synced on an earlier release is in its store (${s.listed})`);
      } catch (e) {
        say(false, `what people synced on an earlier release can't be compared with ${store}: ${(e as Error).message}`);
      }
      if (n.unnamed) console.log(`note ${n.unnamed} file(s) in ${join(store, "data")} that its index doesn't name (${n.missing + n.damaged + s.gone ? "its index may be older than they are: RUNBOOK.md, section 12, before anything else" : "an upload or a deletion that was cut short leaves such files; the next deletion of an account removes them"})`);
      const older = databaseOlder(dbFile, store);
      if (older) console.log(`note ${older} If you have the right share.sqlite, stop the server and put it back, with its -wal if there is one (RUNBOOK.md, section 12)`);
      const held = sweepHeld(dbFile, store) ?? (older ? OLDER : null), owed = sweepOwed(dbFile);
      if (held) console.log(`note while ${held}, the site removes none of the files that its index doesn't name${owed ? `. A cleanup has waited for this since ${owed}` : ""}. It ends when ${held === OLDER ? "the right share.sqlite is back" : "the right index is back, the files are taken out of the site's lists, or the accounts that synced them are deleted"} (RUNBOOK.md, section 12)`);
      else if (owed) console.log(`note files that the index doesn't name have waited since ${owed} to be removed, and nothing holds that back any more: the server does it at its next start, or with its daily jobs`);
    }
  } catch (e) {
    say(false, `${store}: ${(e as Error).message}`);
  }
  if (!diskGood) console.log("note the databases weren't read: the disk-state record isn't clean (above). If this site's init was cut short, run the same init again");
  // (an init cut short can leave any of the tables out: nothing more of the database is read then)
  else if (!setUp(dir)) say(false, UNFINISHED);
  else {
    say(true, "init finished: the first admin was made");
    const db = openToRead(dbFile);
    const names = new Set((db.query("SELECT name FROM portable_migrations").all() as { name: string }[]).map((r) => r.name));
    const want: string[] = [];
    for (const l of ["share", "selfhost", "site"] as const) for (const m of await migrationsOf(l)) want.push(`${l}/${m.name}`);
    const missing = want.filter((n) => !names.has(n));
    // (after an upgrade, the new release's migrations aren't applied yet: serve applies them, so that is INFO; a recorded
    // migration this release doesn't know (a newer release's database, or a corrupt one) fails)
    const known = new Set(want);
    const unknown = [...names].filter((n) => !known.has(n));
    say(unknown.length === 0, unknown.length ? `the database records migrations this release doesn't know (a newer release's, or a corrupt record): ${unknown.join(", ")}` : `every recorded migration is one this release knows`);
    if (missing.length) console.log(`INFO ${missing.length} migration(s) will be applied by serve: ${missing.join(", ")}`);
    else console.log(`ok   every migration recorded (${want.length})`);
    const drift = db.query("SELECT x.email_canon FROM selfhost_accounts x JOIN accounts a ON a.account_id = x.account_id WHERE x.status = 'active' AND a.disabled IS NOT NULL").all() as { email_canon: string }[];
    say(drift.length === 0, drift.length ? `drift: active here but disabled in core (serve refuses until repaired): ${drift.map((d) => d.email_canon).join(", ")}` : "no drift between sign-in and core");
    const restored = db.query("SELECT 1 FROM sqlite_master WHERE name = 'selfhost_audit'").get() ? (db.query("SELECT at, target FROM selfhost_audit WHERE action = 'restore' ORDER BY id DESC LIMIT 1").get() as { at: number; target: string } | null) : null;
    if (restored) console.log(`note restored from backup ${restored.target} at ${new Date(restored.at * 1000).toISOString()}`);
    const job = names.has("site/0001_selfhost_jobs.sql") ? (db.query("SELECT * FROM selfhost_jobs WHERE job = 'site'").get() as Record<string, unknown> | null) : null;
    const t = (v: unknown) => (typeof v === "number" ? new Date(v * 1000).toISOString() : "never");
    console.log(`note daily jobs: last attempt ${job?.last_attempt_day || "never"} (${t(job?.last_attempt_at)}), last success ${t(job?.last_success_at)}${job?.last_error ? `, last error: ${job.last_error}` : ""}`);
    db.close();
  }
  const share = resolve(arg(argv, "share") ?? process.env.SAGEBRUSH_SHARE ?? join(dirname(process.execPath), "..", "share"));
  const manifestFile = join(share, "..", "MANIFEST.json");
  if (existsSync(manifestFile)) {
    const m = JSON.parse(readFileSync(manifestFile, "utf8")) as { files: Record<string, { sha256: string; size: number }> };
    const root = dirname(manifestFile);
    let bad2 = 0;
    // (a list with nothing in it, or only itself, says nothing of the files)
    if (!Object.keys(m.files ?? {}).some((f) => f !== "MANIFEST.json")) say(false, `${manifestFile} lists no files: the download isn't whole`);
    for (const [rel, e] of Object.entries(m.files ?? {})) {
      if (rel === "MANIFEST.json") continue;
      const f = join(root, rel);
      let okFile = false;
      try {
        const st2 = lstatSync(f);
        if (st2.isFile() && st2.size === e.size) {
          const h = new Bun.CryptoHasher("sha256");
          for await (const chunk of Bun.file(f).stream()) h.update(chunk);
          okFile = h.digest("hex") === e.sha256;
        }
      } catch {}
      if (!okFile) {
        bad2++;
        if (bad2 <= 10) console.log(`FAIL the installed file ${rel} differs from the release's manifest`);
      }
    }
    say(bad2 === 0, `the installed release: ${Object.keys(m.files ?? {}).length} files against MANIFEST.json${bad2 ? `, ${bad2} differ` : ""}`);
  } else console.log(`note no release MANIFEST.json at ${manifestFile} (a source checkout)`);
  process.exit(failed ? 1 : 0);
}

/** The installed download's provenance (its MANIFEST.json, as assemble.ts writes it): the assets' release and the
 * server's own source, apart; a source checkout has none */
function version() {
  let what = "a source checkout (no MANIFEST.json)";
  const m = installed();
  const parts: string[] = [];
  if (m.assets) parts.push(`assets: release n${m.assets.n} (cloud ${m.assets.cloud}, core ${m.assets.core}${m.assets.engine ? `, engine ${m.assets.engine}` : ""})`);
  if (m.server) parts.push(`server: cloud ${m.server.cloud}, core ${m.server.core}`);
  if (parts.length) what = parts.join("; ");
  else if (Object.keys(m).length) what = "an installed download whose MANIFEST.json names no release";
  console.log(`sagebrush-server: ${what}; Bun ${Bun.version}`);
}

/** What's wrong with the config's relay part (edited by hand, say), or null: it must never be read as "every account" */
export function relayProblem(r: unknown): string | null {
  if (r === undefined) return null;
  const a = (r as { accounts?: unknown } | null)?.accounts, fix = "set it again with sagebrush-server relay --data DIR on [--accounts EMAIL,EMAIL], or off";
  if (a === "*") return null;
  if (!Array.isArray(a) || !a.length) return `config.json: relay.accounts is "*" or a list of emails: ${fix}`;
  const no = a.find((e) => typeof e !== "string" || canonEmail(e) !== e);
  return no === undefined ? null : `config.json: relay.accounts: ${JSON.stringify(no)} isn't an email address as this site writes it (lower case): ${fix}`;
}
/** What's wrong with the config's place for hosts' folders, or null: never read as "every account", nor served with a key
 * that isn't one */
export function drivesProblem(d: unknown): string | null {
  if (d === undefined) return null;
  const x = d as { on?: unknown; accounts?: unknown; store_key?: unknown; admin_key?: unknown; bytes?: unknown } | null, fix = "set it again with sagebrush-server drive --data DIR on";
  if (typeof x?.on !== "boolean") return `config.json: drives.on is true or false: ${fix}`;
  const who = relayProblem({ accounts: x.accounts });
  if (who) return `config.json: drives.accounts is "*" or a list of emails, lower case: ${fix}`;
  if (![x.store_key, x.admin_key].every((k) => typeof k === "string" && /^[A-Za-z0-9_-]{43}$/.test(k))) return "config.json: drives.store_key and drives.admin_key are 32 bytes each, base64url: put back the ones a backup has (new ones can't open what's stored)";
  return x.bytes === undefined || (Number.isSafeInteger(x.bytes) && (x.bytes as number) > 0) ? null : "config.json: drives.bytes is a whole number of bytes";
}
/** What's wrong with the config's downloads_per_address, or null */
export function downloadsProblem(n: unknown): string | null {
  return n === undefined || (Number.isSafeInteger(n) && (n as number) > 0) ? null : "config.json: downloads_per_address is a whole number from 1 up (or leave it out: 100)";
}
/** Refused where no site is yet, before a lock's file is made there: a first start takes a folder with anything in it for
 * a first start that failed */
function siteThere(dir: string): void {
  if (!existsSync(paths(dir).config)) die(`no site in ${dir} yet: sagebrush-server init makes it`);
}
/** Whether init went on to its end: the first admin made (and `email`'s account an admin, where one is given).  The
 * database is only read */
function setUp(dir: string, email?: string): boolean {
  const f = join(paths(dir).data, "share.sqlite");
  if (!existsSync(f)) return false;
  if (onlyItsLog(f)) die(ONLY_ITS_LOG(f));
  const db = openToRead(f);
  try {
    const has = (t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (!has("selfhost_meta") || !has("selfhost_accounts") || !db.query("SELECT 1 FROM selfhost_meta WHERE k = 'bootstrapped'").get()) return false;
    return email === undefined || byEmail(db, email)?.role === "admin";
  } catch (e) {
    // (init killed in the database's first write, before anything was in it)
    if (halfMade(f, e)) return false;
    throw e;
  } finally {
    db.close();
  }
}
/** How many files of which accounts: of the ten with the most, by email */
function whose(shareDb: string, of: Map<string, number>): string {
  const names = new Map<string, string>(), db = openToRead(shareDb);
  try {
    if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'selfhost_accounts'").get())
      for (const r of db.query("SELECT account_id, email_canon FROM selfhost_accounts").all() as { account_id: string; email_canon: string }[]) names.set(hashOf(r.account_id).slice(0, 32), r.email_canon);
  } finally {
    db.close();
  }
  const all = [...of].sort((a, b) => b[1] - a[1]);
  return all.slice(0, 10).map(([h, n]) => `${n} of ${names.get(h) ?? `an account that isn't here any more (${h})`}`).join(", ") + (all.length > 10 ? `, and of ${all.length - 10} more accounts` : "");
}
/** That the site's database is older than its files (store-age.ts), as a server noted it, or as the next start would */
function databaseOlder(shareDb: string, bucket: string): string | null {
  if (!setUp(dirname(dirname(shareDb)))) return null;
  const db = openToRead(shareDb);
  try {
    const noted = aheadNoted(db);
    if (noted) return aheadSaid(noted);
    // (beside a running server, what was on its way out just then: only what is so twice counts)
    let a = storeAhead(db, bucket);
    if (a.files) a = storeAhead(db, bucket);
    return a.files ? aheadSaid({ ...a, since: Date.now() }) : null;
  } finally {
    db.close();
  }
}
/** Since when a cleanup of the store waits (auth/delete.ts); null: none does */
function sweepOwed(shareDb: string): string | null {
  const db = openToRead(shareDb);
  try {
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'selfhost_meta'").get()) return null;
    const r = db.query("SELECT v FROM selfhost_meta WHERE k = ?").get(SWEEP_OWED) as { v: string } | null;
    return r && new Date(Number(r.v) * 1000).toISOString();
  } finally {
    db.close();
  }
}
const UNFINISHED = "this site has no first admin: its init was cut short. Run the same init again";
/** The site's origin and its relay's address, in the one spelling the pages and the hosts take (config.json may be
 * written by hand) */
function originOf(c: SiteConfig): string {
  return new URL(c.public_url).origin;
}
const relayAt = (c: SiteConfig) => `${originOf(c).replace(/^http/, "ws")}/relay`;

/** init's lock, for a command that reads the config, changes it and writes it back: taken before the read, so two of them
 * never undo each other.  (The server may be running.) */
function configLock(dir: string): Database {
  siteThere(dir);
  const lockDb = takeLock(paths(dir).initLock);
  if (!lockDb) die("an init, a backup or another command that changes the config is running for this directory: nothing was changed, try again when it's done");
  return lockDb!;
}

const relayFor = (r: NonNullable<SiteConfig["relay"]>) => (r.accounts === "*" ? "every account" : r.accounts.join(", "));

/** The site's own relay on or off, in the config.  On: a running server reads it at its next start.  Off: a running server
 * is told now, and ends every host's registration and every open pipe */
async function relay(argv: string[]) {
  // (strict: a mistyped --accounts must not turn the relay on for everyone)
  const usage = "relay --data DIR on [--accounts EMAIL,EMAIL] | off";
  const opt: Record<string, string> = {}, words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const at = argv[i], m = /^--([^=]*)(?:=(.*))?$/s.exec(at);
    if (!m) { words.push(at); continue; }
    const v = m[2] ?? argv[++i];
    if (!["data", "accounts"].includes(m[1]) || m[1] in opt || !v || (m[2] === undefined && v.startsWith("--"))) die(`${at}: not understood. ${usage}`);
    opt[m[1]] = v;
  }
  const [want] = words;
  if (words.length !== 1 || (want !== "on" && want !== "off")) die(`${words.length > 1 ? `${words.slice(1).join(" ")}: not understood. ` : ""}${usage}`);
  if (want === "off" && "accounts" in opt) die(`--accounts goes with on. ${usage}`);
  const dir = dataDir(opt.data);
  const lockDb = configLock(dir);
  const { relay: _, ...c } = readConfig(dir);
  if (want === "off") {
    writeConfig(dir, c);
    lockDb.close();
    const free = takeLock(paths(dir).serverLock);
    free?.close();
    if (!free) {
      const r = await fetch("http://localhost/", { unix: paths(dir).control, method: "POST", headers: { authorization: `Bearer ${c.control_secret}`, "content-type": "application/json" }, body: JSON.stringify({ op: "relay-off" }) } as RequestInit).then((x) => x.json(), () => null) as { ok?: boolean } | null;
      if (!r?.ok) die("the relay is off in the config, but the running server couldn't be told: restart it, which ends what is open");
    }
    return console.log("The relay is off: no host is registered and no pipe is open.");
  }
  const bad = originProblems(c);
  if (bad.length) die(`the relay needs the site's own origin: ${bad.join("; ")}`);
  let accounts: "*" | string[] = "*";
  if ("accounts" in opt) {
    accounts = opt.accounts.split(",").map((e) => e.trim()).filter(Boolean).map((e) => canonEmail(e) ?? die(`--accounts: ${e} isn't an email address this site accepts`));
    if (!accounts.length) die("--accounts EMAIL,EMAIL");
  }
  writeConfig(dir, { ...c, relay: { accounts } });
  lockDb.close();
  console.log(`The relay is on, for ${relayFor({ accounts })}, at ${relayAt(c)}, when the server next starts.${accounts === "*" ? "\nEvery account means strangers too, if people can make their own accounts here: --accounts EMAIL,EMAIL names who may use it." : ""}`);
}

/** A place for people's hosts' folders, on or off, in the config; a running server reads it at its next start.  Off keeps
 * the keys and what's stored: on again, it's all there. */
async function drive(argv: string[]) {
  const usage = "drive --data DIR on [--accounts EMAIL,EMAIL] [--bytes N] | off";
  const opt: Record<string, string> = {}, words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const at = argv[i], m = /^--([^=]*)(?:=(.*))?$/s.exec(at);
    if (!m) { words.push(at); continue; }
    const v = m[2] ?? argv[++i];
    if (!["data", "accounts", "bytes"].includes(m[1]) || m[1] in opt || !v || (m[2] === undefined && v.startsWith("--"))) die(`${at}: not understood. ${usage}`);
    opt[m[1]] = v;
  }
  if (words.length !== 1 || (words[0] !== "on" && words[0] !== "off") || (words[0] === "off" && ("accounts" in opt || "bytes" in opt))) die(usage);
  const dir = dataDir(opt.data);
  const lockDb = configLock(dir);
  const c = readConfig(dir), wrong = drivesProblem(c.drives);
  if (wrong && !/drives\.accounts|drives\.on|drives\.bytes/.test(wrong)) die(wrong);
  if (words[0] === "off") {
    if (c.drives) writeConfig(dir, { ...c, drives: { ...c.drives, on: false } });
    lockDb.close();
    return console.log("Hosts' folders are no longer saved here, when the server next starts. What is stored stays.");
  }
  const bad = originProblems(c);
  if (bad.length) die(`hosts' folders need the site's own origin: ${bad.join("; ")}`);
  let accounts: "*" | string[] = "*";
  if ("accounts" in opt) {
    accounts = opt.accounts.split(",").map((e) => e.trim()).filter(Boolean).map((e) => canonEmail(e) ?? die(`--accounts: ${e} isn't an email address this site accepts`));
    if (!accounts.length) die("--accounts EMAIL,EMAIL");
  }
  const bytes = opt.bytes === undefined ? c.drives?.bytes : Number(opt.bytes);
  if (bytes !== undefined && !(Number.isSafeInteger(bytes) && bytes > 0)) die("--bytes: a whole number of bytes, for each host");
  const key = () => randomBytes(32).toString("base64url");
  const drives = { on: true, accounts, store_key: c.drives?.store_key ?? key(), admin_key: c.drives?.admin_key ?? key(), ...(bytes ? { bytes } : {}) };
  // (a key that isn't one, behind what this command just mended)
  const still = drivesProblem(drives);
  if (still) die(still);
  writeConfig(dir, { ...c, drives });
  lockDb.close();
  console.log(`People's hosts can save a folder each here, encrypted, for ${relayFor({ accounts })}, when the server next starts: up to ${Math.round((bytes ?? 20e9) / 1e9)} GB a host, in ${join(paths(dir).data, "host-drives")}.${accounts === "*" ? "\nEvery account means strangers too, if people can make their own accounts here: --accounts names who may." : ""}`);
}

/** The outputs' own hostname on or off, in the config; a running server reads it at its next start */
async function outputs(argv: string[]) {
  const usage = "outputs --data DIR on --url URL [--listen HOST:PORT] | off";
  const opt: Record<string, string> = {}, words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const at = argv[i], m = /^--([^=]*)(?:=(.*))?$/s.exec(at);
    if (!m) { words.push(at); continue; }
    const v = m[2] ?? argv[++i];
    if (!["data", "url", "listen"].includes(m[1]) || m[1] in opt || !v || (m[2] === undefined && v.startsWith("--"))) die(`${at}: not understood. ${usage}`);
    opt[m[1]] = v;
  }
  const on = words[0] === "on";
  if (words.length !== 1 || (!on && words[0] !== "off") || on !== "url" in opt || (!on && "listen" in opt)) die(usage);
  const dir = dataDir(opt.data);
  const lockDb = configLock(dir);
  const { outputs_url: _u, listen_outputs: was, ...c } = readConfig(dir);
  if (!on) {
    writeConfig(dir, c);
    lockDb.close();
    return console.log("Notebooks' outputs have no hostname of their own, when the server next starts.");
  }
  const next: SiteConfig = { ...c, outputs_url: opt.url, listen_outputs: opt.listen ?? was ?? "127.0.0.1:8789" };
  const bad = originProblems(next);
  if (bad.length) die(bad.join("; "));
  next.outputs_url = new URL(opt.url).origin;
  writeConfig(dir, next);
  lockDb.close();
  console.log(`The frame that notebooks' outputs are drawn in is served at ${next.outputs_url} (on ${next.listen_outputs}), when the server next starts. The proxy in front must send that name there. The pages of this release don't use it yet.`);
}

/** Sign-up on or off, in the config; a running server reads it at its next start */
async function signup(argv: string[]) {
  const dir = dataDir(arg(argv, "data"));
  const want = argv.find((a, i) => (a === "on" || a === "off") && argv[i - 1] !== "--data");
  if (!want) die("signup --data DIR on|off");
  const lockDb = configLock(dir);
  const c = readConfig(dir);
  if (c.auth !== "builtin") die("sign-up is for the built-in sign-in: this site's accounts are made in WorkOS");
  writeConfig(dir, { ...c, signup: want === "on" });
  lockDb.close();
  console.log(`Sign-up is ${want}${want === "on" ? `: whoever can reach ${c.public_url} can make an account there, with any address they type (nothing is mailed to check it)` : ": only an admin makes accounts"}. It takes effect when the server next starts.`);
}

/** The command line: init, serve, admin, check, --version (the compiled binary's entry calls this too) */
export async function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  if (cmd === "--version" || cmd === "version") {
    version();
    process.exit(0);
  }
  const run = { init, serve, admin, relay, drive, outputs, signup, check, backup, restore, "backup-key": backupKey, "forget-files": forget, integrity }[cmd as string] ?? null;
  if (!run) die("usage: sagebrush-server init|serve|admin|relay|drive|outputs|signup|check|backup|restore|backup-key|forget-files ... | --version");
  await run!(rest);
}

if (import.meta.main) await main(process.argv.slice(2));
