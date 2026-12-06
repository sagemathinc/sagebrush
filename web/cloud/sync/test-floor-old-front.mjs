// ci: none (needs OLD_FRONT, a clean checkout of the old front; run by hand, as in the cloud repository)
// The force-reload floor rows on the CLOUD server (force-reload cloud PR A2, design r2): the REAL old front (98a9f74fb's
// page, built from a clean checkout and proved file by file: test-old-front-build.mjs) against cloud's sync service in
// Miniflare, through a front with core's closed floor commands.  The rows are core's web/workspace/sync-floor-cases.js
// at core.lock, byte for byte (its sha256 printed; the declaration records it, B8).
//   OLD_FRONT=<clean checkout of 98a9f74fb> CHROME=google-chrome node web/cloud/sync/test-floor-old-front.mjs
//   (in the core overlay: scripts/with-core.sh).  DOC_SOCKET=1: every batch the page sends goes over a document socket
//   of the page's own session (§3, the adapter), never the account socket.
// The commands (POST /__ctl, a closed set, each body's keys exact): floors, holdForward, releaseForward, held, flog,
// snapshot, provenance, floorsRowEnd.  A failed digest, an adapter resource not proved closed, or any runner fault fails
// the run (a STOP), whatever the page reports.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../../test-port.mjs";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const { WebSocketServer } = require("ws");

const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const SITE = "https://sagebrush.test";
const OLD_SHA = "98a9f74fb90c8283ffa9054f4f77133921ba1b83";
const OLD_FRONT = process.env.OLD_FRONT ?? null;
const DOC_SOCKET = process.env.DOC_SOCKET === "1";
// (the declared control runs, each its own invocation: K-G1 arms every hold for ANOTHER client (B4: P0-c's entered-hold
// witness must fail, never pass); K-D1 corrupts one stored batch body in place before an account's second snapshot (T-2:
// the "unchanged" check must catch it as data))
const KG1 = process.env.KG1 === "1", KD1 = process.env.KD1 === "1";
// (T2=1: the 10-minute row (design r2 §6; B6, B7, E3, E4), its own declared VM run.  Math.random pinned to 0 by a script
// on every new document (CDP), never a bundle input, so P0-0's provenance holds in the same run; MT-T2 is this script
// with every setTimeout of 800 ms or more divided by 100)
const T2 = process.env.T2 === "1";
const T2_ACCOUNT = "e2e2e2e2-0000-4e2e-8e2e-e2e2e2e2e200";
const T2_PIN = "Math.random = () => 0;";
// (B6: the nominal gaps (800, 1600, 3200, 6400, then 12000 each: onlineMax 15000 x 0.8), d and e, declared)
const T2_D = 50, T2_E = 400;
if (!OLD_FRONT) { console.error("FAIL: OLD_FRONT (a clean checkout of 98a9f74fb) is required"); process.exit(1); }
// (the floor rows' accounts, as core's runner has them: the page signs in as these, in order)
const FLOOR_ACCOUNTS = Array.from({ length: 12 }, (_, i) => `f0f0f0f0-${String(i).padStart(4, "0")}-4f0f-8f0f-f0f0f0f0f0${String(i).padStart(2, "0")}`);
const hashOf = (id) => sha("sagebrush-account\n" + id);
/** run-level faults: any one fails the run, whatever the page's checks say */
const fatal = [];

// ---- the page: the old front's bundle (proved), core's case module (byte for byte), and the page that runs them
const site = mkdtempSync(join(tmpdir(), "sb-floor-site-"));
const prov = JSON.parse(execFileSync("bun", [join(here, "test-old-front-build.mjs"), OLD_FRONT, site], { encoding: "utf8", maxBuffer: 64 << 20 }).trim().split("\n").at(-1));
const cases = readFileSync(join(here, "../../workspace/sync-floor-cases.js"));
const CASES_SHA = sha(cases);
writeFileSync(join(site, "cases.js"), cases);
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>floor rows (cloud)</title><script>window.ACCOUNTS = ${J(FLOOR_ACCOUNTS)}; window.OLD_SHA = ${J(OLD_SHA)};</script><script type="module">import { runFloors } from "./cases.js"; window.run = runFloors; window.ready = true;</script>`);
const served = [];

// ---- cloud's sync service, in Miniflare, as test-workspace-sync-client.mjs runs it (its test entry: the seams on)
const script = execFileSync("bun", ["build", join(here, "./test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
// (every account's plan, from the test entry's plan seam: the test_plans table, written below)
const limits = { storage_bytes: 64 << 20, max_file_bytes: 50 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 64 << 20 } };
const SYNC_ACCOUNTS = [...FLOOR_ACCOUNTS, "c7c7c7c7-0000-4c7c-8c7c-c7c7c7c7c700", "e2e2e2e2-0000-4e2e-8e2e-e2e2e2e2e200"];
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], name: "sync",
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: SYNC_ACCOUNTS.join(","), SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SYNC_TEST_PIN_MS: "60000" },
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    routes: ["sagebrush.test/*", "files.test/*"],
    ratelimits: { SYNC_PREAUTH: { namespace_id: "1001", simple: { limit: 1000000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81001", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91001", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1002", simple: { limit: 1000000, period: 60 } } },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "sync");
for (const { path: m } of shareMigrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
for (const a of SYNC_ACCOUNTS) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, J(limits)).run();
const acctNs = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
const seam = async (b) => (await dispatch(mf, SITE + "/__test/floors", { method: "POST", headers: { "content-type": "application/json" }, body: J(b) })).json();

// ---- the session, as the page has it (the front keeps its cookie), and the account it is now
let jar = "";
let account = null;
async function upstream(method, path, headers, body) {
  const h = { origin: SITE, ...headers };
  if (jar) h.cookie = jar;
  const r = await dispatch(mf, SITE + path, { method, headers: h, body, redirect: "manual" });
  const c = r.headers.getSetCookie?.().map((x) => x.split(";")[0]).find((x) => x.startsWith("__Host-sb_session="));
  if (c) {
    jar = c;
    if (path === "/auth/dev") try { account = JSON.parse(String(body)).account_id; } catch {}
  }
  return r;
}

// ---- the front's log (core's flog: what passed, in order, each with its time) and the docs each account's page named
const flog = [];
const fl = (e) => flog.push({ ...e, at: Date.now() });
const docsOf = new Map();
const noteDoc = (doc) => { if (account && typeof doc === "string") { if (!docsOf.has(account)) docsOf.set(account, new Set()); docsOf.get(account).add(doc); } };

// ---- the floor commands (core's closed set, on the cloud server's seams; design r2 §2)
const ORDINAL_MAX = 2 ** 31 - 1;
const ordinal = (v, min) => Number.isSafeInteger(v) && v >= min && v <= ORDINAL_MAX;
const exactKeys = (body, keys) => J(Object.keys(body).sort()) === J([...keys, "cmd"].sort());
const refuse = (status, why) => ({ status, body: { error: why } });
const isDocId = (s) => typeof s === "string" && /^[0-9A-Za-z_-]{1,64}$/.test(s);
const isClient = (s) => typeof s === "string" && /^[0-9A-Za-z_-]{1,64}$/.test(s);
const FLOORS_RESET = { reload: 0, compat: 0, served: 1 };
let floorsNow = { ...FLOORS_RESET };
const boundOf = (f) => Math.max(Math.min(f.reload, f.served), f.compat);
/** the D1 floors, the served release (n `served`, a sha of its own) and the registry; then every cache's clock moved
 * 30 s, so each refills (B3; MP11 is this advance removed) */
async function setFloors(f, registry) {
  await db.prepare("UPDATE client_floor SET c = ?1 WHERE kind = 'reload'").bind(f.reload).run();
  await db.prepare("UPDATE client_floor SET c = ?1 WHERE kind = 'compat'").bind(f.compat).run();
  const servedPair = { n: f.served, core: "5".repeat(40) };
  await seam({ registry: [...registry, ...(registry.some(([n]) => n === f.served) ? [] : [[f.served, servedPair.core]])], served: servedPair });
  await seam({ advance_ms: 30_000 });
  floorsNow = { ...f };
}
/** holdForward's handles: handle -> {doc, client, name, stub, released} */
const forwards = new Map();
let forwardSeq = 0;
const docStub = (acct, doc) => docNs.get(docNs.idFromName(`doc:${hashOf(acct)}:${doc}`));
async function holding() {
  let n = 0;
  for (const h of forwards.values()) if (!h.released && (await h.stub.testWaiting()).includes(h.name)) n++;
  return n;
}
const armed = () => [...forwards.values()].filter((h) => !h.released).length;
async function snapshotOf(acct) {
  // (the account's durable content, every document its page named, and the R2 listing: a digest that isn't one is a
  // STOP, never compared: a unique marker no other snapshot equals)
  const parts = [];
  const a = await acctNs.get(acctNs.idFromName("acct:" + hashOf(acct))).testDigest();
  if (!a || a.overflow || typeof a.digest !== "string") return null;
  parts.push(`account ${a.digest} ${a.rows} ${a.bytes}`);
  // (the op log's content as stored, beside its digest: core's P0-pos looks for its op's path in the snapshot)
  parts.push("ops " + J(await acctNs.get(acctNs.idFromName("acct:" + hashOf(acct))).testOps()));
  for (const doc of [...(docsOf.get(acct) ?? [])].sort()) {
    const d = await docStub(acct, doc).testDigest();
    if (!d || d.overflow || typeof d.digest !== "string") return null;
    parts.push(`doc ${doc} ${d.digest} ${d.rows} ${d.bytes}`);
  }
  const objs = [];
  let cursor;
  for (let i = 0; i < 100; i++) {
    const l = await bucket.list({ cursor, limit: 1000 });
    objs.push(...l.objects.map((o) => `${o.key} ${o.size}`));
    if (!l.truncated) break;
    cursor = l.cursor;
    if (i === 99) return null;
  }
  parts.push("r2 " + objs.sort().join(","));
  return parts.join("\n");
}
let snapshotFailures = 0;
const snapshotsTaken = new Map();
let kd1Done = false;
async function floorControl(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return refuse(400, "body");
  switch (body.cmd) {
    case "floors": {
      if (!exactKeys(body, ["reload", "compat", "served", "registry"])) return refuse(400, "floors: reload, compat, served and registry, exactly");
      const { reload, compat, served, registry } = body;
      if (![reload, compat, served].every((v) => ordinal(v, 0)) || served < 1) return refuse(400, "floors: each a safe integer (served >= 1)");
      if (!Array.isArray(registry) || registry.length > 16) return refuse(400, "registry: at most 16 entries");
      const pairs = [];
      for (const e of registry) {
        if (e === null || typeof e !== "object" || J(Object.keys(e).sort()) !== J(["core", "n"]) || !ordinal(e.n, 1) || !/^[0-9a-f]{40}$/.test(e.core ?? "")) return refuse(400, "registry: entries {n, core}");
        pairs.push([e.n, e.core]);
      }
      await setFloors({ reload, compat, served }, pairs);
      // (the bound read back as the server computes it: GET /api/client-floor, never this runner's own sum)
      const cf = await (await dispatch(mf, SITE + "/api/client-floor")).json();
      return { status: 200, body: { bound: Math.max(Math.min(cf.reload, cf.served), cf.compat), floors: cf } };
    }
    case "holdForward": {
      if (!exactKeys(body, ["doc", "client"]) || !isDocId(body.doc) || !isClient(body.client)) return refuse(400, "holdForward: doc and client, exactly");
      if (!account) return refuse(409, "holdForward: no account signed in");
      const name = `batch-client:${body.client}${KG1 ? "x" : ""}`;
      const stub = docStub(account, body.doc);
      await stub.hold({ name });
      const handle = `h${++forwardSeq}`;
      forwards.set(handle, { doc: body.doc, client: body.client, name, stub, released: false });
      return { status: 200, body: { handle } };
    }
    case "releaseForward": {
      if (!exactKeys(body, ["handle"]) || typeof body.handle !== "string") return refuse(400, "releaseForward: handle, exactly");
      const h = forwards.get(body.handle);
      if (!h || h.released) return refuse(409, "releaseForward: no such hold (released already, or never given)");
      h.released = true;
      await h.stub.open({ name: h.name });
      forwards.delete(body.handle);
      return { status: 200, body: { released: body.handle } };
    }
    case "held":
      if (!exactKeys(body, [])) return refuse(400, "held: no fields");
      return { status: 200, body: { holding: await holding(), refHolds: armed(), handles: forwards.size, adapter: adapter.census() } };
    case "flog":
      if (!exactKeys(body, ["from"]) || !ordinal(body.from, 0)) return refuse(400, "flog: from (an index), exactly");
      return { status: 200, body: { length: flog.length, events: flog.slice(body.from) } };
    case "snapshot": {
      if (!exactKeys(body, ["account"]) || !FLOOR_ACCOUNTS.includes(body.account)) return refuse(400, "snapshot: account (a floor row's), exactly");
      snapshotsTaken.set(body.account, (snapshotsTaken.get(body.account) ?? 0) + 1);
      if (KD1 && snapshotsTaken.get(body.account) === 2 && !kd1Done) {
        const doc = [...(docsOf.get(body.account) ?? [])].sort()[0];
        if (doc) kd1Done = await docStub(body.account, doc).testCorruptBody({ seq: 1 });
      }
      const s = await snapshotOf(body.account).catch(() => null);
      if (s === null) {
        fatal.push(`snapshot ${body.account}: a digest failed or overflowed (a STOP)`);
        return { status: 500, body: { snapshot: `SNAPSHOT-FAILED-${++snapshotFailures}-${Math.random()}` } };
      }
      return { status: 200, body: { snapshot: s } };
    }
    case "provenance":
      if (!exactKeys(body, [])) return refuse(400, "provenance: no fields");
      return { status: 200, body: { head: prov.head, pin: OLD_SHA, mode: "normal", built: prov.bundle, served } };
    case "floorsRowEnd": {
      if (!exactKeys(body, [])) return refuse(400, "floorsRowEnd: no fields");
      // (the adapter's generation ends first: rowEnd's first statement, synchronous, runs before this awaits anything; then
      // the holds are released, then the cleanup is awaited)
      const ending = adapter.rowEnd();
      for (const h of forwards.values()) if (!h.released) { h.released = true; await h.stub.open({ name: h.name }); }
      forwards.clear();
      const cleaned = await ending;
      await setFloors(FLOORS_RESET, []);
      const cf = await (await dispatch(mf, SITE + "/api/client-floor")).json();
      const body2 = { refHolds: armed(), holding: await holding(), bound: Math.max(Math.min(cf.reload, cf.served), cf.compat), adapter: cleaned };
      return { status: cleaned.ok ? 200 : 500, body: body2 };
    }
  }
  return refuse(400, "unknown");
}

// ---- the DOC_SOCKET adapter (design r2 §3, §4; a reviewer's A2-CODE-2..4): each batch frame a page sends goes, unchanged but
// for the account socket's `kind` and `owner` (the document socket's grammar has neither), over a document socket of THAT
// page connection's own (its `conn`); its answers come back to that page only (routes keyed by connection and req, and
// checked against the generation and the connection); a stale push and the 4426 that follows are relayed and close that
// page's socket.  Every resource (each page's front socket and its upstream, the ticket socket, each document socket, each
// acquisition in flight, each route) is owned by the row generation current when it began; a late one is disposed on
// arrival; every close is bounded, and one that doesn't complete is counted (undisposed) and fails the row end.
const ADAPTER_IO_MS = 5000;
let connSeq = 0;
const adapter = {
  gen: 1,
  /** the runner's ticket socket, single-flight: {gen, ws, closed, waiting, seq, ready} (one acquisition per generation) */
  ticketSock: null,
  /** the ticket sockets opened (K-A8 counts them) */
  ticketOpens: 0,
  /** `${conn}:${doc}` -> {gen, conn, doc, ws, closed} */
  docs: new Map(),
  /** every acquisition in flight: Set of {gen, what} */
  opens: new Set(),
  /** `${conn}:${req}` -> {gen, conn, pageSend} (each page batch's route) */
  routes: new Map(),
  /** conn -> {gen, conn, closed, close(): a bounded close of the page's front socket and its upstream} */
  pages: new Map(),
  /** closes that didn't complete within their bound (late or failed resources included) */
  undisposed: 0,
  lateDisposed: 0,
  noFallback: 0,
  /** K-A6's seam (the runner's own controls only): the front's upstream open held this long */
  frontDelayMs: 0,
  census() {
    const docs = [...this.docs.values()].filter((d) => d.ws && !d.closed).length;
    const pages = [...this.pages.values()].filter((p) => !p.closed).length;
    return { sockets: docs + (this.ticketSock && !this.ticketSock.closed ? 1 : 0) + pages, docs, pages, opens: this.opens.size, routes: this.routes.size, undisposed: this.undisposed, gen: this.gen, lateDisposed: this.lateDisposed };
  },
  /** a hook K-A4 uses to leave something behind after the routes are dropped (the census alone must catch it) */
  afterClear: null,
  async rowEnd({ control = false } = {}) {
    // (the outgoing generation ends FIRST, synchronously, before anything else (holds included) and before any await:
    // whatever arrives from now on is late)
    const ending = this.gen++;
    const steps = [];
    const bounded = async (what, p) => { const r = await Promise.race([p.then(() => "ok", (e) => `threw ${e?.message ?? e}`), sleep(ADAPTER_IO_MS).then(() => "timeout")]); if (r !== "ok") steps.push(`${what}: ${r}`); };
    // (a socket the server already closed (a 4426, say) has nothing left to close: its own close event said so)
    for (const [key, d] of [...this.docs]) { this.docs.delete(key); if (d.ws && !d.closed) await bounded(`close doc socket ${key}`, closeWs(d.ws)); }
    if (this.ticketSock) { const t = this.ticketSock; this.ticketSock = null; if (t.ws && !t.closed) await bounded("close the ticket socket", closeWs(t.ws)); }
    for (const [conn, p] of [...this.pages]) { if (p.gen > ending) continue; this.pages.delete(conn); if (!p.closed) await bounded(`close page socket ${conn}`, p.close()); }
    const deadline = Date.now() + ADAPTER_IO_MS;
    while ([...this.opens].some((o) => o.gen <= ending) && Date.now() < deadline) await sleep(20);
    const stuck = [...this.opens].filter((o) => o.gen <= ending);
    if (stuck.length) steps.push(`${stuck.length} acquisition(s) didn't settle: ${stuck.map((o) => o.what).join(", ")}`);
    for (const [key, r] of [...this.routes]) if (r.gen <= ending) this.routes.delete(key);
    this.afterClear?.();
    const c = this.census();
    const ok = steps.length === 0 && c.sockets === 0 && c.opens === 0 && c.routes === 0 && c.undisposed === 0;
    if (!ok && !control) fatal.push(`the adapter's row end (generation ${ending}): ${J({ steps, census: c })}`);
    return { ok, ended: ending, steps, census: c };
  },
};
/** close a socket and wait for its close event (unbounded: every caller bounds it, through dispose or rowEnd) */
function closeWs(ws) {
  return new Promise((ok) => {
    if (ws.readyState === 3) return ok();
    ws.addEventListener("close", () => ok());
    try { ws.close(1000, "runner"); } catch { ok(); }
  });
}
/** A late or failed resource's close, bounded: true when it closed within ADAPTER_IO_MS; else counted as undisposed (which
 * fails the next row end) and false.  Never unbounded (A2-CODE-4) */
async function dispose(ws) {
  const r = await Promise.race([closeWs(ws).then(() => true), sleep(ADAPTER_IO_MS).then(() => false)]);
  if (!r) adapter.undisposed++;
  return r;
}
/** an upstream socket (Miniflare's), accepted, or null; the upgrade bounded by ADAPTER_IO_MS (a reviewer: every I/O wait
 * bounded), a socket that arrives after the bound closed on arrival */
async function openUp(path) {
  let late = false;
  const p = upstream("GET", path, { upgrade: "websocket" }).catch(() => null);
  const r = await Promise.race([p, sleep(ADAPTER_IO_MS).then(() => { late = true; return null; })]);
  if (late) { p.then((x) => { if (x?.status === 101) { try { x.webSocket.accept(); x.webSocket.close(1000, "late"); } catch {} } }); return null; }
  if (!r || r.status !== 101) return null;
  r.webSocket.accept();
  return r.webSocket;
}
/** the page's own hello, as it sent it last (its device, name and release, 98a9f74fb's: none): the ticket socket says
 * exactly this, so the ticket, and every batch on the document socket made from it, is the page's device's (its client
 * was claimed by that device), and the device's row is upserted with what it already holds */
let pageHello = null;
/** The runner's own account socket on the page's session, for tickets: its hello is the page's own (pageHello).  One per
 * generation, single-flight: every concurrent caller gets the same acquisition, tracked from its start (A2-CODE-4) */
function ticketSocket(gen) {
  const have = adapter.ticketSock;
  if (have && have.gen === gen && !have.closed) return have.ready;
  const t = { gen, ws: null, closed: false, waiting: new Map(), seq: 1_000_000, ready: null };
  adapter.ticketSock = t;
  const open = { gen, what: "the ticket socket" };
  adapter.opens.add(open);
  t.ready = (async () => {
    try {
      const fail = async () => { t.closed = true; if (t.ws) await dispose(t.ws); return null; };
      adapter.ticketOpens++;
      const ws = await openUp("/api/sync/v1/account");
      if (!ws) return fail();
      t.ws = ws;
      if (adapter.gen !== gen) { adapter.lateDisposed++; return fail(); }
      ws.addEventListener("close", () => { t.closed = true; });
      ws.addEventListener("message", (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } const w = t.waiting.get(m.req); if (w) { t.waiting.delete(m.req); w(m); } });
      if (!pageHello || pageHello.account !== account) return fail();
      ws.send(pageHello.text);
      const welcome = await new Promise((ok) => { const f = (e) => { try { const m = JSON.parse(e.data); if (m.t === "welcome" || m.t === "error") { ws.removeEventListener("message", f); ok(m); } } catch {} }; ws.addEventListener("message", f); setTimeout(() => ok(null), ADAPTER_IO_MS); });
      if (adapter.gen !== gen) { adapter.lateDisposed++; return fail(); }
      if (welcome?.t !== "welcome") return fail();
      return t;
    } finally {
      adapter.opens.delete(open);
    }
  })();
  return t.ready;
}
/** The document socket for `doc` and page connection `page.conn` in generation `gen`, opened from a ticket, or null (no
 * fallback: the caller sends nothing).  Its answers go to that page connection only, by its own routes */
async function docSocket(doc, gen, page, opts = {}) {
  const key = `${page.conn}:${doc}`;
  const have = adapter.docs.get(key);
  if (have && have.gen === gen && have.ws && !have.closed) return have.ws;
  const open = { gen, what: `doc socket ${key}` };
  adapter.opens.add(open);
  try {
    if (opts.failOpen) return null;
    const t = await ticketSocket(gen);
    if (!t || adapter.gen !== gen) return null;
    const req = t.seq++;
    const ticket = await new Promise((ok) => { t.waiting.set(req, ok); try { t.ws.send(J({ t: "ticket", req, doc })); } catch { ok(null); } setTimeout(() => ok(null), ADAPTER_IO_MS); });
    if (ticket?.t !== "ticket" || typeof ticket.ticket !== "string") return null;
    if (opts.delayMs) await sleep(opts.delayMs);
    const ws = await openUp(`/api/sync/v1/doc/${hashOf(account)}/${doc}?ticket=${ticket.ticket}`);
    if (!ws) return null;
    // (a socket that opens after its generation ended is disposed on arrival, bounded, and refused: it never serves another row)
    if (adapter.gen !== gen) { adapter.lateDisposed++; await dispose(ws); return null; }
    ws.addEventListener("message", (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.req !== undefined) {
        // (this page connection's route for this req, of this generation, or nothing: never another page's)
        const rk = `${page.conn}:${m.req}`;
        const r = adapter.routes.get(rk);
        if (r && r.gen === gen && r.conn === page.conn) { adapter.routes.delete(rk); fl({ k: "got", t: m.t, req: m.req, code: m.code, detail: m.t === "error" ? m.detail : undefined }); r.pageSend(e.data); }
        return;
      }
      // (a push with no req: relayed to this page as it came, the stale_build one among them)
      fl({ k: "got", t: m.t, req: m.req, code: m.code, detail: m.t === "error" ? m.detail : undefined });
      page.send(e.data);
    });
    const entry = { gen, conn: page.conn, doc, ws, closed: false };
    ws.addEventListener("close", (e) => {
      entry.closed = true;
      // (the document socket's 4426 closes this page's account socket 4426, so the old client settles for real)
      if (e.code === 4426) page.close(4426);
    });
    adapter.docs.set(key, entry);
    return ws;
  } finally {
    adapter.opens.delete(open);
  }
}

/** A page's batch frame in DOC_SOCKET mode: over the document socket of its connection and generation, its route kept
 * (by connection and req) for the answer; never any other way (no synthetic fallback: a socket that can't be opened
 * sends nothing, and the request gets no answer).  `upSend`: the page's account socket upstream, which a batch never
 * takes here. */
async function routeBatch(m, page, upSend, opts = {}) {
  const gen = adapter.gen;
  const ws = await docSocket(m.doc, gen, page, opts);
  if (!ws || adapter.gen !== gen) { adapter.noFallback++; return; }
  const { kind: _k, owner: _o, ...frame } = m;
  adapter.routes.set(`${page.conn}:${m.req}`, { gen, conn: page.conn, pageSend: (t) => page.send(t) });
  try { ws.send(J(frame)); } catch { adapter.routes.delete(`${page.conn}:${m.req}`); }
}

// ---- the runner-path controls (design r2 §4, T-1, E1): each on the runner's own control account and document, before
// the page loads, each with one exact expected outcome; a control that doesn't come out as stated fails the run
const CTL = "c7c7c7c7-0000-4c7c-8c7c-c7c7c7c7c700";
async function controls() {
  const out = [];
  await upstream("POST", "/auth/dev", { "content-type": "application/json" }, J({ token: "dev-token", account_id: CTL }));
  await upstream("POST", "/api/sync/v1/enable", { "content-type": "application/json" }, "{}");
  const own = await openUp("/api/sync/v1/account");
  if (!own) return [[false, "controls: the control account's socket didn't open"]];
  const got = [];
  own.addEventListener("message", (e) => { try { got.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (f, ms = 5000) => { const end = Date.now() + ms; for (;;) { const m = got.find(f); if (m) return m; if (Date.now() > end) return null; await sleep(20); } };
  const hello = J({ t: "hello", v: 3, device: "c7c7c7c7c7c7c7c7", name: "the runner's controls", index_after: 0 });
  own.send(hello);
  await waitFor((m) => m.t === "welcome");
  pageHello = { account: CTL, text: hello };
  const claimOf = async (req, doc, client) => { own.send(J({ t: "doc_claim", req, doc, epoch: 1, client })); return waitFor((m) => m.req === req); };
  const doc = "c7c7c7c7c701", doc2 = "c7c7c7c7c702";
  const claim = await claimOf(1, doc, "ctlclient01");
  const claim2 = await claimOf(2, doc2, "ctlclient02");
  const claim3 = await claimOf(3, doc2, "ctlclient03");
  if (claim?.t !== "ack" || claim2?.t !== "ack" || claim3?.t !== "ack") return [[false, "controls: the control documents' claims: " + J({ claim, claim2, claim3 })]];
  /** a page connection of the controls' own: its conn, and every answer the adapter gives it */
  const stub = () => ({ conn: ++connSeq, got: [], send(t) { this.got.push(t); }, close() {} });
  const until = async (f, ms = ADAPTER_IO_MS) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await sleep(20); return f(); };
  const batchOf = (req, d, client, cseq, parents = []) => ({ t: "batch", req, doc: d, epoch: 1, patches: [{ cseq, id: `${String(cseq).padStart(11, "0")}_${client}`, parents, size: 2 }], body: Buffer.from("{}").toString("base64"), fgen: { [client]: 0 } });
  // K-A1: an open held past its generation's end is disposed on arrival and refused; the census exact
  {
    const late0 = adapter.lateDisposed;
    const p = docSocket(doc, adapter.gen, stub(), { delayMs: 1500 });
    await sleep(300);
    const end = await adapter.rowEnd({ control: true });
    const r = await p;
    const c = adapter.census();
    out.push([r === null && adapter.lateDisposed === late0 + 1 && end.ok && c.sockets === 0 && c.opens === 0 && c.routes === 0,
      "K-A1: a document socket opened after its generation ended is disposed on arrival and refused; the census exact: " + J({ returned: r === null ? null : "a socket", lateDisposed: adapter.lateDisposed - late0, end: end.census, now: c })]);
  }
  // K-A2: a socket whose close never completes: the row end answers not ok within its bound (a stop)
  {
    const never = { readyState: 1, addEventListener() {}, close() {} };
    adapter.docs.set("never", { gen: adapter.gen, ws: never, closed: false });
    const t0 = Date.now();
    const end = await adapter.rowEnd({ control: true });
    const ms = Date.now() - t0;
    out.push([!end.ok && end.steps.some((x) => /never: timeout/.test(x)) && ms < ADAPTER_IO_MS + 2000,
      "K-A2: a document socket whose close never completes: the row end answers not ok within its bound (a stop): " + J({ ok: end.ok, steps: end.steps, ms })]);
  }
  // K-A3: an open that fails: the frame is sent no other way (the SERVER's log: no delivery), and gets no answer.  Its
  // positive twin first: a working open delivers exactly one batch, via "doc", so the server's log is proved live
  {
    const d0 = (await docStub(CTL, doc).testDeliveries()).length;
    const pageOk = stub();
    await routeBatch(batchOf(6, doc, "ctlclient01", 1), pageOk, () => {});
    await until(() => pageOk.got.length > 0);
    const d1 = await docStub(CTL, doc).testDeliveries();
    out.push([d1.length === d0 + 1 && d1.at(-1)?.via === "doc" && pageOk.got.some((t) => JSON.parse(t).t === "ack"),
      "K-A3 (its positive twin): a working open delivers exactly one batch, via \"doc\" in the server's log, and the page gets its ack: " + J({ deliveries: [d0, d1.length], via: d1.at(-1)?.via, answers: pageOk.got.map((t) => JSON.parse(t).t) })]);
    // (the twin's socket ends with its generation, so the failing open below can't find it open)
    await adapter.rowEnd({ control: true });
    const before = (await docStub(CTL, doc).testDeliveries()).length;
    let upSent = 0;
    const pageK3 = stub();
    const nf0 = adapter.noFallback;
    await routeBatch(batchOf(7, doc, "ctlclient01", 2, ["00000000001_ctlclient01"]), pageK3, () => upSent++, { failOpen: true });
    await sleep(1500);
    const after = (await docStub(CTL, doc).testDeliveries()).length;
    out.push([upSent === 0 && pageK3.got.length === 0 && after === before && adapter.noFallback === nf0 + 1,
      "K-A3: a document socket that can't be opened: the batch is sent no other way (the server's log has no delivery) and gets no answer: " + J({ upSent, answers: pageK3.got.length, deliveries: [before, after], noFallback: adapter.noFallback - nf0 })]);
    await adapter.rowEnd({ control: true });
  }
  // K-A4 (E1): a leftover route with every close succeeding: caught only by the census
  {
    adapter.afterClear = () => adapter.routes.set("0:99", { gen: adapter.gen, conn: 0, pageSend() {} });
    const end = await adapter.rowEnd({ control: true });
    adapter.afterClear = null;
    out.push([!end.ok && end.steps.length === 0 && end.census.routes === 1,
      "K-A4: a route left behind, every close succeeding: the row end's census alone catches it (not ok): " + J({ ok: end.ok, steps: end.steps, census: end.census })]);
    adapter.routes.clear();
  }
  // K-A5 (A2-CODE-2): two page connections, the same generation, the same req, the same document, both batches in flight
  // at once (two clients, so both commit): each gets exactly its own answer, once; and a connection's socket can't
  // deliver to another connection's route: A's socket answers a req 9 while C holds a live route for req 9 (the route a
  // batch of C's in flight holds), and C gets nothing, its route left as it was
  {
    const A = stub(), B = stub(), C = stub();
    await Promise.all([routeBatch(batchOf(7, doc2, "ctlclient02", 1), A, () => {}), routeBatch(batchOf(7, doc2, "ctlclient03", 1), B, () => {})]);
    await until(() => A.got.length > 0 && B.got.length > 0);
    await sleep(500);
    const d0 = (await docStub(CTL, doc2).testDeliveries()).length;
    adapter.routes.set(`${C.conn}:9`, { gen: adapter.gen, conn: C.conn, pageSend: (t) => C.send(t) });
    const aws = adapter.docs.get(`${A.conn}:${doc2}`)?.ws;
    try { aws?.send(J(batchOf(9, doc2, "ctlclient02", 2, ["00000000001_ctlclient02"]))); } catch {}
    await until(() => C.got.length > 0, 1500);
    const d1 = (await docStub(CTL, doc2).testDeliveries()).length;
    const cRoute = adapter.routes.has(`${C.conn}:9`);
    adapter.routes.delete(`${C.conn}:9`);
    // (the answers: frames with a req; pushes with none (watching, batches) are the document's, relayed to its page as they come)
    const ans = (p) => p.got.map((t) => JSON.parse(t)).filter((m) => m.req !== undefined).map((m) => ({ t: m.t, req: m.req, new: m.batch?.new }));
    const once = (p) => ans(p).length === 1 && ans(p)[0].t === "ack" && ans(p)[0].req === 7 && ans(p)[0].new === 1;
    out.push([!!aws && d1 === d0 + 1 && once(A) && once(B) && C.got.length === 0 && cRoute,
      "K-A5: two pages with the same req, in flight at once, get exactly their own answers, and a connection's socket never delivers to another's route: " + J({ A: ans(A), B: ans(B), C: ans(C), aSocketAnswered: d1 === d0 + 1, cRouteKept: cRoute })]);
    await adapter.rowEnd({ control: true });
  }
  // K-A6 (A2-CODE-3): the front's own upgrade, its upstream held past its generation's end: disposed on arrival, both
  // sides, refused (the page's socket never opens); the census exact
  {
    const late0 = adapter.lateDisposed;
    adapter.frontDelayMs = 1500;
    let opened = false, ended = false;
    const ws = new WebSocket(origin.replace(/^http/, "ws") + "/api/sync/v1/account");
    ws.addEventListener("open", () => { opened = true; });
    ws.addEventListener("close", () => { ended = true; });
    ws.addEventListener("error", () => { ended = true; });
    await sleep(300);
    const end = await adapter.rowEnd({ control: true });
    adapter.frontDelayMs = 0;
    await until(() => ended, ADAPTER_IO_MS);
    const c = adapter.census();
    out.push([end.ok && !opened && ended && adapter.lateDisposed === late0 + 1 && c.pages === 0 && c.sockets === 0 && c.opens === 0,
      "K-A6: a front upgrade whose upstream opens after its generation ended is disposed on arrival and refused; the census exact: " + J({ opened, ended, lateDisposed: adapter.lateDisposed - late0, end: end.census, now: c })]);
    try { ws.close(); } catch {}
  }
  // K-A7 (A2-CODE-3): a page socket whose close never completes: the row end answers not ok within its bound
  {
    const conn = ++connSeq;
    adapter.pages.set(conn, { gen: adapter.gen, conn, closed: false, close: () => new Promise(() => {}) });
    const t0 = Date.now();
    const end = await adapter.rowEnd({ control: true });
    const ms = Date.now() - t0;
    out.push([!end.ok && end.steps.some((x) => x === `close page socket ${conn}: timeout`) && ms < ADAPTER_IO_MS + 2000,
      "K-A7: a page socket whose close never completes: the row end answers not ok within its bound (a stop): " + J({ ok: end.ok, steps: end.steps, ms })]);
    adapter.pages.delete(conn);
  }
  // K-A8 (A2-CODE-4): two concurrent ticket acquisitions in one generation: one socket, the same acquisition for both
  {
    const g = adapter.gen, o0 = adapter.ticketOpens;
    const [t1, t2] = await Promise.all([ticketSocket(g), ticketSocket(g)]);
    const end = await adapter.rowEnd({ control: true });
    out.push([t1 !== null && t1 === t2 && adapter.ticketOpens === o0 + 1 && end.ok,
      "K-A8: concurrent ticket acquisitions are one, single-flight (one socket opened), and it is closed at the row end: " + J({ same: t1 === t2, opened: adapter.ticketOpens - o0, end: end.census })]);
  }
  // K-A9 (A2-CODE-4): a late resource whose close never completes: its disposal returns within its bound, counted as
  // undisposed, which fails the next row end
  {
    const never = { readyState: 1, addEventListener() {}, close() {} };
    const u0 = adapter.undisposed, t0 = Date.now();
    const r = await Promise.race([dispose(never), sleep(ADAPTER_IO_MS + 2000).then(() => "hung")]);
    const ms = Date.now() - t0;
    const end = await adapter.rowEnd({ control: true });
    out.push([r === false && adapter.undisposed === u0 + 1 && ms < ADAPTER_IO_MS + 1000 && !end.ok && end.census.undisposed === u0 + 1,
      "K-A9: a disposal whose close never completes returns within its bound, counted, and fails the row end: " + J({ r, ms, undisposed: adapter.undisposed - u0, end: end.ok })]);
    adapter.undisposed = u0;
  }
  const closedOwn = await dispose(own);
  pageHello = null;
  const final = await adapter.rowEnd({ control: true });
  out.push([final.ok && closedOwn, "controls: the adapter clean after them: " + J(final.census)]);
  return out;
}

// ---- the front: the page, its files, /__ctl, and the site's API proxied (the PUT logged for P0-b)
const readBody = (req) => new Promise((ok) => { const parts = []; req.on("data", (d) => parts.push(d)); req.on("end", () => ok(Buffer.concat(parts))); });
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const p = u.pathname;
  try {
    if (p === "/" || p === "/ws.js" || p === "/cases.js") {
      const bytes = readFileSync(join(site, p === "/" ? "index.html" : p.slice(1)));
      if (p === "/ws.js") served.push(sha(bytes));
      res.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html", "cache-control": "no-store" });
      return res.end(bytes);
    }
    if (p === "/__ctl") {
      let body;
      try { body = JSON.parse((await readBody(req)).toString() || "null"); } catch { body = null; }
      const out = await floorControl(body);
      res.writeHead(out.status, { "content-type": "application/json" });
      return res.end(J(out.body));
    }
    if (!p.startsWith("/api/") && !p.startsWith("/auth/")) { res.writeHead(404); return res.end(); }
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const headers = {};
    for (const k of ["content-type", "content-length", "x-sync-account", "x-sync-generation", "x-sync-release"]) if (req.headers[k]) headers[k] = req.headers[k];
    const r = await upstream(req.method, p + u.search, headers, body);
    const out = Buffer.from(await r.arrayBuffer());
    if (req.method === "PUT") fl({ k: "http", method: "PUT", path: p, status: r.status, body: out.toString("utf8").slice(0, 500) });
    const h = {};
    r.headers.forEach((v, k) => { if (k !== "set-cookie" && k !== "content-length" && k !== "content-encoding") h[k] = v; });
    res.writeHead(r.status, h);
    res.end(out);
  } catch (e) {
    fatal.push(`the front: ${e?.stack ?? e}`);
    res.writeHead(500);
    res.end(String(e));
  }
});
const wss = new WebSocketServer({ noServer: true });
/** The front's account socket for a page (A2-CODE-3): owned by the generation current when its upgrade began, captured
 * before any await; its upstream open bounded (openUp; K-A6's seam can hold it); one whose generation ended meanwhile is
 * disposed on arrival, both sides, and refused; a live one is in the adapter's census (`pages`) until both its sides have
 * closed, and the row end closes it, bounded.  Each page connection has its own `conn`: its document sockets and routes
 * are its own (A2-CODE-2) */
server.on("upgrade", async (req, socket, head) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p !== "/api/sync/v1/account") return socket.destroy();
  const gen = adapter.gen, conn = ++connSeq;
  const open = { gen, what: `page socket ${conn}` };
  adapter.opens.add(open);
  let up = null;
  try {
    if (adapter.frontDelayMs) await sleep(adapter.frontDelayMs);
    up = await openUp(p);
  } finally {
    adapter.opens.delete(open);
  }
  const refuse = () => { try { socket.write("HTTP/1.1 503 refused\r\nconnection: close\r\n\r\n"); } catch {} socket.destroy(); };
  if (!up) return refuse();
  if (adapter.gen !== gen) { adapter.lateDisposed++; await dispose(up); return refuse(); }
  wss.handleUpgrade(req, socket, head, (client) => {
    let upClosed = false, clientClosed = false, closing = false, done;
    const closedBoth = new Promise((ok) => (done = ok));
    const entry = { gen, conn, closed: false, close: () => { closeBoth(1000); return closedBoth; } };
    const settle = () => { if (upClosed && clientClosed && !entry.closed) { entry.closed = true; done(); } };
    const okCode = (c) => (c === 1000 || (c >= 3000 && c <= 4999) ? c : 1000);
    const closeBoth = (code = 1000) => { if (closing) return; closing = true; try { up.close(1000, "front"); } catch {} try { client.close(okCode(code), "front"); } catch {} };
    const page = { conn, send: (t) => { try { client.send(t); } catch {} }, close: (code) => { fl({ k: "close", code }); closeBoth(code); } };
    adapter.pages.set(conn, entry);
    // (a generation that ended between the check above and the handshake: this socket is late too)
    if (adapter.gen !== gen) { adapter.lateDisposed++; closeBoth(1000); }
    client.on("message", async (data) => {
      const text = data.toString();
      let m;
      try { m = JSON.parse(text); } catch { m = {}; }
      fl({ k: "sent", t: m.t, req: m.req, ...(m.t === "batch" ? { doc: m.doc } : {}) });
      if (m.t === "batch" || m.t === "doc_claim" || m.t === "doc_fence" || m.t === "ticket") noteDoc(m.doc);
      if (m.t === "hello") pageHello = { account, text };
      if (DOC_SOCKET && m.t === "batch") return routeBatch(m, page, (t) => { try { up.send(t); } catch {} });
      try { up.send(text); } catch {}
    });
    client.on("close", (code) => { clientClosed = true; closeBoth(code); settle(); });
    up.addEventListener("message", (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { m = {}; }
      fl({ k: "got", t: m.t, req: m.req, code: m.code, detail: m.t === "error" ? m.detail : undefined });
      page.send(e.data);
    });
    up.addEventListener("close", (e) => { upClosed = true; fl({ k: "close", code: e.code }); closeBoth(e.code); settle(); });
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
await setFloors(FLOORS_RESET, []);
const controlResults = await controls();

/** T2: a fresh old-front page under R = 1 (served 1), set before it loads; its hellos counted at the SERVER, from its
 * device only, for 612 s from the first; each refused; the gaps and the drift bound; nothing changed on either side */
async function t2Row(send, ev) {
  const out = [];
  await setFloors({ reload: 1, compat: 0, served: 1 }, []);
  pageHello = null;
  await send("Page.navigate", { url: `${origin}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const pinned = await ev("Math.random() === 0 && Math.random() === 0");
  out.push([pinned === true, "T2: Math.random pinned to 0 on the page (the injected script, not a bundle input): " + pinned]);
  const outbox = `(async () => { const all = (db, st) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); const ops = await all(window.t2.w.ws, "ops"); const rec = await all(window.t2.w.ws, "outbox"); return { ops: ops.length, opBytes: JSON.stringify(ops).length, records: rec.length, recBytes: JSON.stringify(rec).length }; })()`;
  await ev(`(async () => { const W = await import("./ws.js"); const post = (p, b) => fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); await post("/auth/dev", { token: "dev-token", account_id: ${J(T2_ACCOUNT)} }); await post("/api/sync/v1/enable", {}); localStorage.clear(); const w = await W.Workspace.open({ name: "ws-t2", mainName: "main-t2" }); await w.mkdir("/t2"); window.t2 = { w }; return true; })()`);
  const box0 = await ev(outbox);
  const snap0 = await snapshotOf(T2_ACCOUNT);
  await ev(`(async () => { const W = await import("./ws.js"); const c = new W.SyncClient(window.t2.w, { origin: location.origin }); c.run = c.start(); window.t2.c = c; return true; })()`);
  // (the page's device, from its own hello; the server's log of every hello, refused or not)
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(T2_ACCOUNT)));
  let device = null;
  for (let i = 0; i < 200 && !device; i++) { await sleep(50); try { device = pageHello && pageHello.account === T2_ACCOUNT ? JSON.parse(pageHello.text).device : null; } catch {} }
  const hellosOf = async () => (await acct.testHellos()).filter((h) => h.device === device).map((h) => ({ at: h.at, refused: h.refused })).sort((a, b) => a.at - b.at);
  let hs = [];
  for (let i = 0; i < 300 && !hs.length; i++) { await sleep(100); hs = await hellosOf(); }
  if (!hs.length) return [...out, [false, "T2: no hello from the page's device reached the server: " + J({ device })]];
  const first = hs[0].at;
  // (to 612 s from the first, then read once: E3)
  while (Date.now() < first + 612_000) await sleep(1000);
  hs = await hellosOf();
  const endAt = Date.now();
  const rel = hs.map((h) => h.at - first);
  const counted = hs.filter((h) => h.at - first < 600_000);
  const at600 = hs.filter((h) => h.at - first >= 600_000).map((h) => h.at - first);
  const nearEdge = rel.filter((t) => { const m = t % 60_000; return m < T2_D || m > 60_000 - T2_D; }).filter((t) => t > 0);
  const nominal = [800, 1600, 3200, 6400];
  const gaps = rel.slice(1).map((t, i) => t - rel[i]);
  const bad = gaps.map((g, i) => ({ i, g, n: nominal[i] ?? 12_000 })).filter((x) => !(x.g >= x.n - T2_D && x.g < x.n + T2_E));
  let cum = 0;
  const drift = rel.slice(1).map((t, i) => { cum += nominal[i] ?? 12_000; return Math.abs(t - cum); });
  const perMinute = Array.from({ length: 10 }, (_, k) => counted.filter((h) => h.at - first >= k * 60_000 && h.at - first < (k + 1) * 60_000).length);
  out.push([gaps.length > 0 && gaps[0] >= 800 && gaps[0] < 800 + T2_E, "T2 (B6): gap 1 in [800, 800 + e): the pin proved: " + gaps[0]]);
  out.push([bad.length === 0, "T2 (B6): every gap in [nominal - d, nominal + e) (800, 1600, 3200, 6400, then 12000; d 50, e 400 ms): " + J({ bad: bad.slice(0, 5), gaps: gaps.slice(0, 8) })]);
  out.push([drift.every((x) => x < 12_000), "T2 (E4): the cumulative drift under 12 s at every hello: max " + Math.max(0, ...drift)]);
  out.push([nearEdge.length === 0, "T2 (B6): no hello within d of a minute boundary (else a STOP): " + J(nearEdge)]);
  out.push([counted.length === 53 && J(perMinute) === J([8, 5, 5, 5, 5, 5, 5, 5, 5, 5]), "T2 (E3): 53 hellos in [0, 600 s) from the first (8, then 5 a minute): " + J({ counted: counted.length, perMinute, at600 })]);
  out.push([counted.every((h) => h.refused), "T2 (B7): every counted hello REFUSED (the server's log, the page's device only): " + counted.filter((h) => !h.refused).length + " not refused"]);
  out.push([endAt >= first + 612_000, "T2 (E3): the row ends at or after 612 s from the first hello: " + (endAt - first)]);
  const box1 = await ev(outbox);
  const snap1 = await snapshotOf(T2_ACCOUNT);
  out.push([snap0 !== null && snap1 !== null && snap1 === snap0 && J(box1) === J(box0) && box0.ops >= 1, "T2: unchanged: the page's ops and outbox (count and bytes), the account's digest and R2: " + J({ box0, box1, snapshot: snap0 !== null && snap1 === snap0 })]);
  console.log("  T2 raw hello times (ms from the first): " + J(rel));
  await ev("(async () => { await window.t2.c.stop(); await window.t2.c.run; return true; })()").catch(() => null);
  return out;
}

// ---- Chrome, over the DevTools protocol
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-floor-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(100); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? J(m.params.exceptionDetails));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 2000)); return r.result?.value; };
  await send("Runtime.enable");
  // (the Page domain enabled first: without it the script isn't installed, as the first T2 run showed)
  if (T2) { await send("Page.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source: T2_PIN }); }
  await send("Page.navigate", { url: `${origin}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const limit = Number(process.env.RUN_LIMIT_S ?? 900) * 1000;
  let timer;
  const out = await Promise.race([
    ev(`window.run(${J(T2 ? "P0-0" : process.env.ONLY ?? "")})`),
    new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), limit); }),
  ]);
  clearTimeout(timer);
  if (T2) out.results.push(...(await t2Row(send, ev)));
  // (the final cleanup: the adapter's census once more, every hold released)
  const final = await adapter.rowEnd();
  const results = [...controlResults, ...out.results];
  // (B1, E2: the SERVER's own record of every batch it was asked to commit, by socket kind: in DOC_SOCKET mode each
  // came by a document socket, in account mode each by the account socket; P0-c's document has its positive batch and
  // its held one at least.  Not in T2, whose run has no P0-c)
  if (!T2) {
    const want = DOC_SOCKET ? "doc" : "account";
    const all = [];
    for (const [acct, docs] of docsOf) for (const doc of docs) for (const d of await docStub(acct, doc).testDeliveries()) all.push({ acct, ...d });
    const byDoc = new Map();
    for (const d of all) byDoc.set(d.doc, (byDoc.get(d.doc) ?? 0) + 1);
    const wrong = all.filter((d) => d.via !== want);
    results.push([all.length >= 2 && wrong.length === 0 && [...byDoc.values()].some((n) => n >= 2),
      `B1 (server witness, ${want} mode): every batch the server was asked to commit came via "${want}", and P0-c's document has its positive and held batches: ` + J({ batches: all.length, perDoc: Object.fromEntries(byDoc), wrong: wrong.slice(0, 5), noFallback: adapter.noFallback })]);
  }
  const fails = results.filter(([ok]) => !ok).map(([, what]) => what);
  for (const e of errors) fails.push("page error: " + e);
  for (const f of fatal) fails.push("runner: " + f);
  if (out.stopped) fails.push("stopped: " + out.stopped);
  if (!final.ok) fails.push("the final cleanup: " + J(final));
  console.log(`  cases: web/workspace/sync-floor-cases.js sha256 ${CASES_SHA}; old front ${prov.head}, bundle ${prov.bundle}; mode ${DOC_SOCKET ? "DOC_SOCKET" : "account"}`);
  for (const [ok, what] of results) console.log(`  ${ok ? "ok" : "FAIL"} ${what}`);
  console.log(`  rows: ${J(out.rows)}`);
  if (fails.length) console.error(`FAIL: ${fails.length} of ${results.length} checks\n  ` + fails.join("\n  "));
  else { console.log(`ok: the floor rows on the cloud server (${DOC_SOCKET ? "DOC_SOCKET" : "account"} mode), ${results.length} checks`); code = 0; }
  ws.close();
} catch (e) {
  console.error("FAIL: " + (e?.stack ?? e));
} finally {
  const exited = chrome.exitCode !== null || chrome.signalCode !== null ? Promise.resolve() : new Promise((ok) => chrome.once("exit", ok));
  chrome.kill();
  await Promise.race([exited, sleep(5000)]);
  server.close();
  await mf.dispose().catch(() => {});
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code);
