// ci: web-sync.11 order=30
// Who may enroll a computer on DEV, and production's list's shape (REMOTE_ACCOUNTS and REMOTE_TIERS, web/cloud/site/cloudflare.config.ts): both as the DEV
// build binds them, in core's remotes server (web/cloud/remote, at core.lock) in Miniflare, with a fake CoCalc for the
// tiers.  Every listed account may approve a device, CoCalc never asked; an account whose CoCalc tier is a bound one
// (admin) may too; an account with another tier (member), or one CoCalc doesn't know, is refused (403) and nothing is
// approved.  That the DEV Build Output's control data
// (scripts/deploy/dev-output.expected.json) and its fixture bind the same list is scripts/deploy/test-deploy.mjs's, which
// runs outside the core worktree.  Production binds its own list and no tiers (test-no-probe-in-prod.mjs).
//   scripts/with-core.sh -- node web/cloud/site/test-remote-accounts.mjs      (after CI's setup steps)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { migrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
const { subtle } = webcrypto;

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const SITE = "https://sagebrush.test";
const SYNTHETIC = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";
const UNLISTED = "99999999-9999-4999-8999-999999999999";
// (accounts in the fake CoCalc: one with the admin tier, one a member)
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", MEMBER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const COCALC = "https://cocalc.test", SECRET = "client-secret";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let failures = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { failures++; console.log("FAIL", what); } else console.log("ok  ", what); };

// ---- the list, as the DEV config binds it
const config = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
// (each env branch: DEV's first, then production's)
const envDev = config.indexOf("...(dev\n          ? {"), envEnd = config.indexOf("\n          : {", envDev), prodEnd = config.indexOf("\n            }),", envEnd);
ok(envDev > 0 && envEnd > envDev && prodEnd > envEnd, "the config's two env branches are where this test expects them");
const bound = [...config.matchAll(/REMOTE_ACCOUNTS: bindings\.text\("([^"]*)"\)/g)];
const devBound = bound.filter((m) => m.index > envDev && m.index < envEnd).map((m) => m[1]);
const prodBound = bound.filter((m) => m.index > envEnd && m.index < prodEnd).map((m) => m[1]);
ok(bound.length === 2 && devBound.length === 1 && prodBound.length === 1, `REMOTE_ACCOUNTS is bound once in each env branch (${devBound.length}, ${prodBound.length} of ${bound.length})`);
// (production's list: a placeholder until it's decided; whatever it holds, distinct account ids, and none of DEV's
// synthetic ones)
const prodListed = (prodBound[0] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
ok(prodListed.every((a) => UUID.test(a)) && new Set(prodListed).size === prodListed.length && !prodListed.includes(SYNTHETIC), `production's list: distinct account ids, no synthetic account (${JSON.stringify(prodListed)})`);
const value = devBound[0] ?? "";
// (parsed as core's server.ts allowed() parses it: comma-separated, trimmed, empties dropped)
const listed = value.split(",").map((s) => s.trim()).filter(Boolean);
ok(listed.length >= 1 && listed.every((a) => UUID.test(a)) && new Set(listed).size === listed.length, `a list of distinct account ids: ${JSON.stringify(listed)}`);
ok(listed.includes(SYNTHETIC), "the end-to-end check's synthetic account is still listed");
ok(![UNLISTED, ADMIN, MEMBER].some((a) => listed.includes(a)), "(the accounts below are not in it)");
const tiersBound = [...config.matchAll(/REMOTE_TIERS: bindings\.text\("([^"]*)"\)/g)].map((m) => m[1]);
ok(tiersBound.length === 1, `REMOTE_TIERS is bound once, in the DEV bindings (${tiersBound.length})`);
const tiers = tiersBound[0] ?? "";
ok(JSON.stringify(tiers.split(",").map((s) => s.trim()).filter(Boolean)) === JSON.stringify(["admin"]), `the tiers: exactly admin (${JSON.stringify(tiers)})`);
// (a fake CoCalc: its limits API, as core's authTier() asks it; asked counts each account's requests)
const asked = new Map();
const cocalc = async (req) => {
  const u = new URL(req.url), a = u.searchParams.get("account_id");
  if (u.pathname !== "/api/v2/sagebrush/limits" || req.headers.get("authorization") !== "Basic " + Buffer.from("sagebrush:" + SECRET).toString("base64")) return new Response("no", { status: 401 });
  asked.set(a, (asked.get(a) ?? 0) + 1);
  const tier = a === ADMIN ? "admin" : a === MEMBER ? "member" : null;
  return tier ? Response.json({ tier, storage_bytes: 1_000_000, max_file_bytes: 50_000, private_links: false }) : new Response("no such account", { status: 404 });
};

// ---- core's remotes server with that list: each listed account approves its own device, the unlisted one can't
const script = execFileSync("bun", ["build", join(here, "../remote/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
const bindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", REMOTE_CHAL_KEY: "chal-key", REMOTE_ACCOUNTS: value, REMOTE_TIERS: tiers, COCALC_ORIGIN: COCALC, COCALC_CLIENT_SECRET: SECRET };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "remote", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings, outboundService: cocalc }],
}));
try {
  const db = await mf.getD1Database("SHARE_DB");
  for (const { path: m } of migrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const site = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
  const post = (path, body, headers = {}) => site(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const session = async (account_id) => {
    const r = await post("/auth/dev", { token: "dev-token", account_id }, { origin: SITE });
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
  const form = (cookie, fields) => site("/remote/activate", { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded", origin: SITE }, body: new URLSearchParams(fields).toString() });
  const device = async (name) => {
    const k = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const { kty, crv, x, y } = await subtle.exportKey("jwk", k.publicKey);
    return (await (await post("/api/remote/v1/device", { pub: { kty, crv, x, y }, kind: "runner", name })).json()).user_code;
  };
  const remotes = async (name) => (await db.prepare("SELECT account FROM remotes WHERE name = ?1").bind(name).all()).results.map((r) => r.account);
  const pending = async (code) => (await db.prepare("SELECT state FROM remote_devices WHERE user_code = ?1").bind(code.replace("-", "")).first())?.state;

  for (const [i, account] of listed.entries()) {
    const cookie = await session(account), name = `listed-${i}`, code = await device(name);
    const r = await form(cookie, { code, decision: "approve" });
    const t = await r.text();
    ok(r.status === 200 && t.includes("Approved") && JSON.stringify(await remotes(name)) === JSON.stringify([account]) && !asked.has(account), `listed account ${i + 1} of ${listed.length} (${account.slice(0, 8)}…) approves its device, CoCalc not asked (${asked.get(account) ?? 0}): the remote is its own (${r.status})`);
  }
  {
    // (the admin tier lets its account in: the page, the approval, the remote its own; CoCalc asked)
    const cookie = await session(ADMIN), code = await device("tier-admin");
    ok((await site("/remote/activate", { headers: { cookie } })).status === 200, "an admin-tier account gets the approval page");
    const r = await form(cookie, { code, decision: "approve" });
    const t = await r.text();
    ok(r.status === 200 && t.includes("Approved") && JSON.stringify(await remotes("tier-admin")) === JSON.stringify([ADMIN]) && asked.get(ADMIN) >= 1,
      `an admin-tier account approves its device: the remote is its own (${r.status}, asked ${asked.get(ADMIN)})`);
  }
  {
    // (another tier: refused, nothing approved)
    const cookie = await session(MEMBER), code = await device("tier-member");
    ok((await site("/remote/activate", { headers: { cookie } })).status === 403, "a member-tier account is refused the approval page (403)");
    const r = await form(cookie, { code, decision: "approve" });
    ok(r.status === 403 && (await remotes("tier-member")).length === 0 && (await pending(code)) === "pending", `a member-tier account posting a valid approval: 403, no remote, the device still pending (${r.status})`);
  }
  {
    // (unlisted, and unknown to CoCalc (404): refused)
    const cookie = await session(UNLISTED), code = await device("unlisted");
    ok((await site("/remote/activate", { headers: { cookie } })).status === 403, "an unlisted account CoCalc doesn't know is refused the approval page (403)");
    const r = await form(cookie, { code, decision: "approve" });
    ok(r.status === 403 && (await remotes("unlisted")).length === 0 && (await pending(code)) === "pending", `an unlisted account posting a valid approval: 403, no remote, the device still pending (${r.status})`);
  }
} finally {
  await mf.dispose();
}

// ---- production's bindings, in the same server: the allow-list as production binds it, a challenge key of its own (the
// real one is a secret set by hand; a stand-in here), no tiers and no derive mode.  (SHARE_DEV and DEV_AUTH_TOKEN are this
// test's sign-in only: production binds neither, test-no-test-accounts-in-prod.mjs.)  Every account production's list
// names approves its device; every other one, an admin-tier account and DEV's listed ones included, is refused and
// nothing is stored.  With the challenge key empty or unset, the routes are inert (404), never a derived key
{
  const prodBindings = { SESSION_KEY: "session-key-prod", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", REMOTE_CHAL_KEY: "prod-chal-key", REMOTE_ACCOUNTS: prodBound[0] ?? "", COCALC_ORIGIN: COCALC, COCALC_CLIENT_SECRET: SECRET };
  const pmf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "remote", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: prodBindings, outboundService: cocalc }],
  }));
  try {
    const db = await pmf.getD1Database("SHARE_DB");
    for (const { path: m } of migrations())
      for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
    const site = (path, init = {}) => dispatch(pmf, SITE + path, { redirect: "manual", ...init });
    const post = (path, body, headers = {}) => site(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    const session = async (account_id) => {
      const r = await post("/auth/dev", { token: "dev-token", account_id }, { origin: SITE });
      return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    };
    const form = (cookie, fields) => site("/remote/activate", { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded", origin: SITE }, body: new URLSearchParams(fields).toString() });
    const device = async (name, headers = {}) => {
      const k = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const { kty, crv, x, y } = await subtle.exportKey("jwk", k.publicKey);
      return post("/api/remote/v1/device", { pub: { kty, crv, x, y }, kind: "runner", name }, headers);
    };
    const remotes = async (name) => (await db.prepare("SELECT account FROM remotes WHERE name = ?1").bind(name).all()).results.map((r) => r.account);
    const pending = async (code) => (await db.prepare("SELECT state FROM remote_devices WHERE user_code = ?1").bind(code.replace("-", "")).first())?.state;
    // (production's list is never empty here: an empty one would run the loop below zero times and pass)
    ok(prodListed.length >= 1, `production's list names at least one account (${prodListed.length})`);
    for (const [i, account] of prodListed.entries()) {
      const cookie = await session(account), name = `prod-listed-${i}`, code = (await (await device(name)).json()).user_code;
      const r = await form(cookie, { code, decision: "approve" });
      ok(r.status === 200 && JSON.stringify(await remotes(name)) === JSON.stringify([account]), `production: listed account ${i + 1} of ${prodListed.length} approves its device (${r.status})`);
    }
    const others = [...new Set([UNLISTED, ADMIN, ...listed])].filter((a) => !prodListed.includes(a));
    for (const [i, account] of others.entries()) {
      const cookie = await session(account), name = `prod-other-${i}`, code = (await (await device(name)).json()).user_code;
      const page = await site("/remote/activate", { headers: { cookie } });
      const r = await form(cookie, { code, decision: "approve" });
      ok(page.status === 403 && r.status === 403 && (await remotes(name)).length === 0 && (await pending(code)) === "pending",
        `production: ${account === ADMIN ? "an admin-tier account" : account === UNLISTED ? "an unlisted account" : "a DEV-listed account"} not on production's list is refused (page ${page.status}, approval ${r.status}): no remote, the device still pending`);
    }
    // (the challenge key empty, or unset with no derive mode bound: every remotes route is inert)
    for (const [what, headers] of [["empty", { "x-test-chal-key": JSON.stringify("") }], ["unset", { "x-test-unbound": "chal" }]]) {
      const d = await device(`prod-key-${what}`, headers);
      const page = await site("/remote/activate", { headers });
      const peers = await site("/api/remote/v1/peers", { headers });
      ok(d.status === 404 && page.status === 404 && peers.status === 404 && (await remotes(`prod-key-${what}`)).length === 0, `production with the challenge key ${what}: the routes are inert, 404, no derived key (device ${d.status}, page ${page.status}, peers ${peers.status})`);
    }
  } finally {
    await pmf.dispose();
  }
}
// ---- production's bindings with the allow-list EMPTY: an empty list lets nobody in (it never means everyone).  The
// account production lists today and an unlisted one are both refused the page and the approval, and nothing is stored
{
  const emf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "remote", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], outboundService: cocalc,
      bindings: { SESSION_KEY: "session-key-prod", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", REMOTE_CHAL_KEY: "prod-chal-key", REMOTE_ACCOUNTS: "", COCALC_ORIGIN: COCALC, COCALC_CLIENT_SECRET: SECRET } }],
  }));
  try {
    const db = await emf.getD1Database("SHARE_DB");
    for (const { path: m } of migrations())
      for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
    const site = (path, init = {}) => dispatch(emf, SITE + path, { redirect: "manual", ...init });
    const post = (path, body, headers = {}) => site(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    const session = async (account_id) => {
      const r = await post("/auth/dev", { token: "dev-token", account_id }, { origin: SITE });
      return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    };
    const form = (cookie, fields) => site("/remote/activate", { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded", origin: SITE }, body: new URLSearchParams(fields).toString() });
    const device = async (name) => {
      const k = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const { kty, crv, x, y } = await subtle.exportKey("jwk", k.publicKey);
      return (await (await post("/api/remote/v1/device", { pub: { kty, crv, x, y }, kind: "runner", name })).json()).user_code;
    };
    const remotes = async (name) => (await db.prepare("SELECT account FROM remotes WHERE name = ?1").bind(name).all()).results.map((r) => r.account);
    const pending = async (code) => (await db.prepare("SELECT state FROM remote_devices WHERE user_code = ?1").bind(code.replace("-", "")).first())?.state;
    for (const [what, account] of [["the account production lists today", prodListed[0]], ["an unlisted account", UNLISTED]]) {
      const name = `empty-${what.length}`, cookie = await session(account), code = await device(name);
      const page = await site("/remote/activate", { headers: { cookie } });
      const r = await form(cookie, { code, decision: "approve" });
      ok(account !== undefined && page.status === 403 && r.status === 403 && (await remotes(name)).length === 0 && (await pending(code)) === "pending",
        `production with an empty allow-list: ${what} is refused (page ${page.status}, approval ${r.status}): no remote, the device still pending`);
    }
  } finally {
    await emf.dispose();
  }
}
console.log(failures ? `${failures} of ${count} failed` : `${count}/${count} remote-accounts checks passed`);
process.exit(failures ? 1 : 0);
