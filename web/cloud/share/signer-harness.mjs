// The signer origin's test harness (signer-session-gate-d1.md), shared by web/cloud/share/test-signer-sessions.mjs and
// web/cloud/fleet/test-fleet-signer.mjs: the site's real SignerGate in Miniflare (./test-signer-entry.ts, which exports
// it as the site's entries do), reached the only way it can be, through a service binding to the named entrypoint, from
// a caller Worker standing in for the keys Worker; and the site's public fetch beside it. Real D1s: SHARE_DB with every
// migration, FLEET_DB with every fleet migration.
//
// The cookie names come from here and nowhere else in the tests (H4), and one row pins their literal values.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrations } from "./migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

/** The signer origin's session cookie, and its sign-in state cookie (G6, G7, H4). */
export const SIGNER_COOKIE = "__Host-sb_signer";
export const SIGNER_OAUTH_COOKIE = "__Host-sb_signer_oauth";
/** The app origin's own session and state cookies. */
export const APP_COOKIE = "__Host-sb_session";
export const APP_OAUTH_COOKIE = "__Host-sb_oauth";
/** DEV's two origins: the signer's (the keys Worker's) and the app's. */
export const SIGNER_ORIGIN = "https://keys-dev.sagebrush.space";
export const APP_ORIGIN = "https://dev.sagebrush.space";
/** The site's SESSION_KEY here, which signs the sign-in state (the B3 rows forge states with it). */
export const SESSION_KEY = "session-key";
/** The headers every signer POST needs (G3). */
export const SIGNER_POST = Object.freeze({ origin: SIGNER_ORIGIN, "sec-fetch-site": "same-origin" });

/** The shared route table (web/cloud/keys/allow.ts), bundled for Node. */
export async function allowTable() {
  const tmp = mkdtempSync(join(tmpdir(), "signer-allow-"));
  try {
    writeFileSync(join(tmp, "allow.mjs"), execFileSync("bun", ["build", join(here, "../keys/allow.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
    return await import(pathToFileURL(join(tmp, "allow.mjs")).href);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const runSql = async (d, file) => {
  for (const s of readFileSync(file, "utf8").replace(/--[^\n]*/g, "").split(";").map((x) => x.trim()).filter(Boolean)) await d.prepare(s).run();
};

// (the caller: the keys Worker's place, a service binding to SignerGate; x-test-via: gate sends a request there, any
// other to the site's public fetch. The header is removed before either sees the request)
const CALLER = `export default {
  async fetch(req, env) {
    const h = new Headers(req.headers);
    const via = h.get("x-test-via");
    h.delete("x-test-via");
    const r = new Request(req.url, { method: req.method, headers: h, body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(), redirect: "manual" });
    return via === "gate" ? env.SITE.fetch(r) : env.PUBLIC.fetch(r);
  },
};`;

// (the fleet's tables the person's and the pairing routes use, as test-fleet-pairing.mjs applies them)
const FLEET_MIGRATIONS = ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0006_fleet_pairings.sql",
  "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0018_fleet_host_self_revocations.sql", "0019_fleet_host_liveness.sql"];

// (a bundle built with Bun.build: the site's generated build-id.ts stubbed, and, with `openGate`, the fleet's own
// signer_required gate (person.ts, pairing.ts) cut out, a mutant for the rows that show the public fetch's refusal
// stands without it)
const BUILD = `const [entry, out, open, cutIndex] = process.argv.slice(2);
const cut = (text, path) => {
  const n = text.split('return refusal("signer_required")').length - 1;
  if (n !== 1) throw new Error(path + ": the gate to cut is there " + n + " times");
  return text.replace('return refusal("signer_required")', "void 0");
};
const r = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", external: ["cloudflare:workers"], plugins: [{ name: "stub", setup(b) {
  b.onResolve({ filter: /\\/build-id\\.ts$/ }, (a) => ({ path: a.path, namespace: "build-id" }));
  b.onLoad({ filter: /.*/, namespace: "build-id" }, () => ({ contents: 'export const BUILD = "test-build";', loader: "ts" }));
  if (cutIndex === "1") b.onLoad({ filter: /\\/site\\/src\\/index\\.ts$/ }, async (a) => {
    const t = await Bun.file(a.path).text();
    if (t.split("if (signedWrite) return signedWrite;").length !== 2) throw new Error("index.ts's refusal to cut isn't there once");
    return { contents: t.replace("if (signedWrite) return signedWrite;", "void signedWrite;"), loader: "ts" };
  });
  if (open === "1") b.onLoad({ filter: /\\/fleet\\/(person|pairing)\\.ts$/ }, async (a) => ({ contents: cut(await Bun.file(a.path).text(), a.path), loader: "ts" }));
} }] });
if (!r.success) { console.error(r.logs.map(String).join("\\n")); process.exit(1); }
await Bun.write(out, await r.outputs[0].text());`;
/** A site Worker's bundle: `entry` (a path), with build-id.ts stubbed; `openGate` cuts the fleet's own gate out, and
 * `cutIndex` index.ts's first refusal (mutants, for the rows that show which line refuses). */
export function siteBundle(entry, { openGate = false, cutIndex = false } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "signer-bundle-"));
  try {
    writeFileSync(join(tmp, "build.mjs"), BUILD);
    execFileSync("bun", [join(tmp, "build.mjs"), entry, join(tmp, "out.js"), openGate ? "1" : "0", cutIndex ? "1" : "0"], { encoding: "utf8" });
    return readFileSync(join(tmp, "out.js"), "utf8");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
/** The site's own public entry, web/cloud/site/src/index.ts (with SignerGate, as prod.ts and dev.ts export it). */
export const SITE_INDEX = join(here, "../site/src/index.ts");

let siteScript = null;
/**
 * A site with SignerGate, its D1s migrated. `bindings` are added to (or, as undefined, remove) the defaults, which are
 * DEV's shape: WorkOS mode, AUTH_ORIGIN the app's, SIGNER_ORIGIN the signer's, the fleet on. `outbound`: WorkOS's fake.
 * `script`: another site bundle (siteBundle), for the test entry (./test-signer-entry.ts).
 */
export async function signerSite({ bindings = {}, outbound, script } = {}) {
  siteScript ??= execFileSync("bun", ["build", join(here, "test-signer-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
  const b = Object.fromEntries(Object.entries({
    AUTH_PROVIDER: "workos", AUTH_ENV: "test", AUTH_ORIGIN: APP_ORIGIN, SIGNER_ORIGIN, WORKOS_CLIENT_ID: "client_01TESTCLIENT",
    WORKOS_ISSUER: "https://api.workos.test/user_management/client_01TESTCLIENT", WORKOS_API_KEY: "sk_test_signer_rows", WORKOS_API: "https://api.workos.test",
    REFRESH_KEYS: `v1:${randomBytes(32).toString("base64")}`, SESSION_KEY, FILES_ORIGIN: "https://files.test",
    FLEET_AUD: APP_ORIGIN, LEASE_KEY_ID: "fleet-lease-test", LEASE_KEY_SEED: randomBytes(32).toString("base64url"),
    ...bindings,
  }).filter(([, v]) => v !== undefined));
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [
      { name: "caller", modules: true, script: CALLER, compatibilityDate: "2026-10-01", serviceBindings: { SITE: { name: "site", entrypoint: "SignerGate" }, PUBLIC: "site" } },
      { name: "site", modules: true, script: script ?? siteScript, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB", "FLEET_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: b, ...(outbound ? { outboundService: outbound } : {}) },
    ],
  }));
  const shareDb = await mf.getD1Database("SHARE_DB", "site");
  const fleetDb = await mf.getD1Database("FLEET_DB", "site");
  for (const { path } of migrations()) await runSql(shareDb, path);
  for (const f of FLEET_MIGRATIONS) await runSql(fleetDb, join(here, "../fleet/migrations", f));
  const send = (via, origin) => (path, init = {}) =>
    dispatch(mf, (path.startsWith("http") ? "" : origin) + path, { redirect: "manual", ...init, headers: { ...(init.headers ?? {}), ...(via ? { "x-test-via": via } : {}) } });
  return {
    mf, shareDb, fleetDb,
    /** a request to SignerGate (the URL's origin is the signer's unless the path is a whole URL) */
    gate: send("gate", SIGNER_ORIGIN),
    /** a request to the site's public fetch, at the app origin */
    pub: send(null, APP_ORIGIN),
    dispose: () => mf.dispose(),
  };
}

export const sha = (x) => createHash("sha256").update(x).digest("hex");
export const nowS = () => Math.floor(Date.now() / 1000);

/**
 * A signer session row as the signer callback writes it (share/server.ts startIdentitySession): kind 'signer', an idle
 * limit of an hour from its last use, 8 hours absolute, its re-authentication `reauthMs` (null: none); `at` moves its
 * start and last use (seconds), `set` overrides any column. For a new account unless `account` is named.
 */
export async function signerRow(db, { account = crypto.randomUUID(), reauthMs = Date.now(), at = nowS(), lastUsed = at, set = {}, kind = "signer" } = {}) {
  const token = randomBytes(32).toString("base64url");
  await db.prepare("INSERT OR IGNORE INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account, at).run();
  const abs = at + 8 * 3600;
  const row = { token_hash: sha(token), account_id: account, created: at, expires: Math.min(abs, lastUsed + 3600), kind, abs_expires: abs, validated: at, idle_s: 3600, last_used: lastUsed, reauth_ms: reauthMs, fresh_until: reauthMs === null || reauthMs === undefined ? null : reauthMs + 15 * 60_000, provider_sid: `session_${randomBytes(6).toString("hex")}`, ...set };
  const cols = Object.keys(row);
  await db.prepare(`INSERT INTO sessions (${cols.join(", ")}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(", ")})`).bind(...cols.map((c) => row[c])).run();
  return { account, token, hash: row.token_hash, cookie: `${SIGNER_COOKIE}=${token}`, row };
}
