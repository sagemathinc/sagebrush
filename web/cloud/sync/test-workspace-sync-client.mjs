// ci: web-sync.12 order=130 chrome env=SYNC_REQUIRE_CLAIM=1
// Sync client step 3 (design/sync-client.md §3, C1, L2, L3, L4) in headless Chromium against the sync service in
// Miniflare: the sender lock, the account socket, hello/welcome/index/pull_index, ops and acks, lost acks,
// refusals (the rebuild asked for, never done here), pace and backoff, uploads.  Every client is end-to-end encrypted
// unless its case says it isn't.  The page is served by a small front here, which also proxies the site's API to
// Miniflare (the socket too) on the page's own origin, keeps the session cookie, and can drop, fake or hold what
// passes, as a network or a server would.  The cases are in
// core's web/workspace/sync-client-cases.js, at core.lock.
//   CHROME=google-chrome node web/cloud/sync/test-workspace-sync-client.mjs     (in the core overlay: scripts/with-core.sh)
// It runs as two parts side by side, each with its own server, front, Chrome and time limit: the cases mostly wait,
// and all of them in one page took more than ten minutes.  PART=1/2 runs one part alone, ONLY=caseA,caseB those cases.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { devtoolsPort } from "../../test-port.mjs";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const PARTS = 2, PART = process.env.PART ?? "";
if (PART && !(/^[1-9]\/[1-9]$/.test(PART) && Number(PART[2]) === PARTS && Number(PART[0]) <= PARTS)) throw new Error(`PART=${PART}: 1/${PARTS} to ${PARTS}/${PARTS}`);
if (!PART && !process.env.ONLY) {
  // (each part's output whole, when it ends; a part that fails doesn't stop the other)
  const kids = new Set();
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { for (const k of kids) k.kill(sig); });
  const ended = await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((ok) => {
    const part = `${i + 1}/${PARTS}`, out = [], t0 = Date.now(), { CDP_PORT: _port, ...env } = process.env;
    const k = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...env, PART: part }, stdio: ["ignore", "pipe", "pipe"] });
    kids.add(k);
    for (const s of [k.stdout, k.stderr]) s.on("data", (d) => out.push(d));
    k.on("error", (e) => { kids.delete(k); console.error(`FAIL: part ${part} didn't start: ${e.message}`); ok(null); });
    k.on("close", (code, signal) => {
      kids.delete(k);
      const text = Buffer.concat(out).toString(), n = /^ok: sync's client \(step 3\), part \d\/\d, (\d+) checks$/m.exec(text)?.[1];
      console.log(`---- part ${part}, ${Math.round((Date.now() - t0) / 1000)} s\n${text}`);
      if (code !== 0 || !n) console.error(`FAIL: part ${part} ended with ${signal ?? code}`);
      ok(code === 0 && n ? Number(n) : null);
    });
  })));
  if (ended.includes(null)) process.exit(1);
  console.log(`ok: sync's client (step 3), ${ended.reduce((a, b) => a + b)} checks, in ${PARTS} parts`);
  process.exit(0);
}

const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const { WebSocketServer } = require("ws");

const SITE = "https://sagebrush.test";
// (each case signs in its own account, so none sees another's log: 97 of them, six times 99 more, then FULL and SMALL, which end the
// cases' pool, as core's reference run has them; an id's index stays under 100, its last group 12 hex digits.  The
// sync Worker's SYNC_ACCOUNTS is this whole list)
const accountId = (i) => `c1c1c1c1-${String(i).padStart(4, "0")}-4c1c-8c1c-c1c1c1c1c1${String(i).padStart(2, "0")}`;
const accountId2 = (i) => `c2c2c2c2-${String(i).padStart(4, "0")}-4c2c-8c2c-c2c2c2c2c2${String(i).padStart(2, "0")}`;
const accountId3 = (i) => `c3c3c3c3-${String(i).padStart(4, "0")}-4c3c-8c3c-c3c3c3c3c2${String(i).padStart(2, "0")}`;
const accountId4 = (i) => `c4c4c4c4-${String(i).padStart(4, "0")}-4c4c-8c4c-c4c4c4c4c4${String(i).padStart(2, "0")}`;
const accountId5 = (i) => `c5c5c5c5-${String(i).padStart(4, "0")}-4c5c-8c5c-c5c5c5c5c5${String(i).padStart(2, "0")}`;
const accountId6 = (i) => `c6c6c6c6-${String(i).padStart(4, "0")}-4c6c-8c6c-c6c6c6c6c6${String(i).padStart(2, "0")}`;
const accountId7 = (i) => `c7c7c7c7-${String(i).padStart(4, "0")}-4c7c-8c7c-c7c7c7c7c7${String(i).padStart(2, "0")}`;
// (the limits each has, from the test entry's plan seam (the test_plans table, written below): most roomy; FULL's
// storage is small; SMALL's files are)
const FULL = accountId(87), SMALL = accountId(88);
const ACCOUNTS = [...Array.from({ length: 99 }, (_, i) => accountId(i)).filter((a) => a !== FULL && a !== SMALL), ...Array.from({ length: 99 }, (_, i) => accountId2(i)), ...Array.from({ length: 99 }, (_, i) => accountId3(i)), ...Array.from({ length: 99 }, (_, i) => accountId4(i)), ...Array.from({ length: 99 }, (_, i) => accountId5(i)), ...Array.from({ length: 99 }, (_, i) => accountId6(i)), ...Array.from({ length: 99 }, (_, i) => accountId7(i)), FULL, SMALL];
const limitsOf = (a) => a === FULL ? { storage_bytes: 10_000, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 20 } }
  : a === SMALL ? { storage_bytes: 1 << 20, max_file_bytes: 5_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 20 } }
  : { storage_bytes: 64 << 20, max_file_bytes: 50 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 64 << 20 } };

const site = mkdtempSync(join(tmpdir(), "sb-sc-site-"));
// The Worker is the test entry's, with the cases' own controls on its account object (/__test/case, below).  The server
// checks what it always checks of a sealed op (its head, its signature by a current device, its order, its references);
// only the key chain is planted: the cases' devices and heads (sync-client-cases.js, sealedFixture) are written where the
// chain keeps its newest state, not appended as signed entries, which test-e2e-chain.mjs tests.  The first one goes in
// through the server's own e2eAppend, so what the account synced in the clear is marked as at any chain's start.
writeFileSync(join(site, "worker-entry.js"), `
import base, { SyncAccount as Base, SyncDoc } from ${JSON.stringify(join(here, "./test-entry.ts"))};
import { E2E_SCHEMA } from ${JSON.stringify(join(here, "../../sync/e2e-chain.ts"))};
import { accountHash } from ${JSON.stringify(join(here, "../../sync-protocol/protocol.ts"))};
export { SyncDoc };
const unb = (x) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export class SyncAccount extends Base {
  // (what a case set, kept in a table: this object may be evicted while its sockets sleep)
  seam(k) {
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'test_case'")) return null;
    const r = this.one("SELECT v FROM test_case WHERE k = ?", k);
    return r ? JSON.parse(r.v) : null;
  }
  setSeam(k, v) {
    this.sql.exec("CREATE TABLE IF NOT EXISTS test_case (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    this.sql.exec("INSERT OR REPLACE INTO test_case (k, v) VALUES (?, ?)", k, JSON.stringify(v));
  }
  // (an account with no key chain yet syncs in the clear here, for the cases about what was synced before the keys)
  sealedHere() { return this.encrypted() && !this.seam("takePlain"); }
  e2e(account, bind) {
    const store = super.e2e(account, bind), sql = this.sql;
    if (!store.planted) {
      const top = () => JSON.parse(sql.exec("SELECT entry FROM e2e_chain ORDER BY seq DESC LIMIT 1").toArray()[0].entry);
      store.planted = true;
      Object.defineProperty(store, "account", { get: () => top().account });
      store.currentSigner = async (id) => { const k = top().signers[id]; return k ? unb(k) : null; };
      store.append = async ({ planted: c }, { genesis }) => store.transaction(() => {
        const seq = store.storedSeq() + 1;
        for (const s of E2E_SCHEMA) sql.exec(s);
        if (seq === 0) genesis();
        sql.exec("INSERT INTO e2e_chain (seq, entry, head) VALUES (?, ?, ?)", seq, JSON.stringify({ account: c.account, signers: Object.fromEntries(c.signers) }), c.head);
        sql.exec("INSERT OR REPLACE INTO e2e_head (id, seq, head, epoch, devices, base, generation, recovery_sign, recovery_key) VALUES (1, ?, ?, 1, ?, 0, ?, '', '')", seq, c.head, JSON.stringify(c.signers.map(([id]) => id)), c.generation);
        return { seq, head: c.head };
      });
    }
    return store;
  }
  // (one op refused with a code, once, as the reference server's refuseSealed does: sent on without its form, so the
  // server itself refuses it in its order, and what follows it stays undecided; then the code asked for is written)
  async sealedOps(att, device, list) {
    this.defaultCap ??= this.sealedCap;
    this.sealedCap = this.seam("cap") ?? this.defaultCap;
    const r = this.seam("refuse"), i = r && Array.isArray(list) ? list.findIndex((o) => o?.dseq === r.dseq) : -1;
    if (i < 0 || r.dseq < Number(this.one("SELECT next_dseq FROM devices WHERE device = ?", device).next_dseq)) return super.sealedOps(att, device, list);
    const last = String(this.one("SELECT env_sha256 FROM ops WHERE device = ? ORDER BY dseq DESC LIMIT 1", device)?.env_sha256 ?? "");
    if (i === 0 && list[0].after !== last) return super.sealedOps(att, device, list);
    const out = await super.sealedOps(att, device, list.map((o, k) => (k === i ? { dseq: o.dseq, head: o.head, chain_gen: o.chain_gen } : o)));
    if (out[i].code !== undefined) {
      this.setSeam("refuse", null);
      this.sql.exec("UPDATE refused SET code = ? WHERE device = ? AND dseq = ?", r.code, device, r.dseq);
      out[i].code = r.code;
    }
    return out;
  }
  async testCase(a) {
    switch (a.cmd) {
      // (as a reset is charged, not as an append, of which an account has 30 a minute)
      case "chain": return this.e2eAppend({ account: a.account, planted: a.chain, entry: '{"body":{"op":"reset"}}' });
      case "seam": this.setSeam(a.k, a.v); return { ok: true };
      case "refs": return { refs: Number(this.one("SELECT refs FROM holdings WHERE sha256 = ?", a.address)?.refs ?? 0) };
      case "indexRefs": return { rows: this.sql.exec("SELECT address, add_seq, released_seq FROM index_refs ORDER BY add_seq, address").toArray().map((r) => [r.address + ":" + r.add_seq, r.released_seq]) };
    }
  }
}
export default {
  ...base,
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname !== "/__test/case") return base.fetch(req, env, ctx);
    const a = await req.json(), ns = env.SYNC_ACCOUNT;
    return Response.json(await ns.get(ns.idFromName("acct:" + (await accountHash(a.account)))).testCase(a));
  },
};
`);
const script = execFileSync("bun", ["build", join(site, "worker-entry.js"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
// (index.ts, and the test hooks it doesn't export, as the reference runner bundles them)
writeFileSync(join(site, "ws-entry.ts"), `export * from ${JSON.stringify(join(here, "../../workspace/index.ts"))};\nexport { DROP_HOOK } from ${JSON.stringify(join(here, "../../workspace/api.ts"))};\n`);
execFileSync("bun", ["build", join(site, "ws-entry.ts"), "--outfile", join(site, "ws.js"), "--target", "browser", "--format", "esm"], { stdio: "inherit" });
copyFileSync(join(here, "../../workspace/sync-client-cases.js"), join(site, "cases.js"));
// (the sealing module and an epoch's keys, a bundle of their own, as the reference runner makes it: every case's client is
// end-to-end encrypted unless the case says it isn't, and the workspace's bundle carries none of it)
writeFileSync(join(site, "sealkit-entry.ts"), `export * from ${JSON.stringify(join(here, "../../workspace/sync-seal.ts"))};\nexport { deriveEpochKeys } from ${JSON.stringify(join(here, "../../workspace/e2e/keys.ts"))};\nexport { openIndexOp, signIndexOp } from ${JSON.stringify(join(here, "../../workspace/e2e/index-op.ts"))};\nexport { mintDocCek } from ${JSON.stringify(join(here, "../../workspace/e2e/doc-cek.ts"))};\n`);
execFileSync("bun", ["build", join(site, "sealkit-entry.ts"), "--outfile", join(site, "sealkit.js"), "--target", "browser", "--format", "esm"], { stdio: "inherit" });
const CASE_NAMES = [...readFileSync(join(site, "cases.js"), "utf8").matchAll(/^const CASES = \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((n) => n.trim())).filter(Boolean);
// (cases that need what only the reference server can do, by name, each with its reason: said, never silently left out)
const REF_ONLY = {};
for (const [n, why] of Object.entries(REF_ONLY)) {
  if (!CASE_NAMES.includes(n)) throw new Error(`REF_ONLY names ${n}, which isn't a case`);
  console.log(`skipped: ${n} (${why})`);
}
// (the other part's cases, skipped by name: a case this list missed would run in both parts, never in none)
// (the longest first, each to the part with the least so far; SECONDS: what the slow ones take, Dec 24 2026, any other about one.
//  They only even the parts out: a wrong or missing one makes a part longer, nothing else)
const SECONDS = { overtakenOffline: 40, overtakenOffline2: 40, overtakenOffline3: 40, firstTrashPlaces: 61, manyMismatches: 25, noRoomForBoth: 26, overtakenThree: 26, noCopyPlaces: 25, firstTrashFolder: 24, readoptedFolder: 22, noRoomSleeps: 15, overtakenTrash: 14, pace: 13, s5Flood: 12, overtakenAway: 11, readoptedWhose: 11, noCopyKept: 10, readoptedTrash: 10, readoptedModel: 10, overtakenModel: 10, noCopyName: 8, replayCapped: 6, readoptedPurged: 5 };
const takes = (n) => (Object.hasOwn(SECONDS, n) ? SECONDS[n] : 1), sums = Array(PARTS).fill(0), partOf = new Map();
for (const n of CASE_NAMES.filter((n) => !Object.hasOwn(REF_ONLY, n)).sort((a, b) => takes(b) - takes(a))) {
  const k = sums.indexOf(Math.min(...sums));
  sums[k] += takes(n);
  partOf.set(n, k + 1);
}
const OTHERS = PART ? [...partOf].filter(([, k]) => k !== Number(PART[0])).map(([n]) => n) : [];
// (the protocol's own batch check, as the canonical reference server runs it (sync-protocol's checkFgen and clientOf),
// bundled for this front: every page's batch passes it here first, whatever server is behind)
writeFileSync(join(site, "canon-entry.ts"), `export { checkFgen } from ${JSON.stringify(join(here, "../../sync-protocol/doc-protocol.ts"))};\nexport { clientOf } from ${JSON.stringify(join(here, "../../sync-protocol/protocol.ts"))};\n`);
execFileSync("bun", ["build", join(site, "canon-entry.ts"), "--outfile", join(site, "canon.mjs"), "--target", "node", "--format", "esm"], { stdio: "inherit" });
const canon = await import(pathToFileURL(join(site, "canon.mjs")).href);
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>sync client test</title><script>window.ACCOUNTS = ${JSON.stringify(ACCOUNTS)}; window.FULL = ${JSON.stringify(FULL)}; window.SMALL = ${JSON.stringify(SMALL)}; window.REQUIRE_CLAIM = ${JSON.stringify(process.env.SYNC_REQUIRE_CLAIM === "1")};</script><script type="module">import { run } from "./cases.js"; window.run = run; window.ready = true;</script>`);

const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    name: "sync",
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: ACCOUNTS.join(","), SYNC_URL_KEY: "url-key", SYNC_E2E: "1", FILES_ORIGIN: "https://files.test" },
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    routes: ["sagebrush.test/*", "files.test/*"],
    ratelimits: { SYNC_PREAUTH: { namespace_id: "1001", simple: { limit: 1000000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81001", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91001", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1002", simple: { limit: 1000000, period: 60 } } },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "sync");
for (const { path: m } of shareMigrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
for (const a of ACCOUNTS) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(limitsOf(a))).run();

// ---- the front: the page, and the site's API proxied, with what the cases ask of it (ctl)

let jar = "";
// (the account the session is now: its hash, for the binding checks)
let session = null, sessionAccount = null;
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const ctl = {
  /** answers faked for the next `ops` messages, instead of the server's: [{code, detail}] */
  fakeOps: [],
  /** acks with ops dropped (the next n), then the socket closed if closeAfterDrop */
  dropAcks: 0, closeAfterDrop: false,
  /** connections closed as soon as they open (the next n) */
  closeOnOpen: 0,
  /** the next welcome changed: {generation?, next_dseq?} */
  rewriteWelcome: null,
  /** PUTs held until released */
  holdPut: false,
  /** GETs of the user-content domain (/__files) held until released */
  holdGet: false,
  /** answers for the next `rebuilt` messages, instead of the server's (core's has no `rebuilt`: the server half is
   * the cloud's): [{ack: {floor, count}} | {code, detail} | {hold: true}] (default: an ack with floor = through) */
  rebuilt: [],
  /** `rebuilt` sent on to the real server (core's: it answers "unknown message"), not answered here */
  rebuiltReal: false,
  /** the next n unasked-for index pages (a hello's) dropped */
  dropIndex: 0,
  // (e2e PR 5c: the next ack naming an envelope hash, or the next index serving a sealed op, altered on its way to the
  // page, as a server holding other bytes would answer; and the log served from the entry after `plainSeq` on)
  plainSeq: 0,
  tamperAckHash: 0, tamperIndexEnv: 0, tamperIndexEnvBad: 0, tamperFor: null, tamperIndexHead: null, tamperIndexField: null,
  /** the next n pulled index pages held until `release` (an answer in flight while the page does something else) */
  holdPulled: 0, holdPulledFor: null,
  /** the next n pulled index pages (answers to pull_index) dropped */
  dropPulled: 0,
  /** the next n pulled index pages answered {ops: [], more: true} instead (a page that moves nothing) */
  emptyMore: 0,
  /** HTTP answers faked: [{method, path (a part of it), status, body, times}] */
  fakeHttp: [],
  /** answers faked for the next pull_index requests: [{code, detail}] */
  fakePull: [],
  /** the session switched to this account just before the next socket upgrade, or the next PUT, is forwarded (as
   * another tab signing in would) */
  switchOnUpgrade: null, switchOnPut: null,
  /** the next PUT answered with this, after `ms`: {ms, status, body} (a late answer) */
  delayFakePut: null,
  /** the server's own index_changed passed on to the page.  The cloud's account object sends them (plan-sync-index-
   * changed r1); core's server doesn't.  Off by default, so each case decides when the page hears of a change (it
   * injects notices with `notice`): the server's are dropped and counted (log.serverNotices) */
  serverNotices: false,
};
/** every open proxied socket's closer */
const closers = new Set();
/** every open proxied socket's sender to the page (a notice injected as the server would send it, D8) */
const toPage = new Set();
/** every open proxied socket's path: `dead` once a case ended it with no close (a NAT or Wi-Fi path that stopped) */
const pageSockets = new Set();
const log = { sent: [], got: [], http: [], sockets: 0, open: 0, putsNow: 0, maxPuts: 0, ops: [], bindings: [], rebuilt: [], serverNotices: 0, fgenRefused: 0, batchesUp: 0 };
const held = [];
/** the server's own index_changed dropped by the front over the whole run (log.serverNotices is per case: reset) */
let serverNoticesDropped = 0;
const resetLog = () => Object.assign(log, { sent: [], got: [], http: [], sockets: 0, putsNow: 0, maxPuts: 0, ops: [], bindings: [], rebuilt: [], serverNotices: 0, fgenRefused: 0, batchesUp: 0 });

async function upstream(method, path, headers, body) {
  const h = { origin: SITE, ...headers };
  if (jar) h.cookie = jar;
  const r = await dispatch(mf, SITE + path, { method, headers: h, body, redirect: "manual" });
  const c = r.headers.getSetCookie?.().map((x) => x.split(";")[0]).find((x) => x.startsWith("__Host-sb_session="));
  if (c) {
    jar = c;
    if (path === "/auth/dev") try { sessionAccount = JSON.parse(String(body)).account_id; session = hashOf(sessionAccount); } catch {}
  }
  return r;
}

const signInAs = (account_id) => upstream("POST", "/auth/dev", { "content-type": "application/json" }, JSON.stringify({ token: "dev-token", account_id }));

// a second device, from here: its own socket on the same account
async function probe({ ops = [], sops = [], device = "0f0f0f0f0f0f0f0f" } = {}) {
  const r = await upstream("GET", "/api/sync/v1/account", { upgrade: "websocket" });
  if (r.status !== 101) return { status: r.status };
  const ws = r.webSocket;
  ws.accept();
  const got = [];
  let wake = null;
  ws.addEventListener("message", (e) => { got.push(JSON.parse(e.data)); wake?.(); });
  const next = async (f, ms = 5000) => {
    const t = Date.now();
    for (;;) {
      const i = got.findIndex(f);
      if (i >= 0) return got.splice(i, 1)[0];
      if (Date.now() - t > ms) return null;
      await new Promise((ok) => { wake = ok; setTimeout(ok, 50); });
    }
  };
  ws.send(JSON.stringify({ t: "hello", v: 3, device, name: "probe", index_after: 0 }));
  const welcome = await next((m) => m.t === "welcome");
  const index = [];
  let page = await next((m) => m.t === "index");
  for (let req = 1; page; req++) {
    index.push(...page.ops);
    if (!page.more) break;
    ws.send(JSON.stringify({ t: "pull_index", req, after: index.at(-1).seq }));
    page = await next((m) => m.t === "index" && m.req === req);
  }
  let ack = null;
  if (ops.length || sops.length) {
    ws.send(JSON.stringify(sops.length ? { t: "sops", req: 1000, ops: sops } : { t: "ops", req: 1000, ops }));
    ack = await next((m) => m.req === 1000);
  }
  ws.close(1000, "done");
  return { welcome, index, ack };
}

/** A case's control on the account object (its own, or the signed-in account's) */
async function onObject(a) {
  const r = await dispatch(mf, SITE + "/__test/case", { method: "POST", body: JSON.stringify({ account: sessionAccount, ...a }) });
  const out = await r.json().catch(() => ({ error: `status ${r.status}` }));
  if (out.error) throw new Error(`the account object's ${a.cmd}: ${JSON.stringify(out.error)}`);
  return out;
}

async function control(body) {
  switch (body.cmd) {
    case "set": Object.assign(ctl, body.set); return { ok: true };
    case "log": { const out = JSON.parse(JSON.stringify(log)); if (body.reset) resetLog(); return out; }
    case "closeAll": { const n = closers.size; for (const f of [...closers]) f(1000); return { closed: n }; }
    case "release": { const n = held.length; for (const f of held.splice(0)) f(); return { released: n }; }
    case "dead": { let n = 0; for (const d of pageSockets) if (!d.dead) { d.dead = true; n++; } return { dead: n }; }
    case "probe": return probe(body);
    // (the account's key chain, and what the cases ask of the server's side of sealed ops: on its account object, above.
    // The reference server's are for every account; here they are the signed-in one's)
    case "e2eChain": return onObject({ cmd: "chain", account: body.account, chain: body.chain });
    case "takePlain": return onObject({ cmd: "seam", k: "takePlain", v: body.on });
    case "sealedCap": return onObject({ cmd: "seam", k: "cap", v: body.n });
    case "refuseSealed": return onObject({ cmd: "seam", k: "refuse", v: { dseq: body.dseq, code: body.code } });
    case "sealedRefs": return onObject({ cmd: "refs", account: body.account, address: body.address });
    case "indexRefs": return onObject({ cmd: "indexRefs", account: body.account });
    // (index_changed notices, as the account object sends them (plan-sync-index-changed r1), `times` of them to every
    // open socket: the client's side is tested by injecting them here; the server's own are dropped unless
    // ctl.serverNotices)
    // (a frame of the server's own, pushed to every page socket as the server would push it (no req): 2c-3's docWire)
    case "frame": { let sent = 0; for (const f of toPage) { f(JSON.stringify(body.frame)); sent++; } return { sent }; }
    case "notice": { let sent = 0; for (let i = 0; i < (body.times ?? 1); i++) for (const f of toPage) { f(JSON.stringify({ t: "index_changed", head: body.head })); sent++; } return { sent }; }
    case "reset": Object.assign(ctl, { plainSeq: 0, tamperAckHash: 0, tamperIndexEnv: 0, tamperIndexEnvBad: 0, tamperFor: null, tamperIndexHead: null, tamperIndexField: null, holdPulled: 0, fakeOps: [], dropAcks: 0, closeAfterDrop: false, closeOnOpen: 0, rewriteWelcome: null, holdPut: false, holdGet: false, rebuilt: [], rebuiltReal: false, dropIndex: 0, dropPulled: 0, holdPulledFor: null, emptyMore: 0, fakeHttp: [], fakePull: [], switchOnUpgrade: null, switchOnPut: null, delayFakePut: null, serverNotices: false }); for (const f of held.splice(0)) f(); resetLog(); return { ok: true };
    default: return { error: "unknown" };
  }
}

const readBody = (req) => new Promise((ok) => { const parts = []; req.on("data", (d) => parts.push(d)); req.on("end", () => ok(Buffer.concat(parts))); });
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const p = u.pathname;
  try {
    if (p === "/" || p === "/ws.js" || p === "/cases.js" || p === "/sealkit.js") {
      res.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html" });
      return res.end(readFileSync(join(site, p === "/" ? "index.html" : p.slice(1))));
    }
    if (p === "/__ctl") {
      const out = await control(JSON.parse((await readBody(req)).toString() || "{}"));
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(out));
    }
    // (the user-content domain, for the page: the signed URLs a blob GET redirects to are rewritten to /__files/…,
    // served by the real handler (server.ts handleSyncFiles) on files.test in Miniflare.  Test harness only)
    if (p.startsWith("/__files/")) {
      const entry = { method: req.method, path: p, files: true };
      log.http.push(entry);
      if (ctl.holdGet) await new Promise((ok) => held.push(ok));
      const r = await dispatch(mf, "https://files.test" + p.slice("/__files".length) + u.search, { method: req.method, headers: req.headers.range ? { range: req.headers.range } : {} });
      entry.status = r.status;
      const out = Buffer.from(await r.arrayBuffer());
      const h = {};
      r.headers.forEach((v, k) => { if (k !== "content-encoding") h[k] = v; });
      res.writeHead(r.status, h);
      return res.end(out);
    }
    if (!p.startsWith("/api/") && !p.startsWith("/auth/")) { res.writeHead(404); return res.end(); }
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const isPut = req.method === "PUT";
    const entry = { method: req.method, path: p, bytes: body?.length ?? 0, ...(p.endsWith("/blobs/check") ? { check: JSON.parse(body.toString()).blobs.length } : {}) };
    log.http.push(entry);
    const fake = ctl.fakeHttp.find((f) => f.method === req.method && (!f.path || p.includes(f.path)) && (body?.length ?? 0) >= (f.over ?? 0) && f.times > 0);
    if (fake) {
      fake.times--;
      entry.status = fake.status;
      entry.faked = true;
      res.writeHead(fake.status, { "content-type": "application/json" });
      return res.end(JSON.stringify(fake.body ?? {}));
    }
    if (isPut && ctl.delayFakePut) {
      const f = ctl.delayFakePut;
      ctl.delayFakePut = null;
      entry.faked = true;
      await new Promise((r) => setTimeout(r, f.ms));
      entry.status = f.status;
      res.writeHead(f.status, { "content-type": "application/json" });
      return res.end(JSON.stringify(f.body ?? {}));
    }
    if (isPut && ctl.switchOnPut) {
      await signInAs(ctl.switchOnPut);
      ctl.switchOnPut = null;
      entry.switched = true;
    }
    if (isPut || entry.check !== undefined) Object.assign(entry, { session, bind: req.headers["x-sync-account"] ?? null });
    if (isPut) {
      log.putsNow++;
      log.maxPuts = Math.max(log.maxPuts, log.putsNow);
      if (ctl.holdPut) await new Promise((ok) => held.push(ok));
    }
    const headers = {};
    // (x-sb-ct-sha256: an upload's declared SHA-256 of its bytes, which the server requires since core #1991)
    for (const k of ["content-type", "content-length", "x-sync-account", "x-sync-generation", "x-sb-ct-sha256"]) if (req.headers[k]) headers[k] = req.headers[k];
    let r;
    try {
      r = await upstream(req.method, p + u.search, headers, body);
    } finally {
      if (isPut) log.putsNow--;
    }
    entry.status = r.status;
    const out = Buffer.from(await r.arrayBuffer());
    const h = {};
    r.headers.forEach((v, k) => { if (k !== "set-cookie" && k !== "content-length" && k !== "content-encoding") h[k] = v; });
    if (h.location?.startsWith("https://files.test/")) h.location = "/__files/" + h.location.slice("https://files.test/".length);
    res.writeHead(r.status, h);
    res.end(out);
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});

// the account socket, proxied message by message, so the cases can drop, fake or close
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", async (req, socket, head) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p !== "/api/sync/v1/account") return socket.destroy();
  log.sockets++;
  if (ctl.switchOnUpgrade) {
    await signInAs(ctl.switchOnUpgrade);
    ctl.switchOnUpgrade = null;
    log.switchedUpgrade = (log.switchedUpgrade ?? 0) + 1;
  }
  const r = await upstream("GET", p, { upgrade: "websocket" }).catch(() => null);
  if (!r || r.status !== 101) {
    socket.write(`HTTP/1.1 ${r?.status ?? 502} refused\r\nconnection: close\r\n\r\n`);
    return socket.destroy();
  }
  const up = r.webSocket;
  up.accept();
  // (the session's account when this socket was opened: the one it is authenticated as)
  const socketSession = session;
  let helloAccount = null, helloDevice = null;
  const path = { dead: false };
  wss.handleUpgrade(req, socket, head, (client) => {
    log.open++;
    const okCode = (c) => (c === 1000 || (c >= 3000 && c <= 4999) ? c : 1000);
    let closed = false;
    const closeBoth = (code = 1000) => {
      if (closed) return;
      closed = true;
      closers.delete(closeBoth);
      log.open--;
      try { up.close(1000, "proxy"); } catch {}
      try { client.close(okCode(code), "proxy"); } catch {}
    };
    closers.add(closeBoth);
    const send = (text) => { try { client.send(text); } catch {} };
    toPage.add(send);
    pageSockets.add(path);
    client.on("close", () => { toPage.delete(send); pageSockets.delete(path); });
    if (ctl.closeOnOpen > 0) {
      ctl.closeOnOpen--;
      return closeBoth(1000);
    }
    client.on("message", (data) => {
      const text = data.toString();
      let m;
      try { m = JSON.parse(text); } catch { m = {}; }
      // (sealed sends: `sops`, logged as its own type with the same fields)
      const opsLike = m.t === "ops" || m.t === "sops";
      log.sent.push(opsLike ? { t: m.t, req: m.req, dseqs: m.ops.map((o) => o.dseq), json: m.ops.map((o) => JSON.stringify(o)), at: Date.now() } : { t: m.t, req: m.req, index_after: m.index_after, after: m.after, at: Date.now() });
      if (m.t === "hello") (helloAccount = m.account ?? null), (helloDevice = m.device ?? null);
      if (path.dead) return;
      // (every batch checked as the canonical reference server checks it (§5.8: one generation for each client in its
      // patches, and no other): a failing one is refused here, routed to its request, and never forwarded)
      if (m.t === "batch") {
        let why = null;
        try { canon.checkFgen(m.fgen, new Set((Array.isArray(m.patches) ? m.patches : []).map((p) => canon.clientOf(String(p?.id ?? ""))))); } catch (e) { why = String(e?.message ?? e); }
        if (why !== null) {
          log.fgenRefused++;
          client.send(JSON.stringify({ t: "error", req: m.req, code: "invalid", detail: { message: why } }));
          return;
        }
      }
      if (opsLike) log.bindings.push({ session: socketSession, hello: helloAccount, dseqs: m.ops.map((o) => o.dseq) });
      if (opsLike) log.ops.push(...m.ops.map((o) => JSON.stringify(o)));
      if (m.t === "rebuilt" && ctl.rebuiltReal) log.rebuilt.push({ through: m.through, answer: "server", at: Date.now() });
      if (m.t === "rebuilt" && !ctl.rebuiltReal) {
        const f = ctl.rebuilt.shift() ?? { ack: { floor: m.through, count: 0 } };
        log.rebuilt.push({ through: m.through, answer: f, at: Date.now() });
        const answer = () => client.send(JSON.stringify(f.ack ? { t: "ack", req: m.req, rebuilt: f.ack } : { t: "error", req: m.req, code: f.code, detail: f.detail ?? { message: "faked" } }));
        if (f.hold) held.push(() => { f.ack = f.ack ?? { floor: m.through, count: 0 }; answer(); });
        else answer();
        return;
      }
      if (m.t === "pull_index" && ctl.fakePull.length) {
        const f = ctl.fakePull.shift();
        client.send(JSON.stringify({ t: "error", req: m.req, code: f.code, detail: f.detail ?? { message: "faked" } }));
        return;
      }
      if (opsLike && ctl.fakeOps.length) {
        const f = ctl.fakeOps.shift();
        // (hold: answered only when the test releases it, after it has seen the client's sender idle)
        const answer = () => client.send(JSON.stringify({ t: "error", req: m.req, code: f.code, detail: f.detail ?? { message: "faked" } }));
        if (f.hold) held.push(answer);
        else answer();
        return;
      }
      // (the one place a page's frame goes upstream: batches counted here, so a case can tell a refused batch was never
      // forwarded)
      if (m.t === "batch") log.batchesUp++;
      try { up.send(text); } catch {}
    });
    client.on("close", (code) => closeBoth(code));
    up.addEventListener("message", (e) => {
      // (a socket gone dead without a close: nothing passes)
      if (path.dead) return;
      let m, text = e.data;
      try { m = JSON.parse(e.data); } catch { m = {}; }
      log.got.push({ t: m.t, req: m.req, ops: m.t === "ack" ? m.ops : m.t === "index" ? m.ops?.length : undefined, code: m.code });
      if (m.t === "index_changed" && !ctl.serverNotices) {
        log.serverNotices++;
        serverNoticesDropped++;
        // (marked as filtered, never as `dropped`: the cases' `g.dropped` means a drop they asked for)
        log.got.at(-1).filtered = true;
        return;
      }
      if (m.t === "welcome" && ctl.rewriteWelcome) {
        Object.assign(m, ctl.rewriteWelcome);
        ctl.rewriteWelcome = null;
        client.send(JSON.stringify(m));
        return;
      }
      if (m.t === "index" && Array.isArray(m.ops) && ctl.plainSeq && m.ops.some((o) => o.seq <= ctl.plainSeq)) {
        m.ops = m.ops.filter((o) => o.seq > ctl.plainSeq);
        text = JSON.stringify(m);
      }
      if (m.t === "index" && m.req !== undefined && ctl.emptyMore > 0) {
        ctl.emptyMore--;
        log.got.at(-1).faked = true;
        client.send(JSON.stringify({ t: "index", req: m.req, ops: [], more: true }));
        return;
      }
      if (m.t === "index" && m.req !== undefined && ctl.holdPulled > 0 && (!ctl.holdPulledFor || helloDevice === ctl.holdPulledFor)) {
        ctl.holdPulled--;
        log.got.at(-1).held = true;
        held.push(() => send(text));
        return;
      }
      if (m.t === "index" && m.req !== undefined && ctl.dropPulled > 0) {
        ctl.dropPulled--;
        log.got.at(-1).dropped = true;
        return;
      }
      if (m.t === "index" && m.req === undefined && ctl.dropIndex > 0) {
        ctl.dropIndex--;
        log.got.at(-1).dropped = true;
        return;
      }
      if (m.t === "ack" && m.ops && ctl.dropAcks > 0) {
        ctl.dropAcks--;
        log.got.at(-1).dropped = true;
        if (ctl.closeAfterDrop) closeBoth(1000);
        return;
      }
      if (m.t === "ack" && Array.isArray(m.ops) && ctl.tamperAckHash > 0 && m.ops.some((o) => typeof o.env_sha256 === "string")) {
        ctl.tamperAckHash--;
        const o = m.ops.find((x) => typeof x.env_sha256 === "string");
        o.env_sha256 = (o.env_sha256[0] === "A" ? "B" : "A") + o.env_sha256.slice(1);
        return send(JSON.stringify(m));
      }
      const sealed = m.t === "index" && Array.isArray(m.ops) ? m.ops.find((o) => typeof o.env === "string") : undefined;
      const altered = !ctl.tamperFor || helloDevice === ctl.tamperFor;
      if (sealed && ctl.tamperIndexEnvBad > 0) {
        ctl.tamperIndexEnvBad--;
        sealed.env = "!!not base64!!";
        return send(JSON.stringify(m));
      }
      if (sealed && altered && ctl.tamperIndexField) {
        sealed[ctl.tamperIndexField.field] = ctl.tamperIndexField.value;
        // (sticky: every index this device is served is altered the same way, as a server that keeps serving it would)
        if (!ctl.tamperIndexField.sticky) ctl.tamperIndexField = null;
        return send(JSON.stringify(m));
      }
      if (sealed && altered && ctl.tamperIndexHead) {
        sealed.head = ctl.tamperIndexHead;
        ctl.tamperIndexHead = null;
        return send(JSON.stringify(m));
      }
      if (sealed && altered && ctl.tamperIndexEnv > 0) {
        ctl.tamperIndexEnv--;
        sealed.env = (sealed.env[0] === "A" ? "B" : "A") + sealed.env.slice(1);
        return send(JSON.stringify(m));
      }
      send(text);
    });
    up.addEventListener("close", (e) => closeBoth(e.code));
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome, driven over the DevTools protocol, as the other workspace tests are

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-sc-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--js-flags=--expose-gc", "--enable-precise-memory-info", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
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
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
    if (m.method === "Runtime.consoleAPICalled" && process.env.SHOW_CONSOLE) console.log("page:", m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `${origin}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  // (a watchdog: a run that doesn't end says which case it was in, and the last checks, rather than being killed silently)
  const limit = Number(process.env.RUN_LIMIT_S ?? 720) * 1000;
  let timer;
  const results = await Promise.race([
    ev(`window.run(${JSON.stringify(process.env.ONLY ?? "")}, ${JSON.stringify([...Object.keys(REF_ONLY), ...OTHERS].join(","))})`),
    new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), limit); }),
  ]).catch(async (e) => {
    const where = await Promise.race([ev("JSON.stringify({ progress: window.progress })"), sleep(5000).then(() => "(the page doesn't answer)")]);
    console.error(`FAIL: the run didn't end within ${limit / 1000} s (${e.message}): ${where}`);
    throw e;
  });
  clearTimeout(timer);
  const fails = results.filter(([ok]) => !ok).map(([, what]) => what);
  // (measurements, printed pass or fail)
  for (const [, what] of results) if (/figures/.test(what)) console.log("  " + what);
  // (0 against core's server, which sends none; the cloud's sends them: plan-sync-index-changed r1)
  console.log(`  front: the server's own index_changed notices dropped (ctl.serverNotices off): ${serverNoticesDropped}`);
  for (const e of errors) fails.push("page error: " + e);
  if (fails.length) console.error(`FAIL: ${fails.length} of ${results.length} checks\n  ` + fails.join("\n  "));
  else {
    console.log(`ok: sync's client (step 3),${PART && ` part ${PART},`} ${results.length} checks`);
    if (process.env.SHOW) for (const [, what] of results) console.log("  " + what);
    code = 0;
  }
  ws.close();
} finally {
  // (Chrome's exit awaited before its profile is removed: on a loaded runner it may still be writing there)
  const exited = chrome.exitCode !== null || chrome.signalCode !== null ? Promise.resolve() : new Promise((ok) => chrome.once("exit", ok));
  chrome.kill();
  await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))]);
  server.close();
  await mf.dispose().catch(() => {});
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code);
