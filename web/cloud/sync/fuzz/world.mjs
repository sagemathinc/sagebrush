// The fuzz harness's world (plan-sync-fuzz r1 §1, §2): the sync Worker in Miniflare,
// built from web/cloud/sync/test-entry.ts (the seams on), a fake CoCalc for the accounts'
// limits, D1 migrated, and helpers to sign in, enable, open tapped sockets and reach
// the objects' seams.  Booted as web/cloud/sync/test-sync.mjs boots it, reduced to one Worker.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tapped } from "./wire.mjs";
import { migrations as shareMigrations } from "../../share/migrations.mjs";
import { dispatch } from "../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

export const SITE = "https://sagebrush.test";
export const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");

/** A synthetic account id for account i of a run (UUID v4 shaped, distinct per run seed). */
export const accountId = (seed, i) => {
  const h = createHash("sha256").update(`fuzz-account\n${seed}\n${i}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/**
 * Boot the world.  opts: {accounts: [ids], lose: doc id whose answers are lost after commit (SYNC_TEST_LOSE),
 * storage: each account's storage_bytes}.
 */
export async function boot({ accounts, lose, storage = 64 << 20, transcript, taps }) {
  const script = execFileSync("bun", ["build", join(here, "../test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
  const limits = new Map(accounts.map((a) => [a, { storage_bytes: storage, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 30, doc_fence_rows: 8 } }]));
  const cocalc = async (req) => {
    const u = new URL(req.url);
    if (u.pathname === "/api/v2/sagebrush/limits") {
      const l = limits.get(u.searchParams.get("account_id"));
      return l ? Response.json(l) : Response.json({ error: "no_account" }, { status: 404 });
    }
    return new Response("not found", { status: 404 });
  };
  const generous = (id) => ({ namespace_id: id, simple: { limit: 1_000_000, period: 60 } });
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      modules: true,
      script,
      compatibilityDate: "2026-10-01",
      d1Databases: ["SHARE_DB"],
      r2Buckets: ["SHARE_BUCKET"],
      name: "sync",
      bindings: {
        SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key",
        SYNC_ACCOUNTS: accounts.join(","), SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SYNC_SITE_ORIGIN: SITE,
        SYNC_TEST_PIN_MS: "1000", SYNC_FENCE_SKEW_MS: "100", ...(lose ? { SYNC_TEST_LOSE: lose } : {}),
      },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["sagebrush.test/*", "files.test/*"],
      outboundService: cocalc,
      ratelimits: { SYNC_PREAUTH: generous("1001"), SYNC_INGRESS_IP: generous("81001"), SYNC_ACCOUNT_INGRESS: generous("91001"), SYNC_FILES_LIMIT: generous("1003"), SYNC_ADMIN_LIMIT: generous("1005") },
    }],
  }));
  const db = await mf.getD1Database("SHARE_DB", "sync");
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const acctNs = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const fetchAt = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
  const w = {
    mf,
    limits,
    async signIn(account_id) {
      const r = await fetchAt("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
      return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    },
    async post(session, path, body) {
      const r = await fetchAt(path, { method: "POST", headers: { cookie: session, origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      let j = null;
      try {
        j = await r.json();
      } catch {}
      return { status: r.status, body: j };
    },
    /** A tapped socket at `path` (the account socket by default), or {status} if the upgrade is refused. */
    async socket(session, { device, doc = null, path = "/api/sync/v1/account" }) {
      const attachedAt = transcript.n;
      const r = await fetchAt(path, { headers: { cookie: session, origin: SITE, upgrade: "websocket" } });
      if (r.status !== 101) return { status: r.status };
      const ws = r.webSocket;
      ws.accept();
      transcript.write({ attach: doc ? "doc" : "account", device, doc });
      return tapped(ws, { kind: doc ? "doc" : "account", device, doc, transcript, taps, attachedAt });
    },
    docPath: (account, doc, ticket) => `/api/sync/v1/doc/${hashOf(account)}/${doc}?ticket=${ticket}`,
    acct: (account) => acctNs.get(acctNs.idFromName("acct:" + hashOf(account))),
    doc: (account, doc) => docNs.get(docNs.idFromName(`doc:${hashOf(account)}:${doc}`)),
    /** Call a seam that may not exist in this server's version (2b-4's testRetired and friends): its answer, or {absent}. */
    async seam(stub, name, arg) {
      try {
        return await stub[name](arg);
      } catch (e) {
        const msg = String(e?.message ?? e);
        if (/does not (exist|implement)|is not a function|no such method|not found/i.test(msg)) return { absent: name };
        throw e;
      }
    },
    dispose: () => mf.dispose(),
  };
  return w;
}
