// ci: web-sync.5 order=24 chrome
// The web path to a machine, end to end (E2E-2; the run William did by hand on DEV, Dec 9 2026, planb): the keys page
// pairs a REAL user-mode host and turns on its notebooks and terminals; the host takes that grant by its own poll; then
// the notebook page at the DEV site origin runs a kernel on the host, and the hosts page opens a terminal there, both
// through the real /agents/fleet/host.js (web/dist, host-session.ts: no stand-in module). Everything a person does is
// done in headless Chromium under the real names, each served here over TLS (a certificate made for the run, Chromium's
// host-resolver rules mapping them to this process): the keys page at https://keys-dev.sagebrush.space/fleet/, the site
// at https://dev.sagebrush.space (web/dist through web/serve.py, its own headers), a stranger at https://evil.test.
//   - the service: the REAL fleet Worker (web/cloud/fleet/test-entry.ts over server.ts) on Miniflare with FLEET_DB (D1,
//     every migration). Only the session is a stand-in: the front adds test-entry's x-test-account / x-test-reauth-ms
//     (a fresh sign-in) to both origins' /api/fleet/ requests, and x-test-signer (the SignerGate's deps) to the keys
//     origin's only, as the deployed signer gate gives them.
//   - the host: sagebrush-agent v0.8.19-dev.fae1e97 (the build planb ran), its published npm tarball fetched by its
//     pinned SHA-256 (AGENT_TGZ=<file> uses a local copy, checked the same), run in this process as E2E-1 runs it
//     (agent test/fleet-host-web-path-e2e.test.mjs): pairCommand, then hostRun with userDeps, its fetch the Worker. Its
//     kernel is this repository's `sagebrush --gateway-fd` (build/cli/pyjs.cjs), its terminal bun and a real shell.
//     Its listener is on loopback; its signed candidates list names a quick tunnel, wss://planb-e2e.trycloudflare.com
//     (a name the notebook page's CSP admits, as planb's was), where a TLS front here (the tunnel's stand-in) passes
//     the bytes to the listener unchanged, Origin included.
// The run:
//   1. the keys page: Create my fleet; the hosts page (dev origin): Allow this browser, Allow in the keys popup (a bind);
//   2. `host pair`: its code typed on the keys page, the fingerprint shown is the host's, Approve. The page's own
//      Turn on right after is answered 503 by the front (a lost answer), so the host is paired with NO grant;
//   3. negative: the notebook page ?host=<id> opens the host's channel through host.js and the host's handshake refuses
//      it (no grant: the site sends host_gen 0, which the host refuses as bad_form); a page at https://evil.test opening
//      the same well-formed channel URL is refused before the upgrade (404), unseen by the handshake; the machine's card
//      on the hosts page offers Open notebook and no Terminal action;
//   4. the keys page's "Turn on notebooks and terminals" (grantHostEngine: host_engine, gen 1), and the host's own poll
//      applying it (its grants/accepted hint), with no open meanwhile;
//   5. the notebook page's Retry: "Runs on planb-e2e", a person's Run of 2+3 shows 5 (the host's kernel stream opened);
//      the hosts page's terminal, opened as a person does: the machine's card (its name clicked in the hosts list) now
//      offers a Terminal action, and clicking it opens #terminal/<host>, where echo E2E$((40+2))WEB shows E2E42WEB;
//   6. SIGTERM's drain: the host exits 0.
// About 70-100 s, most of it the host's own grant poll (every 60 s); no step waits on time, only on a condition. Linux
// only (the host is); it fetches the agent's tarball from GitHub unless AGENT_TGZ is set.
//   pnpm install && pnpm run build && node scripts/build-cli.mjs && bun web/build.ts && scripts/ci-npm-ci.sh web/site
//   node web/cloud/fleet/test-web-path-e2e.mjs        (CHROME=... another browser; AGENT_TGZ=... the agent's tarball)
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer as httpsServer } from "node:https";
import { createRequire } from "node:module";
import { connect as netConnect, createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { connect as tlsConnect, createServer as tlsServer } from "node:tls";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { devtoolsPort, freePort, startServe } from "../../test-port.mjs";
import { PAGE_CSS, PAGE_HTML, PAGE_JS } from "../../cloud/keys/page.gen.ts";
import { PAGE_CSP } from "../../cloud/keys/keys.ts";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "../../..");
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const tick = () => new Promise((r) => { setTimeout(r, 50); });
/** Wait on a condition (never on time alone): f() is asked again every 50 ms until it holds, or `ms` passes. */
/** Set when the run can't go on (Chromium exited): every wait then ends at once with it. */
let fatal = null;
/** Wait on a condition (never on time alone): f() is asked again every 50 ms until it holds, or `ms` passes. A pending
 *  f() never outlasts the deadline (it is raced against it), and `fatal` ends the wait at once. */
const until = async (f, ms, what) => {
  const end = Date.now() + ms;
  for (;;) {
    if (fatal) throw fatal;
    let timer;
    const late = Symbol("late");
    const deadline = new Promise((r) => { timer = setTimeout(() => r(late), Math.max(0, end - Date.now())); });
    const got = await Promise.race([Promise.resolve().then(f), deadline]).finally(() => clearTimeout(timer));
    if (fatal) throw fatal;
    if (got !== late && got) return;
    if (got === late || Date.now() > end) throw new Error(`timed out: ${what}`);
    await tick();
  }
};
const t0 = Date.now();
/** A migration's statements: split on ";", except inside a trigger's BEGIN ... END (as test-fleet.mjs splits them). */
function statementsOfSql(src) {
  const out = []; let cur = "", depth = 0;
  for (const part of src.replace(/--[^\n]*/g, "").split(";")) {
    cur = cur ? `${cur};${part}` : part;
    depth += (part.match(/\bBEGIN\b/gi) ?? []).length;
    if (/^\s*END\s*$/i.test(part)) depth--;
    if (depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
  }
  return out;
}

const AUD = "https://dev.sagebrush.space", SITE = AUD, SIGNER = "https://keys-dev.sagebrush.space", EVIL = "https://evil.test";
const TUNNEL = "planb-e2e.trycloudflare.com", NAME = "planb-e2e", ACCOUNT = "acct-e2e2";
// (the pin, in its own data file: ci.yml reads it too, for the cache's key (#16090), and a workflow may name a data file
//  but not this test, whose header says how CI runs it)
const AGENT = JSON.parse(readFileSync(new URL("./e2e2-agent-pin.json", import.meta.url), "utf8"));
if (typeof AGENT.version !== "string" || !/^[0-9A-Za-z.+-]{1,64}$/.test(AGENT.version) || typeof AGENT.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(AGENT.sha256)) throw new Error("e2e2-agent-pin.json: expected {version, sha256 (64 hex)}");
const AGENT_URL = `https://github.com/sagemathinc/sagebrush-agent/releases/download/v${AGENT.version}/sagebrush-agent-${AGENT.version}.tgz`;
// (#16090: the release download is GitHub's, and a 403 (rate limit), a 429 or a 5xx from it, or a network error, is
//  GitHub's moment, not this test's: tried again, 5 times in all, waiting 2, 4, 8 and 16 s between, before the run
//  fails, saying so.  Only a real hash mismatch, below, fails it at once.  CI keeps the checked copy between runs
//  (ci.yml's cache of the test cache folder, keyed by e2e2-agent-pin.json's sha256), so a download is needed only when
//  the pin moves.
//  E2E2_FAIL_DOWNLOADS=n: the first n attempts answer 403, this retry's own test.)
const TRANSIENT = (status) => status === 403 || status === 408 || status === 429 || status >= 500;
async function fetchPinned(url, tries = 5) {
  let failSim = Number(process.env.E2E2_FAIL_DOWNLOADS ?? 0);
  const seen = [];
  for (let i = 1; ; i++) {
    let why;
    try {
      const r = failSim-- > 0 ? { ok: false, status: 403 } : await fetch(url);
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (!TRANSIENT(r.status)) throw new Error(`${url}: ${r.status}`);
      why = String(r.status);
    } catch (e) {
      if (/^https:\/\/\S+: \d+$/.test(e.message)) throw e;
      why = e.message;
    }
    seen.push(why);
    if (i >= tries) throw new Error(`${url}: failed ${tries} times (${seen.join(", ")}; GitHub's release download: a CI rerun gets it, then the cache keeps it)`);
    console.log(`note the agent's tarball: ${why} from GitHub (try ${i} of ${tries}); trying again in ${2 ** i} s`);
    await new Promise((r) => setTimeout(r, 2 ** i * 1000));
  }
}
const PYJS = join(root, "build", "cli", "pyjs.cjs");
const BUN = (process.env.PATH ?? "").split(delimiter).filter((d) => d.startsWith("/")).map((d) => join(d, "bun")).find((p) => existsSync(p));
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);

const tmp = mkdtempSync(join(tmpdir(), "sb-web-path-e2e-"));
const cleanup = [];
/** How many times the host is started before its listener's failure to bind ends the run. */
const HOST_STARTS = 3;
/** A free loopback port below the kernel's ephemeral range (Linux: ip_local_port_range), so that nothing in this job is
 *  given it by connect() or listen(0) before the host binds it; elsewhere, or if none is found, freePort()'s. */
async function stablePort() {
  let lo = 0;
  try { lo = Number(readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8").trim().split(/\s+/)[0]); } catch { /* (not Linux) */ }
  if (!(lo > 11000)) return freePort();
  for (let i = 0; i < 50; i++) {
    const port = 10000 + Math.floor(Math.random() * (lo - 10000));
    const srv = createNetServer();
    const free = await new Promise((r) => { srv.once("error", () => r(false)); srv.listen(port, "127.0.0.1", () => r(true)); });
    if (free) { await new Promise((r) => srv.close(() => r())); return port; }
  }
  return freePort();
}
/** Hold a loopback port from another process (the guard's test), as the job's other processes did; close() ends it. */
async function holdPort(port) {
  const child = spawn(process.execPath, ["-e", `require("node:net").createServer((c) => c.destroy()).listen(${port}, "127.0.0.1", () => console.log("held"))`], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((r, j) => { child.stdout.on("data", (b) => { if (/held/.test(String(b))) r(); }); child.once("exit", (c) => j(new Error(`the port holder exited (${c})`))); });
  return { close: () => new Promise((r) => { child.once("exit", () => r()); child.kill("SIGKILL"); }) };
}
/** Whether this process holds a LISTEN socket on 127.0.0.1:port (Linux: /proc/net/tcp's inodes against this process's
 *  descriptors), or null where that can't be read. */
function boundHere(port) {
  let table;
  try { table = readFileSync("/proc/net/tcp", "utf8"); } catch { return null; }
  const want = `0100007F:${port.toString(16).toUpperCase().padStart(4, "0")}`;
  const inodes = new Set(table.split("\n").slice(1).map((l) => l.trim().split(/\s+/)).filter((f) => f[1] === want && f[3] === "0A").map((f) => f[9]));
  if (!inodes.size) return false;
  let fds;
  try { fds = readdirSync("/proc/self/fd"); } catch { return null; }
  for (const fd of fds) { let t; try { t = readlinkSync(`/proc/self/fd/${fd}`); } catch { continue; } const m = /^socket:\[(\d+)\]$/.exec(t); if (m && inodes.has(m[1])) return true; }
  return false;
}
let chrome = null, serve = null;
try {
  for (const [p, what] of [[PYJS, "node scripts/build-cli.mjs"], [join(root, "web", "dist", "agents", "fleet", "host.js"), "bun web/build.ts"], [join(root, "web", "site", "node_modules", "miniflare"), "scripts/ci-npm-ci.sh web/site"]])
    if (!existsSync(p)) throw new Error(`${p} is missing: run ${what} first`);
  if (!BUN) throw new Error("no bun on PATH (the host's terminal runs under bun)");

  // ---- the agent: its published tarball, by its pinned SHA-256, unpacked here; `ws` from web/site's install
  //  (cached by its SHA-256 under the system temp folder (the census's rule for a test's dirs): a cached copy is used only if its hash is the pin's, and a
  //   download is cached only once it is checked)
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const cacheDir = join(tmpdir(), "sagebrush-test-cache");
  const cached = join(cacheDir, `sagebrush-agent-${AGENT.sha256}.tgz`);
  let tgz = process.env.AGENT_TGZ ? readFileSync(process.env.AGENT_TGZ) : existsSync(cached) ? readFileSync(cached) : null;
  if (!process.env.AGENT_TGZ && (!tgz || sha(tgz) !== AGENT.sha256)) {
    tgz = await fetchPinned(AGENT_URL);
    // (best effort: a cache that can't be written never stops a verified download; each writer its own temporary file)
    if (sha(tgz) === AGENT.sha256) {
      const part = `${cached}.${process.pid}.${randomBytes(4).toString("hex")}.part`;
      try { mkdirSync(cacheDir, { recursive: true }); writeFileSync(part, tgz); renameSync(part, cached); } catch { try { rmSync(part, { force: true }); } catch {} }
    }
  }
  const got = sha(tgz);
  if (got !== AGENT.sha256) throw new Error(`the agent's tarball isn't sagebrush-agent ${AGENT.version} (sha256 ${got.slice(0, 16)}...)`);
  const agentDir = join(tmp, "agent");
  mkdirSync(agentDir);
  writeFileSync(join(tmp, "agent.tgz"), tgz);
  execFileSync("tar", ["-xzf", join(tmp, "agent.tgz"), "-C", agentDir, "--no-same-owner"]);
  const pkg = join(agentDir, "package");
  symlinkSync(join(root, "web", "site", "node_modules"), join(pkg, "node_modules"), "dir");
  const A = (p) => import(pathToFileURL(join(pkg, "lib", "fleet", p)).href);
  const fleetLib = await A("index.mjs");
  const { classify } = await A("host/identity.mjs");
  const { pairCommand, realService } = await A("host/pair.mjs");
  const { hostRun } = await A("host/host-main.mjs");
  const { userDeps, userPairDeps } = await A("host/user-mode.mjs");
  ok(true, `the host: sagebrush-agent ${AGENT.version}, its tarball's SHA-256 the pinned one`);

  // ---- the fleet Worker on Miniflare, every migration on its D1
  const require = createRequire(join(root, "web", "site", "package.json"));
  const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
  const script = execFileSync("bun", ["build", join(root, "web", "cloud", "fleet", "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"],
    bindings: { FLEET_AUD: AUD, LEASE_KEY_ID: "e2e", LEASE_KEY_SEED: randomBytes(32).toString("base64url") } }] }));
  cleanup.push(() => mf.dispose());
  const db = await mf.getD1Database("FLEET_DB");
  const migrations = join(root, "web", "cloud", "fleet", "migrations");
  for (const m of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort())
    for (const stmt of statementsOfSql(readFileSync(join(migrations, m), "utf8"))) await db.prepare(stmt).run();
  const rows = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
  // (the person's session, the stand-in: one account, signed in at the start of the run)
  const signedInAt = Date.now();
  const service = (url, init = {}, { person = false, signer = false } = {}) => {
    const h = new Headers(init.headers ?? {});
    h.set("cf-connecting-ip", person ? "198.51.100.7" : "203.0.113.9");
    if (person) { h.set("x-test-account", ACCOUNT); h.set("x-test-reauth-ms", String(signedInAt)); }
    if (signer) h.set("x-test-signer", "1");
    return dispatch(mf, url, { method: init.method ?? "GET", headers: h, ...(init.body !== undefined && init.body !== null ? { body: init.body } : {}), redirect: "manual" });
  };
  // (the host's transport: its requests to the service origin go to the Worker, as they are)
  const hostFetch = async (url, init = {}) => {
    if (new URL(url).origin !== AUD) throw new TypeError("fetch failed");
    return service(url, init);
  };

  // ---- the front: the three origins over TLS, and the tunnel's stand-in to the host's listener
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", join(tmp, "k.pem"), "-out", join(tmp, "c.pem"), "-days", "1",
    "-subj", "/CN=dev.sagebrush.space", "-addext", `subjectAltName=DNS:keys-dev.sagebrush.space,DNS:dev.sagebrush.space,DNS:evil.test,DNS:${TUNNEL}`], { stdio: "ignore" });
  const tls = { cert: readFileSync(join(tmp, "c.pem")), key: readFileSync(join(tmp, "k.pem")) };
  serve = startServe(() => spawn("python3", [join(root, "web", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }));
  const servePort = await serve.port;
  // (the keys page's grant POSTs: the first one answered 503 here, unsent, as a lost answer; the rest go to the Worker)
  const front = { grantPosts: 0, grantsSent: 0, approved: false, approvedWaiters: [] };
  const readBody = (req) => new Promise((ok_, no) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok_(Buffer.concat(c))); req.on("error", no); });
  const answer = async (res, r) => {
    const headers = {};
    r.headers.forEach((v, k) => { if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) headers[k] = v; });
    const body = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, { ...headers, "content-length": body.length });
    res.end(body);
  };
  const https = httpsServer(tls, async (req, res) => {
    try {
      const name = (req.headers.host ?? "").replace(/:\d+$/, ""), url = new URL(req.url, `https://${name}`);
      if (url.pathname.startsWith("/api/fleet/") && (name === "keys-dev.sagebrush.space" || name === "dev.sagebrush.space")) {
        const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
        const keys = name === "keys-dev.sagebrush.space";
        if (keys && req.method === "POST" && /^\/api\/fleet\/v1\/hosts\/[^/]+\/grants$/.test(url.pathname) && front.grantPosts++ === 0) {
          res.writeHead(503, { "content-type": "application/json", "cache-control": "no-store" }); res.end("{}"); return;
        }
        const h = {};
        for (const [k, v] of Object.entries(req.headers)) if (!["host", "connection", "content-length", "cookie", "accept-encoding"].includes(k) && typeof v === "string") h[k] = v;
        const r = await service(`https://${name}${url.pathname}${url.search}`, { method: req.method, headers: h, body }, { person: true, signer: keys });
        if (keys && req.method === "POST" && /^\/api\/fleet\/v1\/hosts\/[^/]+\/grants$/.test(url.pathname) && r.status === 200) front.grantsSent++;
        if (keys && url.pathname === "/api/fleet/v1/pairings/approve" && r.status === 200) { front.approved = true; front.approvedWaiters.splice(0).forEach((f) => f()); }
        return void (await answer(res, r));
      }
      if (name === "keys-dev.sagebrush.space") {
        const page = { "/fleet/": [PAGE_HTML, "text/html; charset=utf-8"], "/fleet/fleet.js": [PAGE_JS, "text/javascript"], "/fleet/fleet.css": [PAGE_CSS, "text/css"] }[url.pathname];
        if (page) { res.writeHead(200, { "content-security-policy": PAGE_CSP, "x-frame-options": "DENY", "cache-control": "no-store", "content-type": page[1] }); res.end(page[0]); return; }
        res.writeHead(404); res.end(); return;
      }
      if (name === "evil.test") { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>a stranger</title>"); return; }
      if (name !== "dev.sagebrush.space") { res.writeHead(421); res.end(); return; }
      // (the site: web/dist as web/serve.py serves it, with its _headers)
      const h = { ...req.headers, host: `127.0.0.1:${servePort}` };
      delete h["accept-encoding"];
      const up = httpRequest({ host: "127.0.0.1", port: servePort, method: req.method, path: req.url, headers: h }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
    } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e?.message ?? e)); }
  });
  await new Promise((r) => https.listen(0, "127.0.0.1", r));
  cleanup.push(() => new Promise((r) => { https.closeAllConnections?.(); https.close(() => r()); }));
  // (the host's listener port: set when the host starts, below; the tunnel's stand-in reads it per connection)
  let listenPort = 0;
  const tunnel = tlsServer(tls, (s) => {
    const c = netConnect(listenPort, "127.0.0.1");
    s.pipe(c); c.pipe(s);
    s.on("error", () => c.destroy()); c.on("error", () => s.destroy());
    s.on("close", () => c.destroy()); c.on("close", () => s.destroy());
  });
  await new Promise((r) => tunnel.listen(0, "127.0.0.1", r));
  cleanup.push(() => new Promise((r) => tunnel.close(() => r())));

  // ---- Chromium, the names mapped to the front
  const profile = join(tmp, "chrome");
  mkdirSync(profile);
  const rules = [...["keys-dev.sagebrush.space", "dev.sagebrush.space", "evil.test"].map((h) => `MAP ${h} 127.0.0.1:${https.address().port}`), `MAP ${TUNNEL} 127.0.0.1:${tunnel.address().port}`].join(", ");
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-popup-blocking", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    `--host-resolver-rules=${rules}`, "--ignore-certificate-errors", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  chrome.once("exit", (code, signal) => { fatal ??= new Error(`Chromium exited (${signal ?? code}) during the run`); });
  const cdp = await devtoolsPort(profile, undefined, { child: chrome });
  const attach = async (t) => {
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error("DevTools didn't attach")); });
    let n = 0; const waiting = new Map();
    const P = { loads: 0, errors: [] };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) { waiting.get(m.id).resolve(m.result ?? m.error); waiting.delete(m.id); }
      else if (m.method === "Page.loadEventFired") P.loads++;
      else if (m.method === "Runtime.exceptionThrown") P.errors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
    };
    // (a DevTools disconnect settles every pending request with it, and any later one at once: nothing waits on a
    //  reply that can't come)
    ws.onclose = () => {
      P.closed = new Error(`DevTools disconnected (${t.url.slice(0, 80)})`);
      for (const w of waiting.values()) w.reject(P.closed);
      waiting.clear();
    };
    P.send = (method, params = {}) => new Promise((resolve, reject) => {
      if (P.closed) return reject(P.closed);
      const id = ++n;
      waiting.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await P.send("Page.enable"); await P.send("Runtime.enable");
    P.ev = async (expression) => { const r = await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
    P.until = (expr, ms = 20_000) => until(() => P.ev(expr).catch((e) => { if (P.closed) throw P.closed; return false; }), ms, expr);
    P.go = async (url) => { const k = P.loads; await P.send("Page.navigate", { url }); await until(() => P.loads > k, 30_000, `${url} loads`); };
    P.click = (text) => P.ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
    P.text = (sel) => P.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ""`);
    cleanup.push(() => ws.close());
    return P;
  };
  // (the test's own tabs, by target id: a popup is a window none of them is, since the keys tab K has the same URL
  //  as the popup it opens and DevTools lists targets in no promised order)
  const own = new Set();
  const tab = async (url) => { const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: "PUT" })).json(); own.add(t.id); const P = await attach(t); if (url) await P.go(url); return P; };
  const popup = async (prefix) => {
    let t;
    await until(async () => (t = (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find((x) => x.type === "page" && !own.has(x.id) && x.url.startsWith(prefix))), 20_000, `a window at ${prefix}`);
    own.add(t.id);
    return attach(t);
  };

  // ==== 1. the keys page: a fleet; the hosts page: Allow this browser
  const K = await tab(`${SIGNER}/fleet/`);
  await K.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
  await K.ev(`(() => { const i = document.querySelector("#app input"); i.value = "E2E laptop"; return true; })()`);
  await K.click("Create my fleet");
  await K.until(`!!document.querySelector(".recovery")`);
  await K.click("I've saved it");
  await K.until(`[...document.querySelectorAll("#app h2")].some((h) => h.textContent === "Pair a machine")`);
  const fleetRow = (await rows("SELECT fleet FROM fleet_accounts WHERE account = ?1", ACCOUNT))[0];
  const fleet = fleetRow?.fleet;
  const chainOf = async () => (await rows("SELECT seq, bytes FROM fleet_chain_entries WHERE fleet = ?1 ORDER BY seq", fleet).catch(() => null)) ?? [];
  ok(!!fleet && K.errors.length === 0, "1: the keys page creates a fleet: its genesis is in the Worker's FLEET_DB, for this account", { fleet, errors: K.errors });
  const F = await tab(`${SITE}/agents/fleet/#hosts`);
  await F.until(`!!document.querySelector("#allow-btn")`);
  await F.ev(`(document.querySelector("#allow-btn").click(), true)`);
  const B = await popup(`${SIGNER}/fleet/`);
  await B.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
  const bindScreen = await B.text("#app");
  await B.click("Allow");
  await F.until(`/can open your machines until/.test(document.querySelector("#allow")?.textContent ?? "")`, 30_000);
  ok(bindScreen.includes(SITE) && bindScreen.includes(fleet), "1: Allow this browser (the hosts page at the DEV site origin): the keys popup names the site and the fleet; Allow binds this browser's site key", bindScreen.slice(0, 200));

  // ==== 2. the host pairs: its code typed on the keys page, Approve
  const s = join(tmp, "host");
  mkdirSync(s, { mode: 0o700 });
  let said = "";
  const tty = { write: (t) => { said += t; }, ask: async () => null, close: () => {} };
  const chain0 = (await (await service(`${AUD}/api/fleet/v1/chain`, {}, { person: true })).json()).entries[0];
  const FP = fleetLib.showFingerprint(await fleetLib.fleetFingerprint(fleet, enc(chain0)));
  // (the host's own wait between its result polls, cut short when the keys page's approval has gone through)
  const pairSleep = (ms) => new Promise((r) => { if (front.approved) return r(); const t = setTimeout(r, ms); front.approvedWaiters.push(() => { clearTimeout(t); r(); }); });
  const pairing = pairCommand(["--fleet", FP, "--service", AUD, "--name", NAME], { ...userPairDeps(s), tty, service: realService({ fetch: hostFetch }), sleep: pairSleep, signal: new AbortController().signal });
  pairing.catch(() => {});
  await until(() => /Pairing code: ([a-z2-7]{4}-[a-z2-7]{4})/.test(said), 30_000, "the host's pairing code");
  const code = /Pairing code: ([a-z2-7]{4}-[a-z2-7]{4})/.exec(said)[1];
  const hostFp = /This host's fingerprint: (\S+)/.exec(said)?.[1];
  await K.ev(`(() => { const i = document.querySelector("#app input"); i.value = ${JSON.stringify(code)}; return true; })()`);
  await K.click("Find the machine");
  await K.until(`!!document.querySelector(".fingerprint")`);
  const shownFp = await K.text(".fingerprint");
  await K.click("Approve this machine");
  await K.until(`/^Approved/.test(document.getElementById("status").textContent)`, 30_000);
  const paired = await pairing;
  ok(paired.line?.paired === true && !!hostFp && shownFp === "Fingerprint: " + hostFp, "2: `host pair`'s code typed on the keys page shows the host's own fingerprint; Approve pairs it (the host says paired)", { line: paired.line, shownFp, hostFp });
  const pd = userPairDeps(s);
  const id = await classify(pd.paths, { machineId: pd.machineId, brokerUid: pd.rootUid, rootUid: pd.rootUid });
  const host = id.cert.body.host;
  await K.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Turn on notebooks and terminals")`);
  ok(front.grantPosts === 1 && front.grantsSent === 0 && (await rows("SELECT gen FROM fleet_grants WHERE host = ?1", host).catch(() => [])).length === 0,
    "2: the page's own Turn on right after Approve was answered 503 (lost): the host is paired with no grant, and the keys page offers \"Turn on notebooks and terminals\"", await K.text("#status"));

  // ---- the host runs: its listener, its candidates (the tunnel's name), its grant poll; the engine this repository's
  writeFileSync(join(s, "host.json"), JSON.stringify({ kernel_cmd: [process.execPath, PYJS], terminal_bun: BUN, candidates: [{ kind: "tunnel", addr: `wss://${TUNNEL}` }] }), { mode: 0o600 });
  // (its listener's port is chosen here and bound by the host later, so something else could take it in between, #15694:
  //  the host then says listener_failed EADDRINUSE, serves no way in, and every open fails. The port is taken below the
  //  kernel's ephemeral range, which no connect() or listen(0) in this job is ever given, and a start whose listener
  //  still fails to bind is ended and made again on another port, at most HOST_STARTS times)
  const lines = [];
  let term = () => {}, run = Promise.resolve(), from = 0;
  cleanup.push(async () => { term(); await run.catch(() => {}); });
  const listenFailed = () => lines.slice(from).find((l) => l.warning === "listener_failed");
  const accepts = () => new Promise((r) => { const c = netConnect(listenPort, "127.0.0.1"); c.once("connect", () => { c.destroy(); r(true); }); c.once("error", () => r(false)); });
  // (the bind's outcome, for sure: the host runs in this process, so its listener is bound exactly when this process
  //  holds a LISTEN socket on the port. Something else holding the port accepts connections too, so a connect can't
  //  tell them apart. Where /proc can't say (not Linux), a connect is all there is)
  const bound = async () => { const here = boundHere(listenPort); return here === null ? accepts() : here; };
  const candidatesRev = async () => Number((await rows("SELECT rev FROM fleet_host_candidates WHERE host = ?1", host).catch(() => []))[0]?.rev ?? 0);
  let starts = 0;
  for (let start = 1; ; start++) {
    starts = start;
    listenPort = await stablePort();
    from = lines.length;
    const revBefore = await candidatesRev();
    const terminated = new Promise((r) => { term = r; });
    const d = await userDeps(s, { fetch: hostFetch, terminated, out: (l) => lines.push(JSON.parse(l)), listen: [`127.0.0.1:${listenPort}`], shm: join(s, "handoff"), caCheck: () => true });
    // (the test of this guard: E2E2_TAKE_PORT=1 has another process hold the first start's port, as the job's did)
    const squat = start === 1 && process.env.E2E2_TAKE_PORT === "1" ? await holdPort(listenPort) : null;
    run = hostRun(d);
    await until(() => lines.slice(from).some((l) => l.serving || l.refused), 60_000, "the host serving");
    await until(async () => !!listenFailed() || await bound(), 30_000, "the host's listener bound, or its failure said");
    // (this start's own candidates list at the Worker: a rev above any earlier start's, as the host puts a strictly
    //  higher one each time)
    if (!listenFailed()) await until(async () => (await candidatesRev()) > revBefore, 60_000, "this start's candidates list at the Worker");
    await squat?.close();
    const failed = listenFailed();
    if (!failed) break;
    if (failed.code !== "EADDRINUSE" || start >= HOST_STARTS) throw new Error(`the host's listener on 127.0.0.1:${listenPort} failed (${failed.code}), start ${start} of ${HOST_STARTS}`);
    console.log(`note the host's listener port ${listenPort} was taken first (EADDRINUSE): the host is started again on another port`);
    term();
    await run.catch(() => {});
  }
  const applied = () => { try { return JSON.parse(readFileSync(join(s, "grants", "accepted"), "utf8")).gen; } catch { return null; } };
  // (a listener that failed after the wait above is said as what it is, not as a refusal that never came)
  if (listenFailed()) throw new Error(`the host's listener on 127.0.0.1:${listenPort} failed (${listenFailed().code}) after it started`);
  if (process.env.E2E2_TAKE_PORT === "1") ok(starts >= 2, "the guard's test: with the first port held by another process, the host's listener failed to bind there and the host was started again on another port", { starts });
  ok(lines.slice(from).some((l) => l.state === "PAIRED" && l.serving) && !applied(), "2: the host runs PAIRED and serving, its candidates list put to the Worker, with no grant", { applied: applied(), lines: lines.slice(-3) });

  // ==== 3. negative: no grant, the site's open refused by the host; a stranger's Origin refused before the upgrade
  // (the site's own open, through host.js: no grant yet)
  const N = await tab(`${SITE}/?reactive&host=${host}`);
  await N.until("!!(window.sagebrush && window.sagebrush.notebook)", 60_000);
  const refusals = () => lines.filter((l) => l.listener?.refused === "browser");
  await until(() => refusals().length > 0, 60_000, "the host's refusal of the site's open").catch(async (e) => { throw new Error(`${e.message}: the page says ${JSON.stringify(await N.text("#status"))}; the host: ${JSON.stringify(lines.slice(-4))}`); });
  await N.until(`/not connected|couldn't connect|refused/.test(document.querySelector('#status').textContent)`, 30_000);
  const st3 = await N.text("#status");
  ok((await N.ev("document.querySelector('#kernelpick').value")) === `host:${host}` && new RegExp(NAME).test(await N.text("#runsinbtn")) && refusals().length > 0,
    `3: no grant: the notebook page (host.js, the DEV site origin) reaches the host by its verified way in, and the host refuses the channel (${refusals().at(-1)?.listener?.why}); the page says it isn't connected`, { status: st3, refused: refusals().at(-1) });
  // (a stranger: a page at https://evil.test opening the host's channel with a well-formed open (the fields the site
  //  sends), and the same upgrade by hand, its answer read: 404 before any upgrade. The site's own open above, the same
  //  shape from the DEV site origin, got past the upgrade to the host's handshake)
  const query = new URLSearchParams({ fleet, aud: AUD, session: fleetLib.newId(), host, agent: "@host", browser_gen: String(Date.now()), host_gen: "0", resume_n: "0", suite: "aesgcm" }).toString();
  const seen = refusals().length;
  const E = await tab(`${EVIL}/`);
  const evilWs = await E.ev(`new Promise((r) => { const w = new WebSocket("wss://${TUNNEL}/fleet/v1/channel?${query}"); w.onopen = () => { w.close(); r("open"); }; w.onerror = () => r("error"); })`);
  const upgrade = (origin) => new Promise((r) => {
    const c = tlsConnect({ host: "127.0.0.1", port: tunnel.address().port, servername: TUNNEL, rejectUnauthorized: false }, () => {
      c.write(`GET /fleet/v1/channel?${query} HTTP/1.1\r\nHost: ${TUNNEL}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nOrigin: ${origin}\r\n\r\n`);
    });
    let got = "";
    c.on("data", (b) => { got += b; if (got.includes("\r\n")) { c.destroy(); r(got.split("\r\n")[0]); } });
    c.on("error", () => r("error")); c.on("close", () => r(got.split("\r\n")[0] || "closed"));
  });
  const evilAnswer = await upgrade(EVIL);
  ok(evilWs === "error" && /^HTTP\/1\.1 404/.test(evilAnswer) && refusals().length === seen, "3: a page at https://evil.test can't open the host's channel: its Origin is answered 404 before the upgrade (the host's handshake never sees it)", { evilWs, evilAnswer });
  // (the machine's card as a person opens it: the hosts page opened afresh, the machine's name in its list clicked)
  const card = async () => {
    const P = await tab(`${SITE}/agents/fleet/#hosts`);
    const link = `document.querySelector('li.host a.name[href=${JSON.stringify("#host/" + host)}]')`;
    await P.until(`!!${link}`, 30_000);
    await P.ev(`(${link}.click(), true)`);
    await P.until(`location.hash === ${JSON.stringify("#host/" + host)} && !!document.querySelector("#host-actions #open-notebook")`, 30_000);
    return P;
  };
  // (no grant yet: the card offers Open notebook (this browser is allowed) and no Terminal)
  const C3 = await card();
  ok(!(await C3.ev(`!!document.querySelector("#open-terminal")`)), "3: no grant: the machine's card on the hosts page offers Open notebook and no Terminal action");

  // ==== 4. Turn on notebooks and terminals (the keys page), the host's own poll applying it
  const opensBefore = refusals().length;
  await K.click("Turn on notebooks and terminals");
  await K.until(`/Notebooks and terminals are on/.test(document.getElementById("status").textContent)`, 30_000);
  const grantRow = (await rows("SELECT gen, bytes FROM fleet_grants WHERE host = ?1", host).catch(() => []))[0];
  let grantBody = null;
  try { grantBody = fleetLib.parseCanonical(enc(typeof grantRow.bytes === "string" ? grantRow.bytes : dec(new Uint8Array(grantRow.bytes)))).body; } catch { /* (no grant) */ }
  ok(front.grantsSent === 1 && grantBody?.gen === 1 && grantBody.host_engine === true && grantBody.agents.length === 0, "4: Turn on: the keys page signs grantHostEngine's grant (gen 1, host_engine, no agents) and the Worker stores it", grantBody && { gen: grantBody.gen, host_engine: grantBody.host_engine });
  await until(() => applied() === 1, 150_000, "the host's own poll applies gen 1");
  ok(applied() === 1 && refusals().length === opensBefore, "4: the host's own poll applies gen 1 (its grants/accepted hint), with no open meanwhile");

  // ==== 5. the notebook page's Retry: the kernel on the host; the hosts page's terminal
  await N.ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Retry"); if (!b) return false; b.click(); return true; })()`);
  await N.until(`/ready/.test(document.querySelector('#status').textContent)`, 60_000);
  ok(new RegExp(NAME).test(await N.text("#status")), `5: Retry: the notebook page connects to the host (${await N.text("#status")})`);
  // (a person's Run: the cell's own Run button, whose handler captures their consent, as test-remote-paired.mjs runs it)
  await N.ev(`(() => { const nb = sagebrush.notebook; nb.addCell("", null, false, "code"); const c = nb.cells().at(-1); nb.setInput(c, "2+3"); c.runb.click(); return true; })()`);
  await N.until(`(sagebrush.notebook.cells().at(-1).el.querySelector('.out')?.textContent ?? '').trim() === "5"`, 120_000)
    .catch(async (e) => { throw new Error(`${e.message}: the cell says ${JSON.stringify(await N.ev("sagebrush.notebook.cells().at(-1).el.className + ' ' + sagebrush.notebook.cells().at(-1).el.textContent"))}, dialogs ${JSON.stringify(await N.ev("[...document.querySelectorAll('dialog[open], [role=dialog]')].map((d) => d.textContent.slice(0, 200))"))}, the page ${JSON.stringify(await N.text("#status"))}; the host: ${JSON.stringify(lines.slice(-6))}`); });
  const opened = (type) => lines.some((l) => l.stream?.type === type && l.stream.scope === "host" && l.stream.outcome === "open" && l.stream.host === host);
  ok(opened("kernel") && lines.some((l) => /A page is paired \(fd\)/.test(l.kernel ?? "")), "5: a person's Run of 2+3 shows 5, run by the host's kernel (the host's log: a host-scope kernel stream opened, its gateway paired)");
  // (the hosts page's terminal view, opened as a person does: the machine's card, its Terminal action clicked (#8130))
  const F5 = await card();
  await F5.until(`document.querySelector("#host-actions #open-terminal")?.textContent === "Terminal"`, 30_000);
  ok((await F5.ev(`document.querySelector("#open-terminal").getAttribute("href")`)) === `#terminal/${host}`, "5: with notebooks and terminals on, the machine's card offers a Terminal action (#terminal/<host>)");
  await F5.ev(`(document.querySelector("#open-terminal").click(), true)`);
  await F5.until(`location.hash === ${JSON.stringify("#terminal/" + host)}`, 30_000);
  await F5.until(`!!document.querySelector('#host-terminal .xterm-rows') && document.querySelector('#host-terminal .htstatus').textContent === ""`, 30_000);
  await F5.send("Page.bringToFront");
  await F5.ev(`(document.querySelector('#host-terminal textarea')?.focus(), true)`);
  await F5.send("Input.insertText", { text: "echo E2E$((40+2))WEB" });
  await F5.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await F5.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await F5.until(`/E2E42WEB/.test(document.querySelector('#host-terminal .xterm-rows').textContent)`, 30_000);
  ok(opened("terminal"), "5: the hosts page's terminal on the host (host.js mountTerminalFor): echo E2E$((40+2))WEB shows E2E42WEB, from the host's shell (a host-scope terminal stream in its log)");

  // ==== 6. the drain
  term();
  const { code: exit } = await run;
  ok(exit === 0 && !(await accepts()), "6: SIGTERM's drain: the host exits 0 and its listener is closed", { exit });
} catch (e) {
  ok(false, `the run itself failed: ${e?.stack ?? e}`.slice(0, 1500));
} finally {
  for (const f of cleanup.reverse()) { try { await f(); } catch { /* (going anyway) */ } }
  chrome?.kill("SIGKILL");
  serve?.child.kill();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(`${count - failures}/${count} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(failures ? 1 : 0);
