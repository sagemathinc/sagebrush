// ci: none (the helpers test-sync, test-harness-smoke and test-doc-sync-cloud import)
// Test helpers for the sync service, shared by web/cloud/sync/test-sync.mjs and by
// core's document-sync tests run against this server (sync-client's
// test-doc-sync.mjs with SERVER=cloud, under scripts/with-core.sh). Test only:
// nothing here is deployed.
//
// - buildEntry, migrate, makeSignIn, makeSocket: test-sync.mjs's own helpers,
//   moved here unchanged.
// - startCloud: one sync Worker in Miniflare (real SyncAccount/SyncDoc on
//   SQLite, D1, R2, the accounts' plans through the test entry's plan seam), listening on a local port so
//   that a browser page's socket can be proxied to it.
import { readdirSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** The Worker's script: `entry` (in this directory) bundled as the tests run it. */
export function buildEntry(entry = "test-entry.ts") {
  return execFileSync("bun", ["build", join(here, entry), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
}

/** Sharing's D1 migrations, every file in order, applied to `db`. */
export async function migrate(db) {
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}

/** `signIn(account_id, origin)`: a session by /auth/dev (the test token), as the cookie's `name=value`. */
export function makeSignIn(fetchAt, SITE) {
  return async function signIn(account_id, origin = SITE) {
    const r = await fetchAt(origin, "/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
}

/** `socket(session, origin, path)`: a socket on the account object, with a queue of the messages it gets. `clientOfId`
 * names a patch id's client (for `ask`'s claims). A suite can supply a batch resend policy, applied after claims. */
export function makeSocket(fetchAt, SITE, clientOfId, sendBatch) {
  return async function socket(session, origin = SITE, path = "/api/sync/v1/account") {
    const r = await fetchAt(SITE, path, { headers: { cookie: session, origin, upgrade: "websocket" } });
    if (r.status !== 101) return { status: r.status };
    const ws = r.webSocket;
    ws.accept();
    const queue = [];
    const waiting = [];
    let closed = null;
    let revoked = false;
    const onClose = [];
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "revoked") revoked = true;
      const w = waiting.findIndex((x) => x.match(m));
      if (w >= 0) waiting.splice(w, 1)[0].resolve(m);
      else queue.push(m);
    });
    ws.addEventListener("close", (e) => {
      closed = e.code;
      for (const f of onClose.splice(0)) f(closed);
    });
    let req = 0;
    const s = {
      status: 101,
      ws,
      queue,
      /** Every automatic claim sent, in send order: { doc, client, req, answer } (answer undefined until it comes; test-sync.mjs's #5986 case). */
      claims: [],
      get closed() { return closed; },
      /** The close code once the socket is closed, or null if it is still open after `ms` (a bound for a failure, never
       *  a wait for success: a close that comes sooner returns at once, so no test depends on how fast the box is). */
      whenClosed(ms = 15000) {
        if (closed !== null) return Promise.resolve(closed);
        return new Promise((resolve) => {
          const t = setTimeout(() => resolve(null), ms);
          onClose.push((code) => (clearTimeout(t), resolve(code)));
        });
      },
      send: (m) => ws.send(JSON.stringify(m)),
      /** The next message `match` accepts, or null after 3 seconds. */
      next(match = () => true) {
        const i = queue.findIndex(match);
        if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
        return new Promise((resolve) => {
          const w = { match, resolve };
          waiting.push(w);
          setTimeout(() => {
            const j = waiting.indexOf(w);
            if (j >= 0) waiting.splice(j, 1), resolve(null);
          }, 3000);
        });
      },
      /**
       * Send a request and wait for its answer (by req).  A batch or a clear's clients are claimed first (r9 §5.8,
       * 2b-3), once each per socket and epoch, and get fgen 0, unless the message says `noClaim` (a test of claims) or
       * names its own fgen.  A claim is always answered, so its answer is awaited up to 30 s while the socket is open (a
       * slower one is logged, SLOW-CLAIM), unless the socket is told `revoked`; the request's own answer up to `o.wait` ms
       * (then null): by default 30 s for a batch or a snapshot, which a loaded host can take seconds to commit, and 3 s
       * for anything else.  A bound for a failure: an answer that comes sooner returns at once.
       */
      async ask(m, o = {}) {
        const answer = async (r, ms) => {
          const t0 = Date.now();
          let a = await s.next((x) => x.req === r);
          // (not past a close, or a `revoked`: no answer comes then)
          while (a === null && closed === null && !revoked && Date.now() - t0 < ms - 3000) a = await s.next((x) => x.req === r);
          return a;
        };
        if ((m.t === "batch" || m.t === "clear") && !m.noClaim) {
          const ps = m.t === "batch" ? m.patches : m.root?.patches;
          const epoch = m.t === "batch" ? m.epoch : m.expect_head?.epoch;
          const cs = [...new Set((ps ?? []).map((p) => clientOfId(p.id)))];
          for (const c of cs) {
            const k = `${m.doc}:${epoch}:${c}`;
            if (claimed.has(k)) continue;
            // (a claim that outlives the tests' 1 s pin, as one can on a loaded host, is answered "busy: this call
            // expired; send again" and claims nothing: sent again, at most 5 times, as test-sync.mjs's resendExpired
            // does; otherwise the batch went unclaimed, unknown_client, and every later one a gap (run 47930048958))
            // (the exact message only: any other busy is the answer; each claim's answer kept in s.claims, in order)
            const t0 = Date.now();
            let a = null;
            for (let i = 0; i < 5; i++) {
              const cr = ++req;
              s.send({ t: "doc_claim", req: cr, doc: m.doc, epoch, client: c, ...(m.owner ? { owner: m.owner } : {}) });
              // (recorded as sent, its answer filled in when it comes: two asks at once keep s.claims in send order, #6512)
              const entry = { doc: m.doc, client: c, req: cr, answer: undefined };
              s.claims.push(entry);
              a = await answer(cr, 30_000);
              entry.answer = a;
              if (!(a?.t === "error" && a.code === "busy" && a.detail?.message === "this call expired; send again")) break;
            }
            if (Date.now() - t0 > 3000) console.log(`SLOW-CLAIM ${m.doc} ${c} ${Date.now() - t0} ms: ${a === null ? "no answer" : a.t}`);
            if (a?.t === "ack") claimed.add(k);
          }
          if (m.fgen === undefined) m = { ...m, fgen: Object.fromEntries(cs.map((c) => [c, 0])) };
        }
        const { noClaim: _, ...out } = m;
        const send = () => {
          const r = ++req;
          s.send({ ...out, req: r });
          return answer(r, o.wait ?? (out.t === "batch" || out.t === "snapshot" ? 30_000 : 3000));
        };
        return out.t === "batch" && sendBatch ? sendBatch(send) : send();
      },
    };
    const claimed = new Set();
    return s;
  };
}

// Only the cloud suite wraps the volume. Observe the pipe's rejections here too: workerd and Node are separate processes.
const cloudEntry = `
import { SyncVolume as Volume, SyncAccount as Account } from "./entry.mjs";
export { default } from "./entry.mjs";
export * from "./entry.mjs";
let unhandled = 0;
addEventListener("unhandledrejection", () => unhandled++);
export class SyncAccount extends Account {
  /** (the next question of what a device is to the account goes unanswered) */
  async testFailDevice() { this.failDevice = true; }
  async cloudDevice(a) {
    if (this.failDevice) { this.failDevice = false; throw new Error("no answer"); }
    return super.cloudDevice(a);
  }
  /** (the next question of whether a feed's socket may be told something is held until testOpenFeed) */
  async testHoldFeed() { this.heldFeed = Promise.withResolvers(); }
  async testOpenFeed() { this.heldFeed?.resolve(); }
  async cloudFeed(a) {
    const held = a.feed ? null : this.heldFeed;
    if (held && !held.taken) { held.taken = true; await held.promise; }
    return super.cloudFeed(a);
  }
  /** (the next proof goes unanswered) */
  async testFailProof() { this.failProof = true; }
  async cloudProof(a) {
    if (this.failProof) { this.failProof = false; throw new Error("no answer"); }
    return super.cloudProof(a);
  }
  /** (the next question of a command-line device goes unanswered; and how many this object was asked) */
  async testFailCli() { this.failCli = true; }
  async testCliAsked() { return this.cliAsked ?? 0; }
  async cliDevice(a) {
    this.cliAsked = (this.cliAsked ?? 0) + 1;
    if (this.failCli) { this.failCli = false; throw new Error("no answer"); }
    return super.cliDevice(a);
  }
  async cliProof(a) {
    this.cliAsked = (this.cliAsked ?? 0) + 1;
    if (this.failCli) { this.failCli = false; throw new Error("no answer"); }
    return super.cliProof(a);
  }
  async cliJoin(a) {
    this.cliAsked = (this.cliAsked ?? 0) + 1;
    if (this.failCli) { this.failCli = false; throw new Error("no answer"); }
    return super.cliJoin(a);
  }
  async cliJoinCall(a) {
    if (this.failCli) { this.failCli = false; throw new Error("no answer"); }
    return super.cliJoinCall(a);
  }
  /** (the one-time codes as they are stored) */
  async testCodes() { return this.ctx.storage.sql.exec("SELECT * FROM e2e_cli_joins ORDER BY until, session").toArray(); }
}
export class SyncVolume extends Volume {
  async testUnhandled() { return unhandled; }
  /** (settings changed while the object is in memory with its sockets open: the Worker's own, as it reads them) */
  async testEnv(a) { Object.assign(this.env, a); }
  /** (when this life of the object began: later, once it has been out of memory) */
  born = Date.now();
  async testBorn() { return this.born; }
  async testFailCopy() { this.failCopy = true; }
  /** (its account can't be asked, until told otherwise) */
  async testNoAccount(a) { this.noAccount = a.on; }
  accounts() { return this.noAccount ? null : super.accounts(); }
  // (the next get throws, as a transient bucket failure)
  async testFailGet() { this.failGet = true; }
  // (the alarm late, for as long as a test says)
  async testLateAlarm(a) { this.lateAlarm = a.late; if (!a.late) await super.alarm(); }
  async alarm() { if (!this.lateAlarm) await super.alarm(); }
  // (the next read of HEAD reads it, and its answer is held until testOpenHead)
  async testHoldHead() { this.heldHead = { ...Promise.withResolvers(), read: Promise.withResolvers() }; }
  async testHeadRead() { await this.heldHead.read.promise; }
  async testOpenHead() { this.heldHead.resolve(); }
  /** (told that a device or a session may have ended, it does nothing: as when that call never arrives) */
  async testDeaf(a) { this.deaf = a.deaf; }
  async feedCheck() { if (!this.deaf) return super.feedCheck(); }
  // (the object stopped where it is, what it stored kept: its next call starts it again)
  async testRestart() { await this.ctx.storage.sync(); this.ctx.abort("restarted by a test"); }
  // (the next put whose key ends with \`suffix\` throws, as a transient bucket failure; or its bytes are altered in
  // transit, its options (a checksum) kept)
  async testFailPut(a) { this.failPut = a.suffix; }
  async testPushes() { return this.ctx.storage.sql.exec("SELECT push_id FROM pushes").toArray(); }
  /** (a word of its own changed) */
  async testSet(a) { this.set(a.k, a.v); }
  /** (the next delete throws) */
  async testFailDelete() { this.failDelete = true; }
  /** (the next count of what a push uploaded throws) */
  async testFailCount() { const { use } = this, { arrived } = use; use.arrived = () => { use.arrived = arrived; throw new Error("count failed"); }; }
  /** (the next PUT of that key lands, and its answer is lost) */
  async testLosePut(a) { this.losePut = a.suffix; }
  /** (the next volume's row can't be written) */
  async testFailIntent() { this.failIntent = true; }
  // (the alarm going off now, and when it is next set for)
  async testAlarm() { await this.ctx.storage.deleteAlarm(); await this.alarm(); return this.ctx.storage.getAlarm(); }
  async testAlarmAt() { return this.ctx.storage.getAlarm(); }
  // (a registry from before there were jobs, or rows)
  async testDropTables(a) { for (const t of a.tables) this.ctx.storage.sql.exec("DROP TABLE IF EXISTS " + t); await this.ctx.storage.deleteAlarm(); }
  /** (the account's purge of its volumes fails, until told otherwise) */
  async testFailPurge(a) { this.failPurge = a.on; }
  async purgeVolumes(a) {
    if (this.failPurge) throw new Error("the volumes' purge failed");
    return super.purgeVolumes(a);
  }
  async volumeIntent(a) {
    if (this.failIntent) { this.failIntent = false; throw new Error("the row failed"); }
    return super.volumeIntent(a);
  }
  /** (each head, and each copy's put, takes \`ms\` more; how many ran at once at most, and how many still do) */
  async testSlow(a) { this.slow = a.ms; this.now = this.most = 0; }
  async testRan() { return { now: this.now, most: this.most }; }
  async slowly(f) {
    if (!this.slow) return f();
    this.most = Math.max(this.most, ++this.now);
    try { await new Promise((r) => setTimeout(r, this.slow)); return await f(); } finally { this.now--; }
  }
  async testCorruptPut(a) { this.corruptPut = a.suffix; }
  bucket() {
    const b = super.bucket();
    return {
      head: async (...a) => {
        // (a create held at its HEAD check, its first await, when a test holds "create-check")
        if (String(a[0]).endsWith("/HEAD") && this.gates.has("create-check") && !this.waitingAt.has("create-check")) await this.gate("create-check");
        return this.slowly(() => b.head(...a));
      },
      get: async (...a) => {
        if (this.failGet) { this.failGet = false; throw new Error("get failed"); }
        const held = this.heldHead;
        if (held && !held.taken && String(a[0]).endsWith("/HEAD")) {
          held.taken = true;
          const o = await b.get(...a), bytes = await o.text();
          held.read.resolve();
          await held.promise;
          return { ...o, key: o.key, etag: o.etag, size: o.size, text: async () => bytes, json: async () => JSON.parse(bytes) };
        }
        return b.get(...a);
      },
      list: (...a) => b.list(...a),
      delete: async (...a) => {
        if (this.failDelete) { this.failDelete = false; throw new Error("delete failed"); }
        return b.delete(...a);
      },
      put: async (key, value, options) => {
        if (this.losePut && key.endsWith(this.losePut)) {
          this.losePut = null;
          await b.put(key, value, options);
          throw new Error("the answer was lost");
        }
        if (this.failPut && key.endsWith(this.failPut)) {
          this.failPut = null;
          throw new Error("put failed");
        }
        if (this.corruptPut && key.endsWith(this.corruptPut) && value instanceof Uint8Array) {
          this.corruptPut = null;
          value = Uint8Array.from(value, (x, i) => (i === 0 ? x ^ 1 : x));
        }
        if (this.failCopy && value instanceof ReadableStream) {
          this.failCopy = false;
          await value.cancel(new Error("copy cancelled"));
          throw new Error("copy failed");
        }
        if (key.endsWith("/HEAD") && !this.waitingAt.has("create")) await this.gate("create");
        return value instanceof ReadableStream ? this.slowly(() => b.put(key, value, options)) : b.put(key, value, options);
      },
    };
  }
  // Signal arrival at a held gate and receipt of a second commit, independently of when it begins work.
  started = 0;
  swaps = 0;
  async testHold(a) {
    this.reached = Promise.withResolvers();
    this.second = Promise.withResolvers();
    this.started = this.swaps = 0;
    return super.testHold(a);
  }
  async gate(name) {
    if (name === "swap") this.swaps++;
    if (this.gates.has(name)) this.reached.resolve();
    return super.gate(name);
  }
  async commit(a) {
    if (this.waitingAt.has("swap")) this.second.resolve();
    return super.commit(a);
  }
  async commitNow(a) { this.started++; return super.commitNow(a); }
  async testReached() { await this.reached.promise; }
  async testSecond() { await this.second.promise; return { started: this.started, swaps: this.swaps }; }
  async testSwaps() { return this.swaps; }
}
`;

/**
 * One sync Worker for tests from outside this file (sync-client's two-device cases): `accounts` allowlisted, each with
 * a plan of `storage_bytes` (default 16 MiB), given by the test entry's plan seam (its test_plans table, share/test-plans.ts). Listens on 127.0.0.1 (`port`, default any free one).
 * Resolves to:
 * - `url`: the Worker's origin, http://127.0.0.1:<port>, to proxy pages' requests and sockets to (the server checks
 *   that `Origin` is this origin);
 * - `signIn(account_id)`: a new session's cookie (`__Host-sb_session=...`), one per call (one per device);
 * - `enable(cookie)`: POST /api/sync/v1/enable; its Response;
 * - `socket(cookie)`: a raw account socket in Node (makeSocket's), if wanted;
 * - `rebind(bindings)`: the same site and what it has stored, deployed again with these bindings changed;
 * - `stop()`.
 */
// (cloud: true adds the cloud volumes' bindings, web/cloud/sync/cloud-route.ts: the bucket, the volume objects, the flag)
// (outbound: answers the Worker's own fetches, e.g. A4's stand-in for R2's S3 endpoint)
// (bindings: more plain bindings for the Worker, e.g. A2's R2_* signing values in tests)
// (services: more Workers beside it, each bound to it by its name, with the same database: {NAME: its module's text})
/** For `edit`: a host signs for the address it was paired at, which is each browser's own here (cloud-devices.mjs deviceOrigin), so that is
 *  the site's to it. That a site takes no other address than its own is in hostdrive/test-drive-device.mjs. */
export function deviceAddress(script) {
  const own = "env.SITE_ORIGIN || env.AUTH_ORIGIN;", n = script.split(own).length - 1;
  if (n !== 1) throw new Error(`deviceAddress: ${n} places in the Worker name the site's address`);
  return script.replace(own, `req.headers.get("x-device-origin") || ${own}`);
}
// (drives: true adds hosts' folders, web/cloud/hostdrive, with the store's own Worker beside it, under /store)
export async function startCloud({ accounts, storage_bytes = 16 << 20, port = 0, cloud = false, drives = false, bindings = {}, limits: rates = {}, outbound, services = {}, edit = (script) => script } = {}) {
  if (!Array.isArray(accounts) || accounts.length === 0) throw new Error("startCloud: name the accounts to allowlist");
  const require = createRequire(join(here, "../../site/package.json"));
  const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
  if (drives && !port) port = await new Promise((res) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port: p } = s.address(); s.close(() => res(p)); }); });
  const key = () => randomBytes(32).toString("base64url"), admin = key(), store = `http://127.0.0.1:${port}/store`;
  const limits = { storage_bytes, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 30 } };
  // (`folders`: with the store for hosts' folders and every setting of it)
  const options = (at, more = {}, folders = drives) => convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: at,
    workers: [
      ...(folders ? [
        { name: "front", modules: true, compatibilityDate: "2026-10-01", serviceBindings: { SYNC: "sync", STORE: "store" },
          script: `export default { fetch: (r, env) => (new URL(r.url).pathname.startsWith("/store/") ? env.STORE : env.SYNC).fetch(r) };` },
      ] : []),
      {
        ...(cloud ? { modules: [
          { type: "ESModule", path: "cloud.mjs", contents: cloudEntry },
          { type: "ESModule", path: "entry.mjs", contents: edit(buildEntry()) },
        ] } : { modules: true, script: edit(buildEntry()) }),
        compatibilityDate: "2026-10-01",
        d1Databases: ["SHARE_DB"],
        r2Buckets: cloud ? ["SHARE_BUCKET", "CLOUD_BUCKET"] : ["SHARE_BUCKET"],
        name: "sync",
        ...(outbound ? { outboundService: outbound } : {}),
        serviceBindings: { ...(folders ? { DRIVE_STORE: "store" } : {}), ...Object.fromEntries(Object.keys(services).map((n) => [n, n.toLowerCase()])) },
        bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: accounts.join(","), ...(cloud ? { CLOUD_VOLUMES: "1", SYNC_URL_KEY: "cloud-url-key", SYNC_TEST_PIN_MS: "60000" } : {}), ...(folders ? { DRIVE_STORE_URL: store, DRIVE_STORE_ADMIN: `site:${admin}`, DRIVE_ACCOUNTS: "*", DRIVE_OLD_HOSTS: "1" } : {}), ...bindings, ...more },
        durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true }, ...(cloud ? { SYNC_VOLUME: { className: "SyncVolume", useSQLite: true } } : {}) },
        ratelimits: { SYNC_PREAUTH: { namespace_id: "1101", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81101", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91101", simple: { limit: 1000000, period: 60 } }, ...(folders ? { DRIVE_LIMIT: { namespace_id: "1102", simple: { limit: 1000, period: 60 } }, DRIVE_HOST_LIMIT: { namespace_id: "81199", simple: { limit: 1000000, period: 60 } } } : {}), ...rates },
      },
      ...Object.entries(services).map(([n, script]) => ({ name: n.toLowerCase(), modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] })),
      ...(folders ? [{ name: "store", modules: true, script: buildEntry("../store/worker.ts"), compatibilityDate: "2026-10-01", r2Buckets: ["BUCKET"], durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
        bindings: { STORE_KEY: key(), ADMIN_KEYS: `site:${admin}`, BASE_PATH: "/store", PUBLIC_URL: store, CREATE_PER_MIN: "1000", BUCKET_JURISDICTIONS: { sb: "none" } } }] : []),
    ],
  });
  const mf = new Miniflare(options(port));
  const url = (await mf.ready).origin;
  const db = await mf.getD1Database("SHARE_DB", "sync");
  await migrate(db);
  // (each account's plan, for the test entry's plan seam; an account not named has no plan)
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
  for (const a of accounts) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(limits)).run();
  // (one Worker, at `url`: every request goes there, whatever origin a helper names; the helpers send `origin: url`)
  const fetchAt = (_origin, path, init = {}) => dispatch(mf, url + path, { redirect: "manual", ...init });
  const signIn = makeSignIn(fetchAt, url);
  return {
    url,
    mf,
    fetchAt,
    signIn: (account_id) => signIn(account_id, url),
    enable: (cookie) => fetchAt(url, "/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: url, "content-type": "application/json" }, body: "{}" }),
    socket: makeSocket(fetchAt, url, (id) => id.slice(id.indexOf("_") + 1)),
    rebind: (more, folders) => mf.setOptions(options(Number(new URL(url).port), more, folders)),
    stop: () => mf.dispose(),
  };
}
