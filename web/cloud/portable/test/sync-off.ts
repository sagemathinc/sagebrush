// A self-hosted site syncs nobody's files, and what an earlier release synced stays where it is.  A site is made by the
// real `init`; a server set up as earlier releases' `serve` was (sync for everyone) syncs a data file and stops; then
// the real `serve` runs on the same directory:
//   - its status says so in the site's words (NO_SYNC), also signed out; enable, the socket, a file up and a file down are
//     refused, and a download's link made before gives nothing;
//   - the daily jobs run, with the synced file older than the inventory's two days: the file is still in the bucket,
//     byte for byte, the account and its files as they were, and the clean-up after a membership ends hasn't begun;
//   - a new account is told the same, and gets no sync account.
//
//   bun web/cloud/portable/test/sync-off.ts <run-dir>

import { exitWithParent } from "./watchdog";
import { NO_SYNC, startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { Database } from "bun:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "cli.ts");
const GB = 2 ** 30;

if (process.argv[2] === "--earlier") {
  // (an earlier release's serve: the same directories and variables, with SYNC_ADMIT "all")
  exitWithParent();
  const dir = process.argv[3], c = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  const [hostname, port] = c.listen.split(":");
  const s = await startSyncServer({
    dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")), hostname, port: Number(port),
    auth: { mode: "builtin", origin: new URL(c.public_url).origin },
    vars: { SESSION_KEY: c.session_key, DEFAULT_LIMITS: JSON.stringify(c.default_limits), SYNC_PLAN: JSON.stringify({ ...c.default_limits, sync: { enabled: true, version_bytes: 10 * 2 ** 20, read_bytes_per_day: 10 * GB } }), SYNC_ADMIT: "all", SYNC_URL_KEY: c.url_key, AUTH_PROVIDER: "local" },
  });
  console.log(`Serving (${s.url})`);
  await new Promise(() => {});
}

const root = process.argv[2];
if (!root) throw new Error("usage: sync-off.ts <run-dir>");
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
const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
const otpOf = (s: string) => s.match(/One-time password[^:]*: ([0-9A-Z-]+)/)?.[1] ?? "";
const freePort = () => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const n = l.port;
  l.stop(true);
  return n;
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

// ---- the site, and a share directory with a one-page site
const port = freePort(), fport = freePort(), site = join(root, "site"), origin = `http://site.localhost:${port}`;
const init = run(["init", "--data", site, "--admin-email", "admin@example.org", "--public-url", origin, "--files-url", `http://files.localhost:${fport}`, "--listen", `127.0.0.1:${port}`, "--listen-files", `127.0.0.1:${fport}`]);
ok(init.status === 0, `init makes the site${init.status ? ": " + init.stderr : ""}`);
const share = join(root, "share");
mkdirSync(join(share, "site"), { recursive: true });
writeFileSync(join(share, "site", "index.html"), "<h1>home</h1>");
{
  const { buildAssetManifest } = await import("../asset-manifest.ts");
  writeFileSync(join(share, "site-manifest.json"), JSON.stringify(await buildAssetManifest(join(share, "site"))));
  new PortableDiskBucket(join(share, "engines")).seal();
}

async function start(args: string[]): Promise<{ log: () => string; stop: () => Promise<void> }> {
  const p = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 300 && !/Serving/.test(log) && p.exitCode === null; i++) await Bun.sleep(100);
  return {
    log: () => log,
    stop: async () => {
      if (p.exitCode !== null || p.signalCode !== null) return;
      const gone = new Promise((r) => p.once("exit", r));
      p.kill("SIGTERM");
      await gone;
    },
  };
}
const at = (p: string) => `http://127.0.0.1:${port}${p}`;
const base = { host: `site.localhost:${port}`, origin };
const cookieOf = (r: Response, name: string) => r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="))!;
const form = (p: string, fields: Record<string, string>, cookie = "") => fetch(at(p), { method: "POST", redirect: "manual", headers: { ...base, "content-type": "application/x-www-form-urlencoded", cookie }, body: new URLSearchParams(fields).toString() });
async function firstSignIn(email: string, otp: string, password: string): Promise<string> {
  const pending = cookieOf(await form("/auth/login", { email, password: otp }), "__Host-sb_pending");
  return cookieOf(await form("/auth/change-password", { password, confirm: password }, pending), "__Host-sb_session");
}
const call = (cookie: string, method: string, p: string, body?: string | Uint8Array, headers: Record<string, string> = {}) =>
  fetch(at("/api/sync/v1/" + p), { method, redirect: "manual", headers: { ...base, cookie, "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers }, body });
const put = (cookie: string, b: Uint8Array) => call(cookie, "PUT", `blob/${sha(b)}`, b, { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(b) });
/** The account's socket: opened, or null where it's refused */
async function socket(cookie: string): Promise<{ ask: (m: object) => Promise<Record<string, any>>; close: () => void } | null> {
  const ws = new WebSocket(at("/api/sync/v1/account").replace("http", "ws"), { headers: { ...base, cookie } } as never);
  const msgs: Record<string, any>[] = [];
  ws.onmessage = (e) => msgs.push(JSON.parse(String(e.data)));
  if (!(await new Promise<boolean>((r) => { ws.onopen = () => r(true); ws.onerror = () => r(false); ws.onclose = () => r(false); }))) return null;
  const wait = async (match: (m: Record<string, any>) => boolean) => {
    for (let i = 0; i < 1000; i++) {
      const m = msgs.find(match);
      if (m) return m;
      await Bun.sleep(10);
    }
    throw new Error(`no answer: ${JSON.stringify(msgs.slice(-3))}`);
  };
  ws.send(JSON.stringify({ t: "hello", v: 3, device: "sync-off-device-a", name: "a", index_after: 0 }));
  await wait((m) => m.t === "welcome");
  return { ask: (m) => (ws.send(JSON.stringify({ ...m, req: 7 })), wait((x) => x.req === 7)), close: () => ws.close() };
}

// ---- the earlier release: sync on, a data file synced
const file = new Uint8Array(70_000).map((_, i) => (i * 7) & 0xff);
let s = await start([import.meta.path, "--earlier", site]);
ok(/Serving/.test(s.log()), `the earlier server serves: ${s.log().slice(-600)}`);
const admin = await firstSignIn("admin@example.org", otpOf(init.stdout), "the admin's long password");
const enabled = (await (await call(admin, "POST", "enable", "{}")).json()) as Record<string, unknown>;
ok(enabled.state === "active", `sync is on there (${JSON.stringify(enabled)})`);
ok((await put(admin, file)).status === 201, "a file's bytes go up");
{
  const w = await socket(admin);
  const a = await w!.ask({ t: "ops", ops: [{ dseq: 1, t: 1, by: "person", op: "create", path: "/data.csv", kind: "file", fid: "0123456789abcdef", sha256: sha(file), size: file.length }] });
  ok(a.t === "ack" && a.ops?.[0]?.seq === 1, `the file is listed (${JSON.stringify(a).slice(0, 200)})`);
  w!.close();
}
await s.stop();

// ---- what is stored, read from the disk with the server stopped
const objects = join(site, "data", "objects", "SyncAccount");
const read = (f: string, sql: string) => {
  const db = new Database(f, { readonly: true });
  try {
    return db.query(sql).all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
};
const accountFiles = () => readdirSync(objects).filter((f) => f.endsWith(".sqlite")).sort();
/** Every table of the synced account's database but its own bookkeeping of plan checks; the sync rows of the site's */
const stored = () => {
  const f = join(objects, accountFiles()[0]);
  const tables = read(f, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => String(r.name));
  return {
    account: JSON.stringify(tables.filter((t) => t !== "meta" && !t.startsWith("_")).map((t) => [t, read(f, `SELECT * FROM "${t}"`)]), (_k, v) => (v instanceof Uint8Array ? sha(v) : v)),
    meta: Object.fromEntries(read(f, "SELECT k, v FROM meta").map((r) => [String(r.k), r.v])),
    registered: JSON.stringify(read(join(site, "data", "share.sqlite"), "SELECT * FROM sync_accounts")),
    bucket: read(join(site, "bucket", "index.sqlite"), "SELECT key, id, size, etag FROM objects ORDER BY key").map((r) => ({ ...r, key: new TextDecoder().decode(r.key as Uint8Array) })),
  };
};
const before = stored();
ok(before.meta.state === "active" && before.bucket.length === 1 && before.bucket[0].size === file.length && before.account.includes("data.csv"), `one account, one stored file, listed (${JSON.stringify([before.meta.state, before.bucket])})`);
// (the file three days old, past the age at which the inventory may delete one that no account knows; the daily jobs due
// at any hour)
{
  const db = new Database(join(site, "bucket", "index.sqlite"));
  db.query("UPDATE objects SET uploaded = uploaded - 3 * 86400000").run();
  db.close();
  const f = join(site, "config.json");
  writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), daily_hour_utc: 0 }, null, 2));
}

// ---- this release's own serve
s = await start([CLI, "serve", "--data", site, "--share", share]);
ok(/Serving/.test(s.log()), `serve starts on it: ${s.log().slice(-600)}`);
const statusOf = async (cookie: string) => {
  const r = await call(cookie, "GET", "status");
  return { code: r.status, body: (await r.json()) as Record<string, unknown> };
};
const says = (x: { code: number; body: Record<string, unknown> }) => x.code === 200 && Object.entries(NO_SYNC).every(([k, v]) => x.body[k] === v);
const refused = async (cookie: string, who: string) => {
  const st = await statusOf(cookie);
  ok(says(st) && /^[0-9a-f]{64}$/.test(String(st.body.account)), `${who}: the status says that this site doesn't sync (${JSON.stringify(st)})`);
  const other = new TextEncoder().encode("another file");
  const codes = {
    enable: (await call(cookie, "POST", "enable", "{}")).status,
    up: (await put(cookie, other)).status,
    down: (await call(cookie, "GET", `blob/${sha(file)}`)).status,
    check: (await call(cookie, "POST", "blobs/check", JSON.stringify({ blobs: [{ address: sha(other), ct_sha256: sha(other), size: other.length }] }))).status,
  };
  ok(Object.values(codes).every((c) => c === 403), `${who}: turning it on, a file up and a file down are refused (${JSON.stringify(codes)})`);
  ok((await socket(cookie)) === null, `${who}: no sync socket opens`);
};
ok((await fetch(at("/api/share/me"), { headers: { ...base, cookie: admin } })).status === 200, "the person who synced is still signed in");
await refused(admin, "who synced before");
const made = run(["admin", "--data", site, "create", "new@example.org"]);
await refused(await firstSignIn("new@example.org", otpOf(made.stdout), "the new one's long password"), "a new account");
{
  for (const [who, h] of [["signed out", base], ["a session that has ended", { ...base, cookie: "__Host-sb_session=" + admin.split("=")[1].replace(/^./, (c) => (c === "A" ? "B" : "A")) }]] as const) {
    const r = await fetch(at("/api/sync/v1/status"), { headers: h }), me = (await fetch(at("/api/share/me"), { headers: h })).status;
    ok(me === 401 && says({ code: r.status, body: (await r.json()) as Record<string, unknown> }), `${who}: the same words, not to sign in for it (${r.status}; who it is: ${me})`);
  }
  ok((await fetch(at("/api/sync/v1/enable"), { method: "POST", headers: { ...base, "content-type": "application/json" }, body: "{}" })).status === 401, "signed out: everything else asks to sign in, as before");
}
// (a download's link made by the earlier release, and still in its five minutes: signed with the site's own key, as
// web/cloud/sync/server.ts does)
{
  const key = String(before.bucket[0].key), exp = Date.now() + 4 * 60_000;
  const sig = createHmac("sha256", JSON.parse(readFileSync(join(site, "config.json"), "utf8")).url_key).update(`p\n${key}\n${exp}`).digest("hex");
  const link = `/p/${key}?exp=${exp}&sig=${sig}`;
  const r = await fetch(`http://127.0.0.1:${fport}${link}`, { headers: { host: `files.localhost:${fport}` } }), b = new Uint8Array(await r.arrayBuffer());
  ok(/^s\/[0-9a-f]{32}\/[0-9a-f]{36}$/.test(key) && r.status === 404 && b.length < 100, `a link made before the upgrade gives nothing (${r.status}, ${b.length} bytes)`);
}
// (the daily jobs, finished)
const job = () => read(join(site, "data", "share.sqlite"), "SELECT last_success_at, last_error FROM selfhost_jobs WHERE job = 'site'")[0];
for (let i = 0; i < 300 && !job()?.last_success_at && !job()?.last_error; i++) await Bun.sleep(100);
ok(job()?.last_success_at && !job()?.last_error, `the daily jobs ran (${JSON.stringify(job())})`);
await s.stop();

// ---- after it: everything stored is as it was
const after = stored();
ok(accountFiles().length === 1, "no sync account was made for the new person");
ok(JSON.stringify(after.bucket) === JSON.stringify(before.bucket), `the bucket holds the same file (${JSON.stringify(after.bucket)})`);
{
  const got = await new PortableDiskBucket(join(site, "bucket")).get(String(before.bucket[0].key));
  ok(got && sha(new Uint8Array(await got.arrayBuffer())) === sha(file), "byte for byte");
}
ok(after.account === before.account, "the account's list of files, and all it keeps of them, are unchanged");
ok(after.registered === before.registered, `its registration too (${after.registered})`);
ok(after.meta.state === "active" && !["readonly_since", "readonly_received", "purge_after"].some((k) => k in after.meta), `the clean-up after a membership ends hasn't begun (${JSON.stringify(after.meta)})`);

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
