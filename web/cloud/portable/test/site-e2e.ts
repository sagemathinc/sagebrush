// The whole site on the portable server (design selfhost-package-design.md r2, a reviewer's invariants 1c), over real HTTP
// on two hostnames, site.localhost and files.localhost:
//   - each listener answers only its own host (421 otherwise), with no fallback either way;
//   - the files Worker never receives a Cookie or Authorization header, whatever is sent;
//   - every state-changing family the site exposes (built-in sign-in and the admin page, sharing, sync HTTP, admin, the
//     sync WebSocket) refuses a request whose Origin is the files origin, before any change to the database;
//   - a sign-out with both a normal and a pending cookie reaches the site's own entry exactly once, revokes the socket
//     and clears both cookies;
//   - the static assets first, then the site's entry; engines, library chunks and package sets from ENGINES.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/site-e2e.ts <run dir>   (after web/build.ts)
import { mkdirSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import type { GateTestHooks } from "../disk-gate";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { bootstrap } from "../auth/store";
import { makeOtp, makeVerifier, normalizeOtp } from "../auth/password";

const dir = process.argv[2];
if (!dir) throw new Error("usage: site-e2e.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets/docs", "data", "state"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};

// ---- the fixture: a few assets, and engines, a lib chunk and a package set in ENGINES
writeFileSync(join(dir, "assets/index.html"), "<h1>home</h1>");
writeFileSync(join(dir, "assets/docs/index.html"), "<p>docs</p>");
writeFileSync(join(dir, "assets/404.html"), "<p>404</p>");
writeFileSync(join(dir, "assets/_headers"), "/*\n  X-Content-Type-Options: nosniff\n/\n  Content-Security-Policy: default-src 'self'\n");
const engines = new PortableDiskBucket(join(dir, "engines"));
const ENGINE = "0123456789abcdef0123";
await engines.put(`engine/${ENGINE}/manifest.json`, JSON.stringify({ files: { "e.js": { headers: { "Content-Type": "text/javascript" } } } }));
await engines.put(`engine/${ENGINE}/e.js`, "engine();");
const chunk = JSON.stringify({ chunk: 1 });
const chunkName = `grp.src.${createHash("sha256").update(chunk).digest("hex").slice(0, 16)}.json`;
await engines.put(`lib/${chunkName}`, chunk);
const pkg = JSON.stringify({ pkg: 1 });
const pkgHash = createHash("sha256").update(pkg).digest("hex");
await engines.put(`pkg/${pkgHash}.json`, pkg);

const free = () => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = l.port;
  l.stop(true);
  return p;
};
const port = free(), fport = free();
const origin = `http://site.localhost:${port}`, filesOrigin = `http://files.localhost:${fport}`;
const seen: Request[] = [];
let diskFault: GateTestHooks["fault"];
const s = await startSyncServer({
  // (kill: a stopped site ends its process, this one)
  diskHooks: { fault: (where, what) => diskFault?.(where, what), kill: () => {} },
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin },
  site: { origin, filesOrigin, assets: new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets"))), engines, filesPort: fport, dailyHourUtc: 24, onFilesRequest: (r) => seen.push(r) },
  vars: {
    SESSION_KEY: "site-e2e", SYNC_URL_KEY: "u", SYNC_ADMIT: "all",
    DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }),
    SYNC_PLAN: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } }),
  },
});
const db = s.d1.db;
const at = (p: string, o = origin) => new URL(p, o).toString();
const cookieOf = (r: Response, name: string) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="));
const post = (p: string, fields: Record<string, string>, cookie = "", from = origin) =>
  fetch(at(p), { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: from, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
const otpIn = async (r: Response) => (await r.text()).match(/class="otp">([0-9A-Z-]+)</)?.[1] ?? null;

// ---- the admin, signed in (one-time password, the forced change)
const ADMIN = "admin@example.org", APW = "the admin's long password";
const otp0 = makeOtp();
bootstrap(db, ADMIN, (await makeVerifier(normalizeOtp(otp0)))!);
let r = await post("/auth/login", { email: ADMIN, password: otp0 });
const pend0 = cookieOf(r, "__Host-sb_pending")!;
r = await post("/auth/change-password", { password: APW, confirm: APW }, pend0);
const admin = cookieOf(r, "__Host-sb_session")!;
ok(admin && (await fetch(at("/api/share/me"), { headers: { cookie: admin } })).status === 200, "the admin is signed in on site.localhost");

let bigLink = "";
// ---- a synced data file, through the site: sync on, a blob PUT (the sync Worker pipes it through FixedLengthStream,
// a Workers global the runtime provides), then read back through the files origin
{
  const { PortableFixedLengthStream } = await import("../workers-shim.ts");
  const through = async (n: number, bytes: number) => {
    try {
      await new Response(new Response(new Uint8Array(bytes)).body!.pipeThrough(new PortableFixedLengthStream(n))).arrayBuffer();
      return "ok";
    } catch (e) {
      return (e as Error).message;
    }
  };
  ok((await through(5, 5)) === "ok" && /more than its 5 bytes/.test(await through(5, 6)) && /4 bytes, not 5/.test(await through(5, 4)), "FixedLengthStream: exactly its length passes; one more or one fewer errors");
  const en = await fetch(at("/api/sync/v1/enable"), { method: "POST", headers: { cookie: admin, origin, "content-type": "application/json" }, body: "{}" });
  ok(en.status === 200, `sync turns on (${en.status})`);
  const blob = new Uint8Array(70_000).map((_, i) => (i * 7) & 0xff);
  const sha = createHash("sha256").update(blob).digest("hex");
  const put = await fetch(at(`/api/sync/v1/blob/${sha}`), { method: "PUT", headers: { cookie: admin, origin, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha }, body: blob });
  ok(put.status === 201, `a data file's bytes PUT through the site are stored (${put.status} ${put.status === 201 ? "" : (await put.text()).slice(0, 120)})`);
  const wrong = await fetch(at(`/api/sync/v1/blob/${"0".repeat(64)}`), { method: "PUT", headers: { cookie: admin, origin, "content-type": "application/octet-stream", "x-sb-ct-sha256": "0".repeat(64) }, body: blob });
  ok(wrong.status === 400, `…and bytes that don't match their declared SHA-256 (x-sb-ct-sha256) are refused (${wrong.status})`);
  // (read back: the site answers a signed link on the files origin, which serves the very bytes)
  const g = await fetch(at(`/api/sync/v1/blob/${sha}`), { redirect: "manual", headers: { cookie: admin, origin } });
  const loc = g.headers.get("location") ?? "";
  const whole = loc.startsWith(filesOrigin + "/") ? await fetch(loc) : null;
  const back = whole ? new Uint8Array(await whole.arrayBuffer()) : new Uint8Array(0);
  ok(g.status === 303 && back.length === blob.length && createHash("sha256").update(back).digest("hex") === sha, `…and read back through the files origin, the same bytes (${g.status}, ${back.length} bytes)`);
  // (the workspace refuses a download that doesn't state its size: stated for a whole file, a range and HEAD, and the
  // size of the bytes really sent, from an empty file to one of a few MB)
  const length = (r: Response) => r.headers.get("content-length");
  const link = async (b: Uint8Array) => {
    const h = createHash("sha256").update(b).digest("hex");
    const p = await fetch(at(`/api/sync/v1/blob/${h}`), { method: "PUT", headers: { cookie: admin, origin, "content-type": "application/octet-stream", "x-sb-ct-sha256": h }, body: b });
    if (p.status !== 201 && p.status !== 200) return `PUT ${p.status}`;
    return (await fetch(at(`/api/sync/v1/blob/${h}`), { redirect: "manual", headers: { cookie: admin, origin } })).headers.get("location") ?? "none";
  };
  for (const n of [0, 1, 1025, 70_000, 3_000_000]) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 13 + (i >> 8)) & 0xff);
    const l = await link(b);
    if (!l.startsWith(filesOrigin + "/")) { ok(false, `a file of ${n} bytes is stored and has a link (${l})`); continue; }
    const w = await fetch(l, { headers: { "accept-encoding": "gzip, br, zstd" } }), wb = new Uint8Array(await w.arrayBuffer());
    ok(w.status === 200 && length(w) === String(n) && Buffer.compare(wb, b) === 0 && !w.headers.has("content-encoding"), `a file of ${n} bytes: whole, its size stated, never compressed on the way (${w.status}, ${length(w)}, ${wb.length})`);
    const t = await fetch(l, { method: "HEAD" });
    ok(t.status === 200 && length(t) === String(n), `…HEAD states its size too (${t.status}, ${length(t)})`);
    if (n < 1025) continue;
    const q = await fetch(l, { headers: { range: `bytes=7-${n - 9}` } }), qb = new Uint8Array(await q.arrayBuffer());
    ok(q.status === 206 && length(q) === String(n - 15) && q.headers.get("content-range") === `bytes 7-${n - 9}/${n}` && Buffer.compare(qb, b.subarray(7, n - 8)) === 0, `…a range states its own (${q.status}, ${length(q)}, ${qb.length})`);
    const past = await fetch(l, { headers: { range: `bytes=${n}-` } });
    ok(past.status === 416 && (await past.arrayBuffer()).byteLength === 0, `…a range past its end: 416 (${past.status})`);
  }
  // (a file on the disk shorter or longer than the index says: the download fails, never ends as if whole)
  const odd = new Uint8Array(200_003).fill(5), ol = await link(odd);
  const data = join(dir, "bucket", "data"), f = readdirSync(data).map((x) => join(data, x)).find((x) => statSync(x).size === odd.length)!;
  const failed = async (l: string) => {
    try {
      const r = await fetch(l, { signal: AbortSignal.timeout(10_000) });
      return `${r.status}, ${(await r.arrayBuffer()).byteLength} bytes, as if whole`;
    } catch (e) {
      return (e as Error).name === "TimeoutError" ? "hangs" : null;
    }
  };
  truncateSync(f, 150_000);
  const cut = await failed(ol);
  ok(cut === null, `a file cut short on the disk: its download fails (${cut})`);
  writeFileSync(f, odd);
  ok((await (await fetch(ol)).arrayBuffer()).byteLength === odd.length, "…and whole again, it is served");
  bigLink = await link(new Uint8Array(3_000_001).fill(9));
}

// ---- the site: assets first, then the site's entry; ENGINES
const g = async (p: string) => fetch(at(p), { redirect: "manual" });
r = await g("/");
ok(r.status === 200 && (await r.text()).includes("home") && r.headers.get("content-security-policy") === "default-src 'self'", "/ is the asset, with its _headers");
ok((await g("/docs")).headers.get("location") === "/docs/", "/docs redirects to /docs/ (auto-trailing-slash)");
r = await g("/nope");
ok(r.status === 404 && (await r.text()).includes("404"), "an unknown path: the 404 page");
r = await g(`/engine/${ENGINE}/e.js`);
ok(r.status === 200 && (await r.text()) === "engine();" && r.headers.get("access-control-allow-origin") === "*", "an engine file from ENGINES");
r = await g(`/lib/${chunkName}`);
ok(r.status === 200 && (await r.text()) === chunk, "a library chunk from ENGINES, by its hash");
r = await g(`/pkg/${pkgHash}.json`);
ok(r.status === 200 && (await r.text()) === pkg, "a package file from ENGINES, by its hash");
ok((await g(`/engine/${ENGINE}/missing.js`)).status === 404, "an engine file the manifest doesn't list: 404");

// ---- each listener answers only its own host
const raw = (p: string, host: string, toPort: number) => fetch(`http://127.0.0.1:${toPort}${p}`, { headers: { host }, redirect: "manual" });
ok((await raw("/", `evil.example:${port}`, port)).status === 421, "the site listener refuses another host (421)");
ok((await raw("/", `files.localhost:${fport}`, port)).status === 421, "…and the files host");
ok((await raw("/", `site.localhost:${port}`, fport)).status === 421, "the files listener refuses the site's host: no fallback to the site");
ok((await raw("/auth/login", `site.localhost:${fport}`, fport)).status === 421, "…for any route");
ok((await raw("/", `evil.example:${fport}`, fport)).status === 421, "…and any other host");

// ---- the files Worker never receives credentials
seen.length = 0;
await fetch(at("/p/not-a-token", filesOrigin), { headers: { cookie: admin + "; other=1", authorization: "Bearer x" } });
await fetch(`http://127.0.0.1:${fport}/s/x`, { headers: { host: `files.localhost:${fport}`, cookie: admin } });
ok(seen.length === 2 && seen.every((q) => !q.headers.has("cookie") && !q.headers.has("authorization")), "the files Worker gets no Cookie and no Authorization header, whatever the request carries");
ok(seen.every((q) => new URL(q.url).origin === filesOrigin), "…and sees its own public origin");

// ---- every state-changing family refuses Origin: <files origin>, before any change
{
  const changes = () => Number((db.query("SELECT total_changes() AS n").get() as { n: number }).n);
  const before = changes();
  const json = (p: string, body: unknown, cookie = admin) => fetch(at(p), { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: filesOrigin, cookie }, body: JSON.stringify(body) });
  const cases: [string, () => Promise<Response>][] = [
    ["sign-in (POST /auth/login)", () => post("/auth/login", { email: ADMIN, password: APW }, "", filesOrigin)],
    ["a password change (POST /auth/password)", () => post("/auth/password", { current: APW, password: "x".repeat(20), confirm: "x".repeat(20) }, admin, filesOrigin)],
    ["a forced change (POST /auth/change-password)", () => post("/auth/change-password", { password: "x".repeat(20), confirm: "x".repeat(20) }, admin, filesOrigin)],
    ["the admin page (POST /site-admin/accounts)", () => post("/site-admin/accounts", { email: "made@example.org", action: "create" }, admin, filesOrigin)],
    ["sign-out (POST /auth/logout)", () => post("/auth/logout", {}, admin, filesOrigin)],
    ["sharing (POST /api/share/v1/collections)", () => json("/api/share/v1/collections", { title: "x" })],
    ["sharing (DELETE /api/share/v1/collections/x)", () => fetch(at("/api/share/v1/collections/x"), { method: "DELETE", headers: { origin: filesOrigin, cookie: admin } })],
    ["sync (POST /api/sync/v1/enable)", () => json("/api/sync/v1/enable", {})],
  ];
  for (const [what, send] of cases) {
    const c0 = changes();
    const res = await send();
    ok(res.status === 403, `${what} with Origin: the files origin is refused, 403 (${res.status})`);
    ok(changes() === c0, `…and changed nothing in the database`);
  }
  // (sync's former CoCalc-signed admin routes are removed: 404 here, from the files origin and from the site's own alike)
  for (const p of ["/api/admin/limits", "/api/admin/purge", "/api/admin/sync-reset"]) {
    const c0 = changes();
    const a = await json(p, {});
    const b = await fetch(at(p), { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin, cookie: admin }, body: "{}" });
    ok(a.status === 404 && b.status === 404 && changes() === c0, `sync admin (POST ${p}): unreachable on a self-hosted site, from either origin (${a.status}, ${b.status}), nothing changed`);
  }
  const ws = await fetch(at("/api/sync/v1/account"), { headers: { cookie: admin, origin: filesOrigin, upgrade: "websocket", connection: "upgrade", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-version": "13" } });
  ok(ws.status !== 101, `the sync WebSocket refuses Origin: the files origin (${ws.status})`);
  ok(changes() === before, "the whole matrix changed nothing");
  ok((await fetch(at("/api/share/me"), { headers: { cookie: admin } })).status === 200, "the admin's session is still live afterwards (the refused sign-out did nothing)");
}

// ---- a sign-out with both cookies: through the site's entry exactly once; socket revoked; both cookies cleared
{
  r = await post("/site-admin/accounts", { email: "both@example.org", action: "create" }, admin);
  const o1 = await otpIn(r);
  r = await post("/auth/login", { email: "both@example.org", password: o1! });
  const p1 = cookieOf(r, "__Host-sb_pending")!;
  const BPW = "both cookies long password";
  r = await post("/auth/change-password", { password: BPW, confirm: BPW }, p1);
  const n = cookieOf(r, "__Host-sb_session")!;
  const en = await fetch(at("/api/sync/v1/enable"), { method: "POST", headers: { cookie: n, origin, "content-type": "application/json" }, body: "{}" });
  const ws = new WebSocket(at("/api/sync/v1/account").replace("http", "ws"), { headers: { cookie: n, origin } } as never);
  const closed = new Promise<number>((res) => ws.addEventListener("close", (e) => res((e as CloseEvent).code)));
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  ok(en.status === 200 && ws.readyState === 1, "an account with a session and an open sync socket");
  r = await post("/site-admin/accounts", { email: "both2@example.org", action: "create" }, admin);
  const o2 = await otpIn(r);
  const p2 = cookieOf(await post("/auth/login", { email: "both2@example.org", password: o2! }), "__Host-sb_pending")!;
  const calls = s.counters.siteEntry;
  r = await post("/auth/logout", {}, `${n}; ${p2}`);
  ok(s.counters.siteEntry - calls === 1, `the sign-out reached the site's own entry exactly once (${s.counters.siteEntry - calls})`);
  const sc = r.headers.getSetCookie?.() ?? [];
  const cleared = (name: string) => sc.some((c) => c.startsWith(name + "=;") || (c.startsWith(name + "=") && /Max-Age=0\b/i.test(c)));
  ok(cleared("__Host-sb_session") && cleared("__Host-sb_pending"), "both cookies cleared");
  const code = await Promise.race([closed, Bun.sleep(5000).then(() => "timeout")]);
  ok(code === 4401, `the socket was revoked (${code})`);
  ok((await fetch(at("/api/share/me"), { headers: { cookie: n } })).status === 401, "the normal session is gone");
}

// ---- the disk fails part of the way through a file (last: it stops the site): the download fails, never looks whole, and
// from then on both origins refuse
{
  let reads = 0;
  diskFault = (where, what) => {
    if (where === "bucket" && what?.startsWith("read ") && ++reads === 3) throw Object.assign(new Error("EIO (test)"), { code: "EIO" });
  };
  let got = 0, how = "ended as if whole", stated: string | null = null;
  try {
    const w = await fetch(bigLink);
    stated = w.headers.get("content-length");
    for await (const b of w.body!) got += b.byteLength;
  } catch {
    how = "failed";
  }
  ok(reads === 3 && how === "failed" && stated === "3000001" && got < 3_000_001, `a disk error in the middle of a file: its download ${how}, after ${got} of the ${stated} bytes stated`);
  const after = [(await fetch(bigLink)).status, (await fetch(at("/api/share/me"))).status];
  ok(after.join() === "503,503", `…and the site has stopped, on both origins (${after})`);
}

s.daily?.stop();
s.server.stop(true);
s.filesServer?.stop(true);
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
