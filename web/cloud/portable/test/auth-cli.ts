// sagebrush-server's init, serve and admin (web/cloud/portable/cli.ts), as processes: the data directory's checks, one
// first admin under concurrent inits, a crash after the config resumed without new secrets, the server's lock and
// control socket (its secret required), admin offline with the server stopped, and an account-wide change left by a
// crash finished at the next start, except a reset, which stays locked until the admin asks for it again.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/auth-cli.ts <run-dir>
import { type ChildProcess, spawn as spawnChild, spawnSync } from "node:child_process";
import { chmodSync, closeSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { sampleRecord } from "../cli.ts";

const root = process.argv[2];
if (!root) throw new Error("usage: auth-cli.ts <run-dir>");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const CLI = join(import.meta.dir, "..", "cli.ts");
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const ended = (p: { exitCode: number | null; signalCode: string | null }) => p.exitCode !== null || p.signalCode !== null;
/** Every child started here.  However this test ends (its last line, an error, a signal), none outlives it */
const children = new Set<ChildProcess>();
const spawn = ((...a: Parameters<typeof spawnChild>) => {
  const p = spawnChild(...a);
  children.add(p);
  return p;
}) as typeof spawnChild;
process.on("exit", () => { for (const p of children) if (!ended(p)) p.kill("SIGKILL"); });
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(1));
/** How long a command may take to end, in ms: far more than a busy machine needs.  One that takes longer (a `serve` that
 * should have refused to start) ends the test with an error, which names the command and never shows its output: that
 * can hold a one-time password */
const ENDS = 120_000;
/** A child's exit, and its exit code: at once if it has already exited (a server that refused to start), never a wait
 * for an event gone by, nor one without an end */
const exitOf = async (p: ChildProcess) => {
  if (!ended(p)) await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`${p.spawnargs[1] === CLI ? p.spawnargs[2] : "a helper process"} still running after ${ENDS / 1000} s`)), ENDS);
    p.once("exit", () => { clearTimeout(t); res(); });
  });
  return p.exitCode;
};
/** How long a server may take to say it serves, in tenths of a second: a busy machine's start, not a hang */
const STARTS = 600;
/** The command, run to its end.  One still running after ENDS is killed, and the test ends there: its null status is no
 * refusal */
const run = (...a: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8", timeout: ENDS, killSignal: "SIGKILL" });
  if (r.status === null) throw new Error(`${a[0]} didn't end by itself (${r.signal ?? "no signal"})`);
  return r;
};
const otpOf = (s: string) => s.match(/One-time password[^:]*: ([0-9A-Z-]+)/)?.[1] ?? null;

// ---- check's disk-state sample (sampleRecord), against scripted lock probes and records: a sample stands when its two
//      probes agree, and not running with an unclean record it is taken again (at most three); each its own pair
{
  type Probe = "free" | "held" | "absent";
  const sample = (probes: Probe[], reads: string[]) => {
    let p = 0, r = 0;
    const out = sampleRecord(() => {
      const x = probes[p++];
      if (x === undefined) throw new Error("probed too often");
      return x;
    }, () => reads[r++], (rec) => rec !== "clean");
    return { ...out, probes: p, reads: r };
  };
  let s = sample(["free", "free"], ["clean"]);
  ok(s.rec === "clean" && !s.running && s.probes === 2, "sample: no server, clean: one sample");
  s = sample(["held", "held"], ["armed"]);
  ok(s.rec === "armed" && s.running && s.probes === 2, "sample: held before and after the read: a running server's record");
  s = sample(["held", "free", "free", "free"], ["armed", "clean"]);
  ok(s.rec === "clean" && !s.running && s.reads === 2, `sample: a server stopping during the read: taken again, "clean" (${JSON.stringify(s)})`);
  // (no lock file, then a first serve that started and stopped cleanly during the read: "armed" read, the lock free
  // after; taken again, "clean" by then, never the "armed" read before)
  s = sample(["absent", "free", "free", "free"], ["armed", "clean"]);
  ok(s.rec === "clean" && !s.running && s.reads === 2, `sample: a first serve started and stopped during the read: taken again (${JSON.stringify(s)})`);
  s = sample(["absent", "held", "held", "held"], ["armed", "armed"]);
  ok(s.rec === "armed" && s.running && s.reads === 2, "sample: a first serve starting during the read: taken again, running");
  // (a crashed server: its "armed" stays, the lock free: three samples, then not running with "armed", which fails)
  s = sample(["free", "free", "free", "free", "free", "free"], ["armed", "armed", "armed"]);
  ok(s.rec === "armed" && !s.running && s.reads === 3, `sample: a crashed server's "armed": three samples, not running (${JSON.stringify(s)})`);
  // (running on one sample, then free on the next: never an earlier sample's "running")
  s = sample(["absent", "held", "free", "free", "free", "free"], ["armed", "armed", "armed"]);
  ok(s.rec === "armed" && !s.running && s.reads === 3, `sample: running on one sample, free on the next: not running (${JSON.stringify(s)})`);
  // (no lock file, "clean" read, then a first serve that started, wrote "armed" and crashed during the read: the lock
  // file there after, free; taken again, the crashed server's "armed", never the stale "clean")
  s = sample(["absent", "free", "free", "free", "free", "free"], ["clean", "armed", "armed"]);
  ok(s.rec === "armed" && !s.running && s.reads === 3, `sample: a first serve started and crashed during the read: never the stale "clean" (${JSON.stringify(s)})`);
  s = sample(["held", "absent", "held", "absent", "held", "absent"], ["a", "b", "c"]);
  ok(s.rec === "c" && !s.running && s.probes === 6, "sample: a server that keeps changing: three samples, then the last pair");
}

// ---- the data directory's checks
const wide = join(root, "wide");
mkdirSync(wide, { mode: 0o755 });
chmodSync(wide, 0o755);
ok(run("init", "--data", wide, "--admin-email", "a@example.org").status !== 0, "a directory open to others is refused");
const target = join(root, "target");
mkdirSync(target, { mode: 0o700 });
symlinkSync(target, join(root, "link"));
ok(run("init", "--data", join(root, "link"), "--admin-email", "a@example.org").status !== 0, "a symlink is refused");
ok(run("init", "--data", join(root, "x"), "--admin-email", "not an email").status !== 0, "an admin email outside the canonical form is refused");

// ---- init: once, concurrently one winner
{
  // (the lock against another contender's shared lock, which each holds for a moment on its way in: the lock is still
  // taken, so two at once never both lose it (both inits refused, as BEGIN EXCLUSIVE could); a second taker loses it)
  const { takeLock } = await import("../cli.ts");
  const f = join(root, "lock-probe");
  const other = new Database(f, { create: true });
  other.exec("BEGIN");
  other.query("SELECT count(*) FROM sqlite_master").get();
  const held = takeLock(f);
  ok(held !== null, "the lock is taken while another contender holds a shared lock on its way in");
  const t0 = Date.now();
  ok(takeLock(f) === null, "…and a second taker is refused while it is held");
  const waited = Date.now() - t0;
  ok(waited >= 200 && waited < 2000, `…after trying again for its 250 ms (${waited} ms)`);
  other.exec("COMMIT");
  other.close();
  held?.close();
  // (a lock held only for a moment, as check holds the server lock to read the disk-state record under it: another
  // process holds it for 100 ms, and a taker waits that out and takes it, never refused as if a server held it)
  const ready = join(root, "lock-brief-ready");
  const brief = spawn(process.execPath, ["-e", `const { Database } = require("bun:sqlite"); const d = new Database(${JSON.stringify(f)}); d.exec("BEGIN IMMEDIATE"); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); setTimeout(() => d.close(), 100);`], { stdio: "ignore" });
  for (const t = Date.now(); !existsSync(ready) && Date.now() - t < 10_000; ) await new Promise((r) => setTimeout(r, 5));
  const t1 = Date.now();
  const after = existsSync(ready) ? takeLock(f) : null;
  ok(after !== null && Date.now() - t1 < 1000, `a lock held for a moment (check's read) is waited out and taken (${Date.now() - t1} ms)`);
  after?.close();
  await exitOf(brief);
}
const dir = join(root, "site");
const [p1, p2] = [0, 1].map(async () => {
  const p = spawn(process.execPath, [CLI, "init", "--data", dir, "--admin-email", "Admin@Example.ORG"], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const code = await exitOf(p);
  return { code, out };
});
const both = await Promise.all([p1, p2]);
const winners = both.filter((r) => r.code === 0 && otpOf(r.out));
ok(winners.length === 1, `two inits at once: exactly one makes the admin (${both.map((b) => b.code).join(",")})`);
const otp0 = otpOf(winners[0]?.out ?? "")!;
ok((statSync(dir).mode & 0o777) === 0o700 && (statSync(join(dir, "config.json")).mode & 0o777) === 0o600, "the directory is 0700 and the config 0600");
const cfg0 = readFileSync(join(dir, "config.json"), "utf8");
ok(!both.some((b) => b.out.includes(JSON.parse(cfg0).session_key) || b.out.includes(JSON.parse(cfg0).control_secret)), "no secret is printed");
const again = run("init", "--data", dir, "--admin-email", "admin@example.org");
ok(again.status !== 0 && /already set up/.test(again.stderr) && !otpOf(again.stdout), "a second init makes nothing and prints no password");
ok(readFileSync(join(dir, "config.json"), "utf8") === cfg0, "and keeps the config (the same secrets)");
ok(JSON.parse(cfg0).trusted_proxy === "127.0.0.1", "listening on loopback, the trusted proxy is this machine's (127.0.0.1)");
ok(JSON.parse(cfg0).files_url === "http://files.localhost:8788" && JSON.parse(cfg0).public_url === "http://site.localhost:8787", "by default the site is site.localhost and the files origin files.localhost (different hostnames)");
{
  const same = run("init", "--data", join(root, "same-host"), "--admin-email", "a@example.org", "--public-url", "http://localhost:8787", "--files-url", "http://localhost:8788");
  ok(same.status !== 0 && /share the hostname/.test(same.stderr), "init refuses a files origin on the site's hostname, even on another port (cookies aren't port-scoped)");
}
{
  // (the public origins themselves decide HTTPS, whatever the listen address (a TLS proxy listens on loopback) and the
  // auth mode; only local loopback names may be http; origins only)
  const tryInit = (name: string, ...extra: string[]) => run("init", "--data", join(root, name), "--admin-email", "a@example.org", ...extra);
  let r = tryInit("o1", "--public-url", "http://math.example.edu", "--files-url", "http://math-files.example.net");
  ok(r.status !== 0 && /must be https/.test(r.stderr), "init refuses public http URLs, though the listeners are loopback");
  r = tryInit("o2", "--auth", "workos", "--public-url", "http://math.example.edu", "--files-url", "https://math-files.example.net");
  ok(r.status !== 0 && /public_url must be https/.test(r.stderr), "…with WorkOS sign-in too");
  r = tryInit("o3", "--public-url", "https://math.example.edu/site", "--files-url", "https://math-files.example.net");
  ok(r.status !== 0 && /origin only/.test(r.stderr), "init refuses a URL with a path (origins only)");
  r = tryInit("o4", "--public-url", "https://user:pw@math.example.edu", "--files-url", "https://math-files.example.net");
  ok(r.status !== 0 && /origin only/.test(r.stderr), "…or with credentials in it");
  r = tryInit("o5", "--public-url", "https://math.example.edu", "--files-url", "https://math-files.example.net");
  ok(r.status === 0 && otpOf(r.stdout), "public https origins on two hostnames: accepted");
  r = tryInit("o6", "--public-url", "http://site.localhost:9001", "--files-url", "http://files.localhost:9002");
  ok(r.status === 0, "local http on site.localhost and files.localhost: accepted (local testing)");
  r = tryInit("o7", "--public-url", "https://Math.Example.EDU:443", "--files-url", "HTTPS://math-files.example.net:443/");
  const o7 = r.status === 0 ? JSON.parse(readFileSync(join(root, "o7", "config.json"), "utf8")) : {};
  ok(r.status === 0 && o7.public_url === "https://math.example.edu" && o7.files_url === "https://math-files.example.net", `valid spellings of an origin (case, the default port, a trailing slash): accepted, and stored normalized (${o7.public_url}, ${o7.files_url})`);
  r = tryInit("o8", "--public-url", "https://math.example.edu?", "--files-url", "https://math-files.example.net#");
  ok(r.status !== 0 && /origin only/.test(r.stderr), "an empty query or fragment is still refused");
}
ok(/Bun \d+\.\d+\.\d+/.test(run("--version").stdout) && /a source checkout/.test(run("--version").stdout), "--version names Bun's version (and, from the source tree, says so)");
{
  // (an installed download's MANIFEST.json, as assemble.ts writes it: --version reports the assets' release and the
  // server's own commits apart)
  const inst = join(root, "installed");
  mkdirSync(join(inst, "share"), { recursive: true });
  writeFileSync(join(inst, "MANIFEST.json"), JSON.stringify({ v: 1, assets: { n: 31, cloud: "a".repeat(40), core: "b".repeat(40), engine: "0123456789abcdef0123" }, server: { cloud: "c".repeat(40), core: "d".repeat(40) }, files: {} }));
  const v = spawnSync(process.execPath, [CLI, "--version"], { encoding: "utf8", timeout: ENDS, killSignal: "SIGKILL", env: { ...process.env, SAGEBRUSH_SHARE: join(inst, "share") } });
  ok(v.status === 0 && v.stdout.includes(`assets: release n31 (cloud ${"a".repeat(40)}, core ${"b".repeat(40)}, engine 0123456789abcdef0123)`) && v.stdout.includes(`server: cloud ${"c".repeat(40)}, core ${"d".repeat(40)}`), `--version on an installed download: the assets' release and the server's commits, apart (${v.stdout.trim()})`);
}
ok(run("init", "--data", join(root, "px"), "--admin-email", "a@example.org", "--trusted-proxy", "proxy.example").status !== 0, "a trusted proxy that isn't one IP address is refused");
// (a crash after the config was written, before the admin: the next init keeps those secrets)
const half = join(root, "half");
mkdirSync(half, { mode: 0o700 });
writeFileSync(join(half, "config.json"), JSON.stringify({ v: 1, auth: "builtin", public_url: "http://127.0.0.1:1", listen: "127.0.0.1:1", session_key: "kept-session-key", control_secret: "kept-control-secret", url_key: "kept-url", default_limits: { storage_bytes: 1, max_file_bytes: 1 } }), { mode: 0o600 });
// (that config is from before the files origin existed: init stops, before the admin, with one actionable line)
const noFiles = run("init", "--data", half, "--admin-email", "admin@example.org");
ok(noFiles.status !== 0 && /no files origin: add files_url and listen_files to config\.json \(see RUNBOOK\.md\)/.test(noFiles.stderr) && !otpOf(noFiles.stdout), "a config without a files origin: init fails before making the admin, saying what to add");
{
  const sv = run("serve", "--data", half);
  ok(sv.status !== 0 && /no files origin: add files_url and listen_files to config\.json \(see RUNBOOK\.md\)/.test(sv.stderr), "…and serve fails with the same line");
}
// (with its files origin, the same crash resumes with the same secrets)
const half2 = join(root, "half2");
mkdirSync(half2, { mode: 0o700 });
writeFileSync(join(half2, "config.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(half, "config.json"), "utf8")), public_url: "http://site.localhost:1", files_url: "http://files.localhost:2", listen_files: "127.0.0.1:2" }), { mode: 0o600 });
const resumed = run("init", "--data", half2, "--admin-email", "admin@example.org");
ok(resumed.status === 0 && otpOf(resumed.stdout) && JSON.parse(readFileSync(join(half2, "config.json"), "utf8")).session_key === "kept-session-key", "init after a crash past the config resumes with the same secrets");


// ---- sign-up: off unless init says so, changed by its own command; with WorkOS there is none
{
  const cfg = (d: string) => JSON.parse(readFileSync(join(d, "config.json"), "utf8")) as { signup?: boolean; session_key: string };
  ok(cfg(dir).signup === undefined, "a site's sign-up is off unless init says so");
  const open = join(root, "open");
  const made = run("init", "--data", open, "--admin-email", "admin@example.org", "--signup"), key = cfg(open).session_key;
  ok(made.status === 0 && cfg(open).signup === true, "init --signup turns it on");
  ok(run("signup", "--data", open, "off").status === 0 && cfg(open).signup === false, "signup off turns it off");
  ok(run("signup", "--data", open, "on").status === 0 && cfg(open).signup === true && cfg(open).session_key === key, "signup on turns it on again, the rest of the config kept");
  ok(run("signup", "--data", open).status === 2 && run("signup", "--data", open, "maybe").status === 2 && cfg(open).signup === true, "neither on nor off: refused, nothing changed");
  const w = run("init", "--data", join(root, "wk"), "--admin-email", "admin@example.org", "--auth", "workos", "--signup");
  ok(w.status === 2 && /built-in sign-in/.test(w.stderr) && !existsSync(join(root, "wk")) && !existsSync(join(root, "wk.backup-key")), "with WorkOS, --signup is refused before anything is written (no directory, no lock, no backup key)");
  // (an unfinished restore: either marker stops it, as it stops admin)
  for (const marker of [join(open, "RESTORE-INCOMPLETE"), `${open}.RESTORE-INCOMPLETE`]) {
    const before = readFileSync(join(open, "config.json"), "utf8");
    writeFileSync(marker, "{}");
    const s = run("signup", "--data", open, "off"), a = run("admin", "--data", open, "list");
    ok(s.status === 2 && a.status === 2 && s.stderr === a.stderr && /a restore into .* was interrupted/.test(s.stderr) && readFileSync(join(open, "config.json"), "utf8") === before, `an unfinished restore (${marker.slice(root.length + 1)}): signup refuses as admin does, nothing changed`);
    unlinkSync(marker);
  }
}

// ---- a place for hosts' folders: off at first; on makes its two keys once, and off keeps them (what's stored needs them)
{
  const site = join(root, "drives"), file = join(site, "config.json"), drive = (...a: string[]) => run("drive", "--data", site, ...a);
  type D = { on: boolean; accounts: unknown; store_key: string; admin_key: string; bytes?: number };
  const cfg = () => (JSON.parse(readFileSync(file, "utf8")) as { drives?: D }).drives, edit = (f: (d: D) => void) => { const c = JSON.parse(readFileSync(file, "utf8")); f(c.drives); writeFileSync(file, JSON.stringify(c)); };
  ok(run("init", "--data", site, "--admin-email", "admin@example.org").status === 0 && cfg() === undefined, "a new site has none");
  for (const bad of [[], ["maybe"], ["on", "off"], ["off", "--bytes", "5"], ["on", "--bytes", "lots"], ["on", "--bytes", "-1"], ["on", "--accounts", "nobody"], ["on", "--accounts", ","], ["on", "--acounts", "a@example.org"], ["on", "--accounts"]])
    ok(drive(...bad).status !== 0 && cfg() === undefined, `drive ${bad.join(" ")}: refused, nothing changed`);
  const on = drive("on", "--accounts", "Ann@example.org,bob@example.org", "--bytes", "5000000000"), a = cfg()!;
  ok(on.status === 0 && a.on === true && JSON.stringify(a.accounts) === '["ann@example.org","bob@example.org"]' && a.bytes === 5e9 && [a.store_key, a.admin_key].every((k) => /^[\w-]{43}$/.test(k)) && a.store_key !== a.admin_key, "on for two accounts, with a limit and two keys of its own");
  ok(!(on.stdout + on.stderr).includes(a.store_key) && !(on.stdout + on.stderr).includes(a.admin_key) && /5 GB/.test(on.stdout), "which are never printed");
  ok(drive("off").status === 0 && cfg()!.on === false && cfg()!.store_key === a.store_key, "off keeps the keys");
  ok(drive("on").status === 0 && cfg()!.on && cfg()!.accounts === "*" && cfg()!.store_key === a.store_key && cfg()!.admin_key === a.admin_key && cfg()!.bytes === 5e9, "on again: the same keys, every account");
  edit((d) => { d.accounts = []; });
  ok(drive("on", "--accounts", "ann@example.org").status === 0 && cfg()!.store_key === a.store_key, "a list that isn't one is mended by it");
  edit((d) => { d.store_key = "short"; d.accounts = []; });
  const lost = drive("on");
  ok(lost.status !== 0 && /put back the ones a backup has/.test(lost.stderr) && cfg()!.store_key === "short", "a key that isn't one: refused, never made anew over what's stored");
}

// ---- two commands that change the config at once: neither loses the other's change.  The first is stopped at its read of
//      the config (a FIFO in its place, which its open waits on), the second is run to its end, then the first goes on
{
  const site = join(root, "both"), file = join(site, "config.json");
  type Cfg = { signup?: boolean; relay?: { accounts: unknown }; backup_recipient: string; session_key: string };
  const cfg = () => JSON.parse(readFileSync(file, "utf8")) as Cfg;
  ok(run("init", "--data", site, "--admin-email", "admin@example.org", "--signup").status === 0, "(a site with sign-up on)");
  const race = async (first: string[], second: string[]) => {
    const before = readFileSync(file, "utf8");
    rmSync(file);
    if (spawnSync("mkfifo", ["-m", "600", file]).status !== 0) throw new Error("mkfifo failed");
    const p = spawn(process.execPath, [CLI, ...first], { stdio: "ignore" });
    // (opened without waiting, it is refused until the command has it open to read)
    let fd = -1;
    for (const t = Date.now(); fd < 0 && p.exitCode === null && Date.now() - t < 20_000; ) {
      try { fd = openSync(file, constants.O_WRONLY | constants.O_NONBLOCK); } catch { await new Promise((r) => setTimeout(r, 5)); }
    }
    // (the config back at its path for the second; the first still reads what the FIFO gives it: the same config)
    writeFileSync(file + ".back", before, { mode: 0o600 });
    renameSync(file + ".back", file);
    const s = run(...second);
    if (fd >= 0) { writeFileSync(fd, before); closeSync(fd); } else p.kill("SIGKILL");
    await exitOf(p);
    return { stopped: fd >= 0, first: p.exitCode, second: s.status, says: s.stderr };
  };
  const key = (n: number) => ["backup-key", "--data", site, "--out", join(root, `both.key${n}`)], sign = (v: string) => ["signup", "--data", site, v];
  const c0 = cfg();
  let r = await race(key(1), sign("off"));
  let c1 = cfg();
  ok(r.stopped && r.first === 0 && c1.backup_recipient !== c0.backup_recipient && r.second === 2 && /nothing was changed, try again/.test(r.says) && c1.signup === true, `signup off during a backup-key: refused, never done and then lost (${JSON.stringify(r)}, signup ${c1.signup})`);
  ok(run(...sign("off")).status === 0 && cfg().signup === false && cfg().backup_recipient === c1.backup_recipient, "...and run again after it, both changes are there");
  c1 = cfg();
  r = await race(sign("on"), key(2));
  ok(r.stopped && r.first === 0 && cfg().signup === true && r.second === 2 && !existsSync(join(root, "both.key2")) && cfg().backup_recipient === c1.backup_recipient, `backup-key during a signup on: refused, no key file left that the config doesn't name (${JSON.stringify(r)})`);
  ok(run(...key(2)).status === 0 && cfg().signup === true && cfg().backup_recipient !== c1.backup_recipient && cfg().session_key === c0.session_key, "...and run again after it, both changes are there");
  // (the relay's command too, on and off, either one first)
  const rel = (v: string) => ["relay", "--data", site, v], now = () => `signup ${cfg().signup}, relay ${JSON.stringify(cfg().relay)}`;
  for (const [relay, was] of [["on", undefined], ["off", { accounts: "*" }]] as const) {
    const other = cfg().signup ? "off" : "on", s0 = cfg().signup, same = () => JSON.stringify(cfg().relay) === JSON.stringify(was);
    ok(same(), `(the relay before relay ${relay}: ${now()})`);
    r = await race(sign(other), rel(relay));
    ok(r.stopped && r.first === 0 && cfg().signup === !s0 && r.second === 2 && /nothing was changed, try again/.test(r.says) && same(), `relay ${relay} during a signup ${other}: refused, never done and then lost (${JSON.stringify(r)}, ${now()})`);
    r = await race(rel(relay), sign(s0 ? "on" : "off"));
    ok(r.stopped && r.first === 0 && !same() && r.second === 2 && /nothing was changed, try again/.test(r.says) && cfg().signup === !s0, `signup during a relay ${relay}: refused, never done and then lost (${JSON.stringify(r)}, ${now()})`);
  }
  ok(cfg().relay === undefined && cfg().session_key === c0.session_key, `...and with no other running each is done (${now()})`);
}

// ---- serve: the lock, the control socket
const port = await new Promise<number>((res) => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const n = l.port;
  l.stop(true);
  res(n);
});
const c = JSON.parse(cfg0);
const fport = await new Promise<number>((res) => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const n = l.port;
  l.stop(true);
  res(n);
});
c.listen = `127.0.0.1:${port}`;
c.public_url = `http://site.localhost:${port}`;
c.listen_files = `127.0.0.1:${fport}`;
c.files_url = `http://files.localhost:${fport}`;
// (LD_PRELOAD: chosen fsyncs fail)
const shim = join(root, "fsync-fail.so");
const cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(import.meta.dir, "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
if (cc.status !== 0) throw new Error("building the fsync shim failed: " + cc.stderr);
// (the release's site files, a small fixture: serve needs share/site, its manifest and share/engines)
const share = join(root, "share");
mkdirSync(join(share, "site"), { recursive: true });
// (the engines: a sealed, empty disk bucket, as the build makes one; serve opens it read-only)
{
  const { PortableDiskBucket } = await import("../r2-disk.ts");
  new PortableDiskBucket(join(share, "engines")).seal();
}
writeFileSync(join(share, "site", "index.html"), "<h1>home</h1>");
const { buildAssetManifest } = await import("../asset-manifest.ts");
writeFileSync(join(share, "site-manifest.json"), JSON.stringify(await buildAssetManifest(join(share, "site"))));
writeFileSync(join(dir, "config.json"), JSON.stringify(c), { mode: 0o600 });
const server = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < STARTS && !/Serving/.test(log) && !ended(server); i++) await new Promise((r) => setTimeout(r, 100));
ok(/Serving/.test(log), "the server starts");
/** what `check` says of this machine's disk: why it can't be compared, or null */
let cannotCompare: string | null = null;
{
  const ck = run("check", "--data", dir, "--share", share);
  ok(ck.status === 0 && /different hostnames/.test(ck.stdout) && /every migration recorded/.test(ck.stdout), "check passes on the running site (origins, migrations, no drift)");
  {
    // (whether a kill while writing needs a reboot: every data directory is tried, as serve would)
    const says = (r: { status: number | null; stdout: string }) => [r.status, /^(?:note this disk can|FAIL the disk takes no writes).*$/m.exec(r.stdout)?.[0] ?? ""] as const;
    const can = says(ck), told: string[] = [];
    cannotCompare = /^note this disk can't be compared \((.*)\): a server killed/.exec(can[1])?.[1] ?? null;
    ok(can[1] !== "" && (cannotCompare === null) === /can be compared/.test(can[1]), "check says whether this disk can be compared: " + can[1]);
    if (process.env.RUNNER_ENVIRONMENT === "github-hosted") ok(cannotCompare === null, "…on a GitHub machine it can");
    // (once the server is idle: a record it can't write while its folder is closed would, rightly, end it)
    const idle = () => JSON.parse(readFileSync(join(dir, "state", "disk-state.json"), "utf8")).state === "clean";
    for (let i = 0; i < 200 && !idle(); i++) await new Promise((r) => setTimeout(r, 100));
    ok(idle(), "(the server is idle)");
    for (const d of ["data", "state", "bucket"]) {
      chmodSync(join(dir, d), 0o500);
      const r = says(run("check", "--data", dir, "--share", share));
      chmodSync(join(dir, d), 0o700);
      if (r[0] === 1 && /the disk takes no writes: a file written in .*EACCES/.test(r[1]) && r[1].includes(join(dir, d))) told.push(d);
    }
    // (root writes anywhere)
    if (process.getuid?.() !== 0 && /can be compared/.test(can[1])) ok(told.join() === "data,state,bucket", "check says that this disk can be compared, and fails once a data directory can't be written: " + told.join());
    else console.log("skip check's note on a directory that can't be written: " + can[1]);
    // (a disk that fails the small file's fsync: not a note, a failure)
    if (/can be compared/.test(can[1])) {
      const trigger = join(root, "check-fsync-now");
      writeFileSync(trigger, "");
      const r = spawnSync(process.execPath, [CLI, "check", "--data", dir, "--share", share], { encoding: "utf8", timeout: ENDS, killSignal: "SIGKILL", env: { ...process.env, LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: ".disk-probe-" } });
      rmSync(trigger);
      ok(r.status === 1 && /^FAIL the disk: a file written in .*EIO.*reboot/m.test(r.stdout), "check fails on a disk that fails: " + r.status + " " + /^FAIL.*$/m.exec(r.stdout)?.[0]);
    }
  }
  const bad = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  const bdir = join(root, "check-bad");
  mkdirSync(bdir, { mode: 0o700, recursive: true });
  writeFileSync(join(bdir, "config.json"), JSON.stringify({ ...bad, files_url: bad.public_url.replace(/:\d+$/, ":9") }), { mode: 0o600 });
  const ck2 = run("check", "--data", bdir, "--share", share);
  ok(ck2.status !== 0 && /share the hostname/.test(ck2.stdout), "check fails a config whose files origin shares the site's hostname");
}
ok(run("serve", "--data", dir, "--share", share).status !== 0, "a second server on the same directory is refused (the lock)");
ok((statSync(join(dir, "control.sock")).mode & 0o777) === 0o600, "the control socket is 0600");
const bad = await fetch("http://localhost/", { unix: join(dir, "control.sock"), method: "POST", headers: { authorization: "Bearer wrong", "content-type": "application/json" }, body: JSON.stringify({ op: "list" }) } as RequestInit);
ok(bad.status === 403, "the control socket refuses a wrong secret");
const created = run("admin", "--data", dir, "create", "user@example.org");
ok(created.status === 0 && otpOf(created.stdout), "admin create through the running server's control socket gives a one-time password");
const list = run("admin", "--data", dir, "list");
ok(/admin@example.org\tadmin/.test(list.stdout) && /user@example.org\tuser\tactive\t\(password to set\)/.test(list.stdout), "admin list shows both accounts");
const origin = `http://site.localhost:${port}`;
const r = await fetch(origin + "/auth/login", { method: "POST", redirect: "manual", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ email: "admin@example.org", password: otp0 }).toString() });
ok(r.status === 303 && r.headers.get("location") === "/auth/change-password", "the admin's one-time password from init signs in to the forced change");
// ---- the site's own relay: off unless turned on; on from the next start, off at once
const relayOf = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).relay;
const relayStatus = async () => (await fetch(`http://127.0.0.1:${port}/api/relay/v1/tokens`, { headers: { host: `site.localhost:${port}` } })).status;
ok(relayOf() === undefined && (await relayStatus()) === 404 && !/relay is on/.test(log), "init leaves the relay off: its routes are 404");
ok(/relay is off/.test(run("admin", "--data", dir, "relay-token", "user@example.org").stderr), "relay-token with the relay off: says to turn it on");
{
  // (a folder without a site: nothing is left in it, or a first start there would take it for one that failed)
  const none = join(root, "no-site-yet"), made: string[] = [];
  mkdirSync(none, { mode: 0o700 });
  for (const c of [["relay", "on"], ["relay", "off"], ["signup", "on"], ["drive", "on"], ["backup-key", "--out", join(root, "no-site.key")]]) {
    const x = run(c[0], "--data", none, ...c.slice(1));
    if (x.status === 0 || !/no site in .* yet/.test(x.stderr) || readdirSync(none).length) made.push(`${c.join(" ")}: ${x.status} ${x.stderr.trim().slice(0, 150)} ${readdirSync(none)}`);
  }
  ok(!made.length, `relay, signup, drive and backup-key where no site is yet: refused, and the folder stays empty (${made.join("; ")})`);
  // (a state folder that can't be made: no admin yet either, so the same init goes on once it can)
  writeFileSync(join(none, "state"), "in the way");
  const args = ["init", "--data", none, "--admin-email", "a@example.org", "--public-url", "https://notebooks.example.org", "--files-url", "https://files.example.org"];
  // (and one killed as it made the backup key's file)
  writeFileSync(`${none}.backup-key`, "", { mode: 0o600 });
  const first = run(...args);
  rmSync(join(none, "state"));
  const again = run(...args);
  ok(first.status !== 0 && !/One-time password/.test(first.stdout) && again.status === 0 && /One-time password/.test(again.stdout), `an init whose state folder can't be made is run again: the admin and the password (${first.status}, ${again.status} ${again.stderr.trim().slice(0, 200)})`);
  // (killed after the migrations and before the admin: neither check nor serve takes it for a site, and init goes on)
  const half = join(root, "half-made"), half2 = args.map((x) => (x === none ? half : x)), rec = join(half, "state", "disk-state.json");
  const h0 = run(...half2), arm = (f = rec) => writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), state: "armed" }));
  { const q = new Database(join(half, "data", "share.sqlite")); q.run("DELETE FROM selfhost_meta WHERE k = 'bootstrapped'"); q.run("DELETE FROM selfhost_accounts"); q.close(); }
  const chk = run("check", "--data", half), srv = run("serve", "--data", half, "--share", share);
  ok(h0.status === 0 && chk.status === 1 && /^FAIL this site has no first admin/m.test(chk.stdout) && srv.status === 2 && /no first admin.*Run the same init again/.test(srv.stderr), `a site whose init was cut short before its admin: check fails and serve refuses, saying what to run (${chk.status}, ${srv.status}: ${srv.stderr.trim().slice(0, 200)})`);
  // (check says it of the store for files too)
  {
    const data = join(half, "bucket", "data"), kept = existsSync(join(half, "bucket"));
    if (!kept) {
      mkdirSync(data, { recursive: true });
      writeFileSync(join(data, "0".repeat(32)), "x");
      const r = run("check", "--data", half);
      writeFileSync(join(half, "bucket", "index.sqlite"), "");
      const e = run("check", "--data", half);
      ok(e.status === 1 && /^FAIL .*index\.sqlite: without its table of files.*restore/m.test(e.stdout), `and one whose index lists no files (${e.status} ${e.stdout.match(/^FAIL.*/gm)})`);
      rmSync(join(half, "bucket"), { recursive: true });
      ok(r.status === 1 && /^FAIL .*index\.sqlite: missing.*restore/m.test(r.stdout), `check names a file store that isn't complete (${r.status} ${r.stdout.match(/^FAIL.*/gm)})`);
    } else ok(false, "this site has no file store yet");
  }
  // (killed among the migrations: a database without a table, or with the first of them only; check goes on to the release's files)
  const file = join(half, "data", "share.sqlite"), whole = readFileSync(file), rel = join(root, "a-release");
  mkdirSync(join(rel, "share"), { recursive: true });
  writeFileSync(join(rel, "one"), "1");
  const list = (files: unknown) => writeFileSync(join(rel, "MANIFEST.json"), JSON.stringify({ files }));
  const looked = () => run("check", "--data", half, "--share", join(rel, "share"));
  list({ one: { sha256: new Bun.CryptoHasher("sha256").update("1").digest("hex"), size: 1 } });
  for (const [what, sql] of [["no table", ""], ["the first migrations", "CREATE TABLE portable_migrations (name TEXT); CREATE TABLE accounts (account_id TEXT)"]]) {
    for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true });
    { const q = new Database(file); if (sql) q.exec(sql); q.close(); }
    if (!existsSync(file)) writeFileSync(file, "");
    const r = looked();
    ok(r.status === 1 && /^FAIL this site has no first admin/m.test(r.stdout) && /^ok   the installed release: 1 files/m.test(r.stdout) && r.stderr.trim() === "", `check on a database with ${what}: no first admin, and the release's files are still compared (${r.status} ${r.stderr.trim().slice(0, 200)})`);
  }
  // (killed in the database's very first write: init goes on from there too)
  {
    for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true });
    // (its state then: the page written, the undo journal not yet removed.  The journal is one of another first write, all alike)
    const first = file + ".first";
    const k = spawnSync(process.execPath, ["-e", `const { Database } = require("bun:sqlite"), d = new Database(process.argv.at(-1), { create: true }); d.run("PRAGMA cache_size = 2"); d.run("BEGIN"); d.run("CREATE TABLE t (x)"); for (let i = 0; i < 100; i++) d.run("INSERT INTO t VALUES (randomblob(3000))"); process.kill(process.pid, "SIGKILL");`, first]);
    const page = new Database(file, { create: true });
    page.run("PRAGMA journal_mode = WAL");
    page.close();
    for (const x of ["-wal", "-shm"]) rmSync(file + x, { force: true });
    copyFileSync(`${first}-journal`, `${file}-journal`);
    const left = statSync(file).size === 4096, c = looked(), i = run(...half2);
    ok(k.signal === "SIGKILL" && left && /^FAIL this site has no first admin/m.test(c.stdout) && c.stderr.trim() === "" && i.status === 0 && /One-time password/.test(i.stdout), `a database killed in its first write: check says there is no first admin, and init makes it (${c.status} ${c.stderr.trim().slice(0, 150)}; ${i.status} ${i.stderr.trim().slice(0, 200)})`);
    // (that journal beside a site's whole database: SQLite would empty it.  Neither check nor init opens it for writing)
    for (const x of ["-wal", "-shm"]) rmSync(file + x, { force: true });
    writeFileSync(file, whole);
    copyFileSync(`${first}-journal`, `${file}-journal`);
    const c2 = looked(), i2 = run(...half2);
    ok(c2.status !== 0 && i2.status !== 0 && !/no first admin/.test(c2.stdout) && !/One-time password/.test(i2.stdout) && readFileSync(file).equals(whole) && existsSync(`${file}-journal`), `an undo journal of a first write beside a whole database: check and init stop, and leave it as it is (${c2.status} ${c2.stderr.trim().slice(0, 150)}; ${i2.status} ${i2.stderr.trim().slice(0, 150)})`);
    for (const x of [`${file}-journal`, first, `${first}-journal`]) rmSync(x, { force: true });
    // (nor a whole one, without a log by now, killed in a later transaction: it isn't a new one, and what the record says
    // of its disk stays)
    const record = join(half, "state", "disk-state.json"), was = readFileSync(record);
    const k3 = spawnSync(process.execPath, ["-e", `const { Database } = require("bun:sqlite"), d = new Database(process.argv.at(-1)); d.run("PRAGMA journal_mode = DELETE"); d.run("PRAGMA cache_size = 2"); d.run("BEGIN"); d.run("CREATE TABLE t (x)"); for (let i = 0; i < 100; i++) d.run("INSERT INTO t VALUES (randomblob(3000))"); process.kill(process.pid, "SIGKILL");`, file]);
    const poisoned = JSON.stringify({ state: "poisoned", boot_id: "an-earlier-boot", at: "earlier", reason: "test" }), cut = readFileSync(file);
    writeFileSync(record, poisoned);
    const i3 = run(...half2);
    ok(k3.signal === "SIGKILL" && existsSync(`${file}-journal`) && i3.status === 1 && readFileSync(record, "utf8") === poisoned && readFileSync(file).equals(cut), `init on a whole database killed in a later transaction: it stops, and the disk's record stays (${i3.status} ${i3.stderr.trim().slice(0, 150)})`);
    writeFileSync(record, was);
    rmSync(`${file}-journal`, { force: true });
  }
  for (const x of ["-wal", "-shm"]) rmSync(file + x, { force: true });
  writeFileSync(file, whole);
  list({ "MANIFEST.json": {} });
  ok(/^FAIL .*lists no files/m.test(looked().stdout), "check on a release whose list names only itself: it lists no files");
  arm();
  ok(/run the same init again/.test(looked().stdout), "check before the server has looked at the disk: says what to do after an init cut short");
  const h1 = run(...half2);
  ok(h1.status === 0 && /One-time password/.test(h1.stdout) && JSON.parse(readFileSync(rec, "utf8")).state === "clean", `…and the same init again makes the admin (${h1.status} ${h1.stderr.trim().slice(0, 200)})`);
  // (killed after the admin, or a server killed while it wrote: known as set up, its record left as it is)
  arm();
  const h2 = run(...half2), h3 = run(...half2.map((x) => (x === "a@example.org" ? "b@example.org" : x)));
  ok(h2.status === 3 && /already set up, and a@example\.org is an admin/.test(h2.stderr) && h3.status === 2 && JSON.parse(readFileSync(rec, "utf8")).state === "armed", `init for a site that is set up: 3 for its admin's address, 2 for another, whatever its disk-state record says, which stays (${h2.status}, ${h3.status})`);
  // (an origin written by hand, and a label with spaces around it)
  const f = join(none, "config.json"), c = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify({ ...c, relay: { accounts: "*" }, public_url: "not-a-url" }), { mode: 0o600 });
  const nowhere = run("admin", "--data", none, "relay-token", "a@example.org"), left = run("admin", "--data", none, "relay-tokens", "a@example.org");
  ok(nowhere.status === 2 && /public_url isn't a URL/.test(nowhere.stderr) && left.status === 0 && left.stdout.trim() === "", `relay-token on a site without an address: refused, and no token made (${nowhere.status} ${left.stdout.trim()})`);
  writeFileSync(f, JSON.stringify({ ...c, public_url: "HTTPS://Notebooks.example.org:443/" }), { mode: 0o600 });
  const on = run("relay", "--data", none, "on"), t = run("admin", "--data", none, "relay-token", "a@example.org", "--label", `\t${"x".repeat(100)} `);
  ok(/ at wss:\/\/notebooks\.example\.org\/relay, when/.test(on.stdout) && t.stdout.includes("--relay wss://notebooks.example.org/relay --site https://notebooks.example.org\n"), `an origin with a slash at its end, in capitals: the address said is the one a host takes (${on.stdout.trim()} ${on.stderr.trim()} ${t.stdout.split("\n").at(-2)} ${t.stderr.trim()})`);
  ok(run("admin", "--data", none, "relay-tokens", "a@example.org").stdout.includes(`\t${"x".repeat(100)}\t`) && run("admin", "--data", none, "relay-token", "a@example.org", "--label", "x".repeat(101)).status !== 0, "…and a token's label is measured without the spaces around it");
}
{
  const on = run("relay", "--data", dir, "on");
  ok(on.status === 0 && relayOf()?.accounts === "*" && /when the server next starts/.test(on.stdout) && /strangers/.test(on.stdout), `relay on: every account, from the next start, and what that means with open sign-up (${on.stdout.trim()})`);
  ok((await relayStatus()) === 404, "…the running server's stays off");
  ok(run("relay", "--data", dir, "on", "--accounts", "User@Example.org").status === 0 && JSON.stringify(relayOf()) === '{"accounts":["user@example.org"]}', "relay on --accounts: only those");
  for (const [what, ...a] of [["a mistyped flag", "on", "--acounts", "user@example.org"], ["the same with =", "on", "--acounts=user@example.org"], ["an address without --accounts", "on", "user@example.org"], ["a second address after a space", "on", "--accounts", "user@example.org", "b@example.org"], ["--accounts without a value", "on", "--accounts"], ["--accounts=", "on", "--accounts="], ["--accounts twice", "on", "--accounts", "user@example.org", "--accounts", "b@example.org"], ["--accounts with off", "off", "--accounts", "user@example.org"], ["on and off", "on", "off"]]) {
    const r = run("relay", "--data", dir, ...a);
    ok(r.status !== 0 && /relay --data DIR on/.test(r.stderr) && JSON.stringify(relayOf()) === '{"accounts":["user@example.org"]}', `relay with ${what}: refused, nothing changed (${r.stderr.trim()})`);
  }
  ok(run("relay", `--data=${dir}`, "on", "--accounts=user@example.org,Admin@example.org").status === 0 && JSON.stringify(relayOf()) === '{"accounts":["user@example.org","admin@example.org"]}', "relay on --accounts=A,B: those two");
  ok(/^sagebrush-server: --acounts: not understood/m.test(run("relay", "--data", dir, "on", "--acounts", "user@example.org").stderr), "…and a mistyped flag is named");
  ok(run("relay", "on", "--data", dir, "--accounts", "user@example.org").status === 0 && JSON.stringify(relayOf()) === '{"accounts":["user@example.org"]}', "…and with the word first");
  ok(run("relay", "--data", dir, "on", "--accounts", "nope").status !== 0 && run("relay", "--data", dir, "on", "--accounts", ",").status !== 0 && run("relay", "--data", dir).status !== 0 && JSON.stringify(relayOf()) === '{"accounts":["user@example.org"]}', "…an address that isn't one, none, or neither on nor off: refused, nothing changed");
}
{
  // (config.json edited by hand: never read as every account, and never a crash)
  const bdir = join(root, "relay-bad"), base = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  mkdirSync(bdir, { mode: 0o700 });
  for (const relay of [{}, null, { accounts: "user@example.org" }, { accounts: [] }, { accounts: [""] }, { accounts: ["nope"] }, { accounts: [7] }, { accounts: ["User@Example.org"] }]) {
    writeFileSync(join(bdir, "config.json"), JSON.stringify({ ...base, relay }), { mode: 0o600 });
    const all = [run("check", "--data", bdir, "--share", share), run("serve", "--data", bdir, "--share", share), run("admin", "--data", bdir, "relay-token", "user@example.org")];
    ok(all.every((x) => x.status !== 0 && /config\.json: relay\.accounts/.test(x.stdout + x.stderr) && !/TypeError/.test(x.stdout + x.stderr)), `config.json with relay ${JSON.stringify(relay)}: check, serve and relay-token say what's wrong with it (${all.map((x) => (x.stdout + x.stderr).slice(-160).trim()).join(" | ")})`);
  }
  for (const n of [0, -1, 1.5, "100", null]) {
    writeFileSync(join(bdir, "config.json"), JSON.stringify({ ...base, downloads_per_address: n }), { mode: 0o600 });
    const all = [run("check", "--data", bdir, "--share", share), run("serve", "--data", bdir, "--share", share)];
    ok(all.every((x) => x.status !== 0 && /config\.json: downloads_per_address is a whole number/.test(x.stdout + x.stderr)), `config.json with downloads_per_address ${JSON.stringify(n)}: check and serve say what's wrong with it`);
  }
  writeFileSync(join(bdir, "config.json"), JSON.stringify({ ...base, relay: {}, downloads_per_address: 400 }), { mode: 0o600 });
  ok(!/downloads_per_address/.test(run("check", "--data", bdir, "--share", share).stdout), "…and 400 is fine");
  ok(run("relay", "--data", bdir, "off").status === 0 && !("relay" in JSON.parse(readFileSync(join(bdir, "config.json"), "utf8"))), "…and relay off mends it");
}
server.kill("SIGTERM");
await exitOf(server);
{
  const sv = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
  let l = "";
  sv.stdout.on("data", (d) => (l += d));
  sv.stderr.on("data", (d) => (l += d));
  for (let i = 0; i < STARTS && !/Serving/.test(l) && !ended(sv); i++) await new Promise((r) => setTimeout(r, 100));
  ok(/The relay is on, for user@example\.org/.test(l) && (await relayStatus()) === 401, `started again: the relay is on, and says for whom (${l.trim()})`);
  ok(/isn't on for that account/.test(run("admin", "--data", dir, "relay-token", "admin@example.org").stderr), "relay-token for an account that isn't named: refused");
  const t = run("admin", "--data", dir, "relay-token", "user@example.org", "--label", "lab box");
  const token = t.stdout.match(/sbr_[A-Za-z0-9_-]{43}/)?.[0] ?? "";
  ok(t.status === 0 && token && t.stdout.includes(`--relay ws://site.localhost:${port}/relay --site http://site.localhost:${port}`), "relay-token: a token, and what to start the host with");
  const listed = run("admin", "--data", dir, "relay-tokens", "user@example.org").stdout;
  const id = listed.match(/^(rt\S+)\tlab box\tnot used yet$/m)?.[1] ?? "";
  ok(id && !listed.includes(token), "relay-tokens lists it, not the token");
  const { loadKeys } = await import("../../../../host/src/link/keys.ts");
  const { relayLink } = await import("../../../../host/src/link/relaylink.ts");
  const link = relayLink({ relay: `ws://site.localhost:${port}/relay`, keys: loadKeys(join(root, "host-keys")), token, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
  const linked = async (want: boolean) => { for (let i = 0; i < 100 && link.up !== want; i++) await new Promise((r) => setTimeout(r, 50)); return link.up === want; };
  ok(await linked(true), "a host registers with that token");
  const off = run("relay", "--data", dir, "off");
  ok(off.status === 0 && relayOf() === undefined && (await linked(false)) && (await relayStatus()) === 404, `relay off, the server running: the host's registration ends, the routes are 404, and the config says off (${off.stdout.trim()} ${off.stderr.trim()})`);
  link.stop();
  ok(run("admin", "--data", dir, "relay-revoke", "user@example.org", id).status === 0 && /\trevoked$/m.test(run("admin", "--data", dir, "relay-tokens", "user@example.org").stdout), "relay-revoke: listed as revoked (with the relay off too)");
  sv.kill("SIGTERM");
  await exitOf(sv);
  ok(run("relay", "--data", dir, "off").status === 0, "relay off with the server stopped");
  // (a config whose site URL isn't an origin: refused, whatever else runs)
  const nd = join(root, "relay-no-origin");
  mkdirSync(nd, { mode: 0o700 });
  writeFileSync(join(nd, "config.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "config.json"), "utf8")), public_url: "" }), { mode: 0o600 });
  const no = run("relay", "--data", nd, "on");
  ok(no.status !== 0 && /site's own origin/.test(no.stderr) && !("relay" in JSON.parse(readFileSync(join(nd, "config.json"), "utf8"))), "relay on without the site's own origin: refused, the config as it was");
  const withFlag = run("init", "--data", join(root, "relay-init"), "--admin-email", "a@example.org", "--relay");
  ok(withFlag.status === 0 && JSON.parse(readFileSync(join(root, "relay-init", "config.json"), "utf8")).relay?.accounts === "*", "init --relay (SB_RELAY=1 in the image): on, for every account");
}

// ---- admin offline (server stopped), and a crash mid-change finished at the next start (a reset left locked)
const off = run("admin", "--data", dir, "disable", "user@example.org");
ok(off.status === 0, "admin disable works with the server stopped (offline)");
ok(/user@example.org\tuser\tdisabled/.test(run("admin", "--data", dir, "list").stdout), "and it took");
{
  // (a reset locked but never finished, as a crash would leave it: pending_op set, status locked)
  const db = new Database(join(dir, "data", "share.sqlite"));
  const { lock } = await import("../auth/machine.ts");
  db.exec("PRAGMA busy_timeout = 5000");
  run("admin", "--data", dir, "enable", "user@example.org");
  lock(db, (db.query("SELECT account_id FROM selfhost_accounts WHERE email_canon = 'user@example.org'").get() as { account_id: string }).account_id, "disable", { kind: "host" });
  ok((db.query("SELECT status FROM selfhost_accounts WHERE email_canon = 'user@example.org'").get() as { status: string }).status === "locked", "(a change left locked)");
  db.close();
}
const server2 = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
let log2 = "";
server2.stdout.on("data", (d) => (log2 += d));
server2.stderr.on("data", (d) => (log2 += d));
for (let i = 0; i < STARTS && !/Serving/.test(log2) && !ended(server2); i++) await new Promise((r) => setTimeout(r, 100));
ok(/user@example.org\tuser\tdisabled/.test(run("admin", "--data", dir, "list").stdout), "the next start finished the change left by the crash");
server2.kill("SIGTERM");
await exitOf(server2);
{
  // (a reset left by a crash: the next start doesn't finish it (its one-time password would be shown to nobody); it
  // says so, the account stays locked, and the admin's reset finishes it and shows the password)
  run("admin", "--data", dir, "enable", "user@example.org");
  const db = new Database(join(dir, "data", "share.sqlite"));
  const { lock } = await import("../auth/machine.ts");
  db.exec("PRAGMA busy_timeout = 5000");
  lock(db, (db.query("SELECT account_id FROM selfhost_accounts WHERE email_canon = 'user@example.org'").get() as { account_id: string }).account_id, "reset", { kind: "host" });
  db.close();
}
const server3 = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
let log3 = "";
server3.stdout.on("data", (d) => (log3 += d));
server3.stderr.on("data", (d) => (log3 += d));
for (let i = 0; i < STARTS && !/Serving/.test(log3) && !ended(server3); i++) await new Promise((r) => setTimeout(r, 100));
ok(/1 account\(s\) left locked/.test(log3) && /user@example.org\tuser\tlocked/.test(run("admin", "--data", dir, "list").stdout), "a reset left by a crash: the next start leaves it locked and says so");
const redo = run("admin", "--data", dir, "reset", "user@example.org");
ok(redo.status === 0 && otpOf(redo.stdout) && /user@example.org\tuser\tactive\t\(password to set\)/.test(run("admin", "--data", dir, "list").stdout), "the admin's reset finishes it, and shows its one-time password");
server3.kill("SIGTERM");
await exitOf(server3);
{
  // (a server killed outright (SIGKILL: docker rm -f, a crash) leaves its control socket's file: the next start
  // removes it and serves, and admin reaches the new server through it; a non-socket at that path is refused)
  const start = async (env: Record<string, string> = {}) => {
    const sv = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    let l = "";
    sv.stdout.on("data", (d) => (l += d));
    sv.stderr.on("data", (d) => (l += d));
    for (let i = 0; i < STARTS && !/Serving/.test(l) && !ended(sv); i++) await new Promise((r) => setTimeout(r, 100));
    return { sv, log: () => l, get exited() { return exitOf(sv); } };
  };
  const a = await start();
  a.sv.kill("SIGKILL");
  await a.exited;
  ok(lstatSync(join(dir, "control.sock")).isSocket(), "(a killed server left its control socket's file)");
  // (killed while its disk-state record was armed: in the same boot the next start compares every file with the disk,
  // checks every database, and serves: disk-gate.ts.  Where check said that this disk can't be compared, it is refused)
  const same = await start();
  if (cannotCompare === null)
    ok(/files \(\d+ MB\) are on the disk as written, and every database passed integrity_check/.test(same.log()) && /Serving/.test(same.log()) && /admin@example.org\tadmin/.test(run("admin", "--data", dir, "list").stdout), "after a SIGKILL while armed, a start in the same boot compares the disk, checks and serves");
  else ok(!/Serving/.test(same.log()) && same.log().includes(`The disk couldn't be compared without a reboot: ${cannotCompare}.`) && ended(same.sv), `after a SIGKILL while armed, a start in the same boot is refused, for this disk can't be compared (${cannotCompare})`);
  same.sv.kill("SIGTERM");
  await same.exited;
  // (a disk error seen: refused in the same boot; after a reboot (a new boot id, tests only) checked, and it serves)
  const recFile = join(dir, "state", "disk-state.json");
  writeFileSync(recFile, JSON.stringify({ ...JSON.parse(readFileSync(recFile, "utf8")), state: "poisoned", reason: "test" }));
  const poisoned = await start();
  await poisoned.exited;
  ok(!/Serving/.test(poisoned.log()) && /stopped after a disk error/.test(poisoned.log()) && /reboot/.test(poisoned.log()), "after a disk error, a start in the same boot is refused");
  const b = await start({ SAGEBRUSH_TEST_BOOT_ID: crypto.randomUUID() });
  ok(/every database passed integrity_check/.test(b.log()) && /Serving/.test(b.log()) && /admin@example.org\tadmin/.test(run("admin", "--data", dir, "list").stdout), "after a reboot: checked, serving; admin reaches it through the new socket");
  b.sv.kill("SIGTERM");
  const code = await b.exited;
  const rec = JSON.parse(readFileSync(join(dir, "state", "disk-state.json"), "utf8"));
  ok(code === 0 && rec.state === "clean", "SIGTERM: a clean exit, the disk-state record clean (the next start needs no reboot)");
  // (stopped while it is still starting, its record armed already, and at the very moment it says that it serves: as clean
  // a stop, so the next start needs no comparison and no reboot)
  for (const at of ["armed", "Serving"]) {
    const early = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
    let l = "", then = "";
    const state = () => JSON.parse(readFileSync(recFile, "utf8")).state as string;
    const stop = () => { then = `${state()}, ${/Serving/.test(l) ? "serving" : "starting"}`; early.kill("SIGTERM"); };
    early.stdout.on("data", (d) => { l += d; if (at === "Serving" && !then && /Serving/.test(l)) stop(); });
    early.stderr.on("data", (d) => (l += d));
    for (const t = Date.now(); !then && !ended(early) && Date.now() - t < 60_000; ) {
      if (at === "armed" && state() === "armed") stop();
      else await new Promise((r) => setTimeout(r, 1));
    }
    if (!then) early.kill("SIGKILL");
    await exitOf(early);
    ok(then === (at === "armed" ? "armed, starting" : "armed, serving") && early.exitCode === 0 && state() === "clean", `SIGTERM ${at === "armed" ? "while the site starts" : 'as it says "Serving"'}: a clean exit, the disk-state record clean (${JSON.stringify([then, early.exitCode, early.signalCode, state(), l.slice(-300)])})`);
  }
  writeFileSync(join(dir, "control.sock"), "not a socket");
  const c2 = await start();
  await c2.exited;
  ok(!/Serving/.test(c2.log()) && /control\.sock is in the way: it isn't a socket/.test(c2.log()) && readFileSync(join(dir, "control.sock"), "utf8") === "not a socket", "a file that isn't a socket at that path is refused, and left as it was");
  ok(JSON.parse(readFileSync(join(dir, "state", "disk-state.json"), "utf8")).state === "clean", "…a start refused for a reason other than the disk leaves the record clean");
  unlinkSync(join(dir, "control.sock"));
}
{
  // (as after an upgrade: a migration of the new release not yet applied is a note, not a failure; serve applies it)
  const db = new Database(join(dir, "data", "share.sqlite"));
  // (an old-schema database: as a release before this migration left it, its table absent and unrecorded)
  db.exec("DROP TABLE selfhost_jobs");
  db.query("DELETE FROM portable_migrations WHERE name = 'site/0001_selfhost_jobs.sql'").run();
  db.close();
  const ck = run("check", "--data", dir, "--share", share);
  ok(ck.status === 0 && /^INFO 1 migration\(s\) will be applied by serve: site\/0001_selfhost_jobs\.sql$/m.test(ck.stdout) && !/^FAIL/m.test(ck.stdout), "check on an old-schema database with the new binary: passes, listing the migration serve will apply (INFO)");
  // (the upgrade goes on: serve applies them, and check is then clean)
  const server4 = spawn(process.execPath, [CLI, "serve", "--data", dir, "--share", share], { stdio: ["ignore", "pipe", "pipe"] });
  let log4 = "";
  server4.stdout.on("data", (d) => (log4 += d));
  server4.stderr.on("data", (d) => (log4 += d));
  for (let i = 0; i < STARTS && !/Serving/.test(log4) && !ended(server4); i++) await new Promise((r) => setTimeout(r, 100));
  server4.kill("SIGTERM");
  await exitOf(server4);
  const ck2 = run("check", "--data", dir, "--share", share);
  ok(/Serving/.test(log4) && ck2.status === 0 && /every migration recorded/.test(ck2.stdout), "…serve applies them at its start, and check is then clean");
}
{
  // (a migration this release doesn't know: a newer release's database, or a corrupt record: check fails)
  const db = new Database(join(dir, "data", "share.sqlite"));
  db.query("INSERT INTO portable_migrations (name, applied) VALUES ('site/9999_from_the_future.sql', 0)").run();
  db.close();
  const ck = run("check", "--data", dir, "--share", share);
  ok(ck.status !== 0 && /^FAIL the database records migrations this release doesn't know.*9999_from_the_future/m.test(ck.stdout), "check fails a database recording a migration this release doesn't know");
}

{
  // (a disk error while serve starts, after the gate recorded it: the server must end by SIGKILL, not unwind into an
  // exit that closes, and so checkpoints, what the gate holds.  A second site; the fsync shim (LD_PRELOAD) fails every
  // fsync of its share.sqlite-wal, so its first startup commit fails with SQLITE_IOERR)
  const d2 = join(root, "startup-poison");
  ok(run("init", "--data", d2, "--admin-email", "a@example.org", "--listen", `127.0.0.1:${port}`, "--public-url", `http://site.localhost:${port}`, "--listen-files", `127.0.0.1:${fport}`, "--files-url", `http://files.localhost:${fport}`).status === 0, "(a second site, for a startup disk error)");
  // (its daily jobs due from midnight UTC: startup's first tick claims the day in share.sqlite, the write that fails
  // here, at any hour; at the default hour, 09 UTC, a start before it wrote nothing there and ended at the timeout)
  const cfg2 = join(d2, "config.json");
  writeFileSync(cfg2, JSON.stringify({ ...JSON.parse(readFileSync(cfg2, "utf8")), daily_hour_utc: 0 }));
  const trigger = join(root, "startup-fsync-now");
  writeFileSync(trigger, "");
  const sv = spawnSync(process.execPath, [CLI, "serve", "--data", d2, "--share", share], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "share.sqlite-wal" } });
  rmSync(trigger);
  const rec = JSON.parse(readFileSync(join(d2, "state", "disk-state.json"), "utf8"));
  const wal = join(d2, "data", "share.sqlite-wal");
  if (sv.signal !== "SIGKILL") console.log(`(serve ended: signal ${sv.signal}, status ${sv.status}, record ${rec.state}; ${(sv.stderr ?? "").slice(-300)})`);
  ok(sv.signal === "SIGKILL" && rec.state === "poisoned", "a disk error while serve starts: recorded, then SIGKILL (never a normal exit)");
  ok(existsSync(wal) && statSync(wal).size > 0, "…its share.sqlite-wal left as it was, not checkpointed by an exit");
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
