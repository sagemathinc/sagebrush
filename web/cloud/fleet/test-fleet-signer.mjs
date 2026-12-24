// ci: web-sync.1 order=17 solo
// The fleet's write gate and its signer path (signer-session-gate-d1.md §3, §7 G1, G3), through the site's real
// SignerGate in Miniflare (web/cloud/share/signer-harness.mjs: a service binding to the named entrypoint, as the keys
// Worker's), with real D1s: SHARE_DB's signer and app sessions, written as the sign-ins write them, and FLEET_DB with
// every fleet table. The public path refuses the signed writes before anything is read; the signer path runs them as
// the public path always has, every check kept (the Origin check first; then the session, the rate, the body bound, the
// expect headers and the re-authentication's equality). The routes' own rows are test-fleet-person.mjs's and
// test-fleet-pairing.mjs's; the sessions', web/cloud/share/test-signer-sessions.mjs's.
//
//   node web/cloud/fleet/test-fleet-signer.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../../workspace/fleet/core/index.mjs";
import { allowTable, APP_COOKIE, APP_ORIGIN, nowS, sha, SIGNER_COOKIE, SIGNER_ORIGIN, SIGNER_POST, signerRow, signerSite, siteBundle, SITE_INDEX } from "../share/signer-harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); } };
const AUD = APP_ORIGIN;
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));

const site = await signerSite();
const { gate, pub, shareDb, fleetDb } = site;
const all = async (sql, ...v) => (await fleetDb.prepare(sql).bind(...v).all()).results;
// (every fleet table a signed write or its rate could touch: equal before and after means nothing was written)
const snapshot = async () => JSON.stringify(await Promise.all(["fleet_accounts", "fleet_chain_entries", "fleet_chain_hashes", "fleet_hosts", "fleet_host_certs", "fleet_bucket_hits", "fleet_pairings", "fleet_pairing_approvals"].map((t) => all(`SELECT * FROM ${t} ORDER BY 1, 2`))));
const jsonOf = async (r) => { try { return JSON.parse(await r.text()); } catch { return null; } };
/** An app session row (kind 'workos', validated now), as the app's sign-in writes it. */
async function appRow(account = crypto.randomUUID()) {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"), t = nowS();
  await shareDb.prepare("INSERT OR IGNORE INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account, t).run();
  await shareDb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, reauth_ms, fresh_until) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3, ?6, ?6 + 900000)").bind(sha(token), account, t, t + 3600, t + 30 * 86400, Date.now()).run();
  return { account, token, cookie: `${APP_COOKIE}=${token}` };
}

/** A fleet's genesis, signed by its native device, its auth_time_ms `auth`. */
async function genesisOf(auth) {
  const N = await key(), R = await key(), nId = core.newId(), fleet = core.newId();
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  const bytes = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: auth, auth_time_ms: auth,
    device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N);
  return { fleet, bytes };
}
/** A signed write through SignerGate, as the signer page sends it: its cookie, Origin and Sec-Fetch-Site, and the
 * session it signed for (`expect`; null sends none). */
const signerPost = (path, s, body, { headers = {}, expect } = {}) => gate(path, { method: "POST", body, headers: {
  ...(s ? { cookie: s.cookie } : {}), ...SIGNER_POST, "content-type": "application/json",
  ...(expect === null ? {} : { "x-fleet-expect-account": (expect ?? s).account, "x-fleet-expect-reauth-ms": String((expect ?? s).reauthMs) }), ...headers } });
const bound = async (fleet) => (await all("SELECT account FROM fleet_accounts WHERE fleet = ?1", fleet)).map((r) => r.account);

// ---- the write gate on the public path (d1 §3): signer_required, before anything is read or written
{
  const app = await appRow();
  const sig = await signerRow(shareDb, { account: app.account });
  const g = await genesisOf(Date.now());
  const before = await snapshot();
  for (const [what, cookie] of [["an app session", app.cookie], ["a signer cookie", sig.cookie], ["both", `${app.cookie}; ${sig.cookie}`], ["no session", null]]) {
    const r = await pub("/api/fleet/v1/chain", { method: "POST", body: g.bytes, headers: { ...(cookie ? { cookie } : {}), origin: APP_ORIGIN, "x-fleet-expect-account": app.account, "x-fleet-expect-reauth-ms": "1" } });
    ok(r.status === 403 && (await jsonOf(r))?.error === "signer_required", `W1: public POST /chain with ${what}: 403 signer_required`, r.status);
    const a = await pub("/api/fleet/v1/pairings/approve", { method: "POST", body: JSON.stringify({ pairing: core.newId(), approval: "{}", cert: "{}" }), headers: { ...(cookie ? { cookie } : {}), origin: APP_ORIGIN } });
    ok(a.status === 403 && (await jsonOf(a))?.error === "signer_required", `W1: public POST /pairings/approve with ${what}: 403 signer_required`, a.status);
  }
  // (unread: a body over every bound, or not JSON at all, is still signer_required, never limit or bad_form)
  const huge = "x".repeat(300_000);
  ok((await jsonOf(await pub("/api/fleet/v1/chain", { method: "POST", body: huge, headers: { cookie: app.cookie } })))?.error === "signer_required", "W1: a public append's body over its bound is never read (signer_required, not limit)");
  ok((await jsonOf(await pub("/api/fleet/v1/pairings/approve", { method: "POST", body: huge, headers: { cookie: app.cookie } })))?.error === "signer_required", "W1: a public approve's body over its bound is never read (signer_required, not limit)");
  ok((await snapshot()) === before && (await bound(g.fleet)).length === 0, "W1: nothing of the fleet was written, its rate buckets included");
  // (the reads and the lookup stay on the public path)
  ok((await jsonOf(await pub("/api/fleet/v1/fleet", { headers: { cookie: app.cookie } })))?.error === "no_fleet", "W1: the public reads stand (GET /fleet: no_fleet, authenticated)");
  ok((await jsonOf(await pub("/api/fleet/v1/pairings/lookup", { method: "POST", body: JSON.stringify({ code: "!" }), headers: { cookie: app.cookie } })))?.error === "bad_form", "W1: the public lookup stands (bad_form, past its session check)");
}

// ---- the signer path: an append with a fresh signer session, and every check of the public path still held
{
  const reauthMs = Date.now() - 2000;
  const s = await signerRow(shareDb, { reauthMs });
  s.reauthMs = reauthMs;
  const g = await genesisOf(reauthMs);
  // G3: the Origin check, before anything else: nothing written
  const before = await snapshot();
  for (const [what, h] of [["Origin https://dev.sagebrush.space", { origin: APP_ORIGIN }], ["no Origin", { origin: "" }], ["Sec-Fetch-Site same-site", { "sec-fetch-site": "same-site" }], ["Sec-Fetch-Site cross-site", { "sec-fetch-site": "cross-site" }], ["no Sec-Fetch-Site", { "sec-fetch-site": "" }]]) {
    const headers = Object.fromEntries(Object.entries({ ...SIGNER_POST, ...h }).filter(([, v]) => v !== ""));
    const r = await gate("/api/fleet/v1/chain", { method: "POST", body: g.bytes, headers: { cookie: s.cookie, ...headers, "x-fleet-expect-account": s.account, "x-fleet-expect-reauth-ms": String(reauthMs) } });
    ok(r.status === 403 && (await jsonOf(r))?.error === "origin", `G3: a signer POST /chain with a valid signer cookie and ${what}: 403 origin`, r.status);
    const a = await gate("/api/fleet/v1/pairings/approve", { method: "POST", body: "{}", headers: { cookie: s.cookie, ...headers } });
    ok(a.status === 403 && (await jsonOf(a))?.error === "origin", `G3: a signer POST /pairings/approve with ${what}: 403 origin`, a.status);
  }
  ok((await snapshot()) === before && (await bound(g.fleet)).length === 0, "G3: nothing written (not even a rate hit)");
  // G1: no session, or an app session, through SignerGate: 401, nothing written
  const app = await appRow(s.account);
  for (const [what, cookie] of [["no session", null], ["the same account's app session", app.cookie], ["its app token as __Host-sb_signer", `${SIGNER_COOKIE}=${app.token}`]]) {
    const r = await signerPost("/api/fleet/v1/chain", cookie ? { cookie, account: s.account, reauthMs } : null, g.bytes, { expect: s });
    ok(r.status === 401 && (await jsonOf(r))?.error === "unauthenticated", `G1: a direct SignerGate POST /chain with ${what}: 401`, r.status);
  }
  ok((await bound(g.fleet)).length === 0, "G1: nothing bound");
  // (the expect headers still apply: missing or another session's, session_changed, before the body is read)
  ok((await jsonOf(await signerPost("/api/fleet/v1/chain", s, g.bytes, { expect: null })))?.error === "session_changed", "G1: without the expect headers: session_changed");
  ok((await jsonOf(await signerPost("/api/fleet/v1/chain", s, g.bytes, { expect: { account: s.account, reauthMs: reauthMs + 1 } })))?.error === "session_changed", "G1: naming another re-authentication: session_changed");
  // (the re-authentication's equality: another signer session of the same account, never re-authenticated, can't append
  // an entry signed with this session's time; this one can't claim a later time)
  const other = await signerRow(shareDb, { account: s.account, reauthMs: null });
  const viaOther = await signerPost("/api/fleet/v1/chain", { ...other, reauthMs: null }, g.bytes, { expect: { account: s.account, reauthMs } });
  ok(viaOther.status === 401 && (await jsonOf(viaOther))?.error === "fresh_auth_required" && (await bound(g.fleet)).length === 0, "R5: another signer session of the account, never re-authenticated: fresh_auth_required, nothing bound", viaOther.status);
  const later = await genesisOf(reauthMs + 1);
  ok((await jsonOf(await signerPost("/api/fleet/v1/chain", s, later.bytes)))?.error === "fresh_auth_required" && (await bound(later.fleet)).length === 0, "R5: an entry claiming a sign-in 1 ms after the session's re-authentication: fresh_auth_required");
  // (the body bound: an append over its route's bound is limit, as on the public path)
  ok((await jsonOf(await signerPost("/api/fleet/v1/chain", s, "x".repeat(70_000))))?.error === "limit", "G1: the append's own body bound holds (limit)");
  // the append itself: a fresh signer session, the expect headers, auth_time_ms === reauth_ms
  const r = await signerPost("/api/fleet/v1/chain", s, g.bytes);
  ok(r.status === 200 && (await jsonOf(r))?.seq === 0, "W2: a fresh signer session appends a genesis (expect headers, auth_time_ms === reauth_ms)", r.status);
  ok(JSON.stringify(await bound(g.fleet)) === JSON.stringify([s.account]), "W2: the fleet is bound to the signer session's account");
  const f = await jsonOf(await gate("/api/fleet/v1/fleet", { headers: { cookie: s.cookie } }));
  ok(f?.fleet === g.fleet, "W2: the reads through SignerGate see it", f);
  const fa = await jsonOf(await pub("/api/fleet/v1/fleet", { headers: { cookie: app.cookie } }));
  ok(fa?.fleet === g.fleet, "W2: and so do the app origin's reads, for the same account", fa);
  const page = await gate("/api/fleet/v1/chain?after=0", { headers: { cookie: s.cookie } });
  ok(page.status === 200, "W2: GET /chain?after=0 through SignerGate", page.status);
  ok((await gate("/api/fleet/v1/hosts", { headers: { cookie: s.cookie } })).status === 200, "W2: GET /hosts through SignerGate");
  // (the approve and the lookup run under the signer, to their own checks)
  ok((await jsonOf(await signerPost("/api/fleet/v1/pairings/approve", s, "{}", { expect: null })))?.error === "bad_form", "W2: an approve through SignerGate reaches its handler (bad_form)");
  ok((await jsonOf(await signerPost("/api/fleet/v1/pairings/lookup", s, JSON.stringify({ code: "!" }), { expect: null })))?.error === "bad_form", "W2: a lookup through SignerGate reaches its handler (bad_form)");
  // (the rate: a full bucket refuses the signer as it refuses the public path)
  const rated = await signerRow(shareDb, {});
  const t = Date.now();
  for (let i = 0; i < 120; i++) await fleetDb.prepare("INSERT INTO fleet_bucket_hits (key, t, id) VALUES (?1, ?2, ?3)").bind(`fleet-read:${rated.account}`, t, core.newId()).run();
  const rr = await gate("/api/fleet/v1/session", { headers: { cookie: rated.cookie } });
  ok(rr.status === 429 && (await jsonOf(rr))?.error === "rate", "G1: the account's rate holds through SignerGate (429)", rr.status);
}

// ---- a signer session past 15 minutes since its sign-in: fresh_auth_required, whatever the entry claims
{
  const reauthMs = Date.now() - 900_001;
  const s = await signerRow(shareDb, { reauthMs, at: nowS() - 400 });
  s.reauthMs = reauthMs;
  const g = await genesisOf(reauthMs);
  const r = await signerPost("/api/fleet/v1/chain", s, g.bytes);
  ok(r.status === 401 && (await jsonOf(r))?.error === "fresh_auth_required" && (await bound(g.fleet)).length === 0, "W3: a signer session re-authenticated 15 minutes and 1 ms ago: fresh_auth_required, nothing bound", r.status);
  const s2 = await signerRow(shareDb, { reauthMs: Date.now() - 299_000, at: nowS() - 300 });
  const g2 = await genesisOf(s2.row.reauth_ms);
  ok((await signerPost("/api/fleet/v1/chain", { ...s2, reauthMs: s2.row.reauth_ms }, g2.bytes)).status === 200, "W3 (control): one re-authenticated 4 min 59 s ago: appended");
  // (a signer row without its re-authentication: a session, but no signed write)
  const none = await signerRow(shareDb, { reauthMs: null });
  const n = await jsonOf(await gate("/api/fleet/v1/session", { headers: { cookie: none.cookie } }));
  ok(n?.reauth_ms === null && (await jsonOf(await signerPost("/api/fleet/v1/chain", { ...none, reauthMs: null }, (await genesisOf(Date.now())).bytes, { expect: { account: none.account, reauthMs: "null" } })))?.error === "fresh_auth_required", "W3: a signer session with no re-authentication reads, but can't sign (fresh_auth_required)");
}

// ---- the signer cookie is the only one SignerGate reads, and the fleet's routes outside the table are 404 there
{
  const s = await signerRow(shareDb, {});
  ok((await gate("/api/fleet/v1/session", { headers: { cookie: `${s.cookie}; ${s.cookie}` } })).status === 401, "S2: two signer cookies: 401 on the fleet's routes too");
  for (const path of [`/api/fleet/v1/hosts/${core.newId()}/grants`, "/api/fleet/v1/host/lease", "/api/fleet/v1/host/chain", "/api/fleet/v1/host/pair", "/api/fleet/v1/host/pair/result", "/api/fleet/v1/host/grant"]) {
    // (a host's grants: GET is outside the table; POST is in it, the keys page's grant, served by postGrant)
    for (const method of path.endsWith("/grants") ? ["GET"] : ["GET", "POST"]) {
      const r = await gate(path, { method, headers: { cookie: s.cookie, ...SIGNER_POST }, ...(method === "POST" ? { body: "{}" } : {}) });
      ok(r.status === 404 && (await jsonOf(r))?.error === "not found", `G2: SignerGate ${method} ${path}: 404`, r.status);
    }
  }
  ok(SIGNER_ORIGIN === "https://keys-dev.sagebrush.space", "(the signer origin these rows run at is DEV's)");
}

// ---- the context is unforgeable at runtime: the handlers given an object that LOOKS like a signer context (made by
// assignment, by key, onto {}, as a class instance, by JSON.parse, or a frozen copy of a real one's fields) treat it as
// the public path: no signer session, no signed write, no signer sign-in or sign-out. Only the minted one opens them.
{
  const OAUTH = "__Host-sb_signer_oauth";
  for (const kind of ["p10", "p12", "p13", "p14", "json", "copy", "minted"]) {
    const real = kind === "minted";
    const reauthMs = Date.now() - 1000;
    const s = await signerRow(shareDb, { reauthMs });
    s.reauthMs = reauthMs;
    const g = await genesisOf(reauthMs);
    const via = (path, init = {}) => pub(`/__forged/${kind}${path}`, init);
    const sess = await via("/api/fleet/v1/session", { headers: { cookie: s.cookie } });
    ok(real ? sess.status === 200 : sess.status === 401, `F-${kind}: GET /session with a signer cookie: ${real ? "the signer session (200)" : "no session, the public path (401)"}`, sess.status);
    const w = await via("/api/fleet/v1/chain", { method: "POST", body: g.bytes, headers: { cookie: s.cookie, ...SIGNER_POST, "x-fleet-expect-account": s.account, "x-fleet-expect-reauth-ms": String(reauthMs) } });
    const wj = await jsonOf(w);
    ok(real ? w.status === 200 : w.status === 403 && wj?.error === "signer_required", `F-${kind}: the signed write: ${real ? "appended" : "not opened (signer_required)"}`, { status: w.status, wj });
    ok((await bound(g.fleet)).length === (real ? 1 : 0), `F-${kind}: ${real ? "the fleet is bound" : "nothing bound"}`);
    const l = await via("/auth/login");
    const st = (l.headers.getSetCookie?.() ?? []).some((c) => c.startsWith(OAUTH + "="));
    ok(real ? l.status === 302 && st : !st && l.status !== 302, `F-${kind}: /auth/login: ${real ? "the signer's sign-in" : "no signer sign-in (the public path refuses another origin)"}`, l.status);
    const out = await via("/auth/logout", { method: "POST", headers: { cookie: s.cookie, ...SIGNER_POST } });
    const left = (await shareDb.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?1").bind(s.hash).first()).n;
    ok(out.status === 200 && left === (real ? 0 : 1), `F-${kind}: /auth/logout: ${real ? "ends the signer session" : "the public sign-out, which ends no signer session"}`, { status: out.status, left });
  }
}

await site.dispose();

// ---- the public site's own fetch (web/cloud/site/src/index.ts, bundled as deployed but for its generated build id):
// it refuses the table's signed writes first, before any body, session, rate limit or handler, in every spelling a
// router could take; and with the fleet's own gate cut out (a mutant), it still does
{
  const allow = await allowTable();
  const writes0 = allow.SIGNER_ROUTES.filter((r) => r.signedWrite === true);
  ok(JSON.stringify(writes0.map((r) => `${r.method} ${r.path}`)) === JSON.stringify(["POST /api/fleet/v1/chain", "POST /api/fleet/v1/pairings/approve", "POST /api/fleet/v1/hosts/{host}/grants"]), "I0: the table marks exactly the three signed writes");
  // (a "{host}" segment, sent as a fleet id; the public refusal errs wide, so any segment there is refused too: I1b)
  const writes = writes0.map((r) => ({ ...r, path: r.path.replace("{host}", core.newId()) }));
  const spellings = (path) => [path, `${path}?x`, `${path}?x=1&y`, `${path}/`, `${path}//`, path.replace("/v1/", "/v1/./"), path.replace("/fleet/", "/fleet/x/../"), path.replace("/api/", "/api//"),
    path.replace(/\/([a-z])([a-z]*)$/, (_, a, b) => `/%${a.charCodeAt(0).toString(16)}${b}`), path.toUpperCase()];
  for (const [what, script] of [["index.ts", siteBundle(SITE_INDEX)], ["index.ts with the fleet's own gate cut out", siteBundle(SITE_INDEX, { openGate: true })]]) {
    const real = await signerSite({ script });
    try {
      const app = { account: crypto.randomUUID(), token: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") };
      const t = nowS();
      await real.shareDb.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(app.account, t).run();
      await real.shareDb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, reauth_ms, fresh_until) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3, ?6, ?6 + 900000)").bind(sha(app.token), app.account, t, t + 3600, t + 30 * 86400, Date.now()).run();
      const fleetSnap = async () => JSON.stringify(await Promise.all(["fleet_accounts", "fleet_chain_entries", "fleet_bucket_hits", "fleet_pairings", "fleet_pairing_approvals"].map(async (x) => (await real.fleetDb.prepare(`SELECT * FROM ${x} ORDER BY 1, 2`).all()).results)));
      const touched = async () => (await real.shareDb.prepare("SELECT last_active FROM accounts WHERE account_id = ?1").bind(app.account).first()).last_active;
      const before = await fleetSnap();
      const g = await genesisOf(Date.now());
      for (const r of writes) for (const path of spellings(r.path)) {
        const res = await real.pub(path, { method: "POST", body: "x".repeat(200_000), headers: { cookie: `${APP_COOKIE}=${app.token}`, origin: APP_ORIGIN, "x-fleet-expect-account": app.account, "x-fleet-expect-reauth-ms": "1" } });
        ok(res.status === 403 && (await jsonOf(res))?.error === "signer_required", `I1 (${what}): public POST ${path}: 403 signer_required`, res.status);
      }
      for (const seg of ["x", "X/../y", "%41", "a%2Fb", "a%2F%2Fb"]) {
        const res = await real.pub(`/api/fleet/v1/hosts/${seg}/grants`, { method: "POST", body: "{}", headers: { cookie: `${APP_COOKIE}=${app.token}`, origin: APP_ORIGIN } });
        ok(res.status === 403 && (await jsonOf(res))?.error === "signer_required", `I1b (${what}): public POST /api/fleet/v1/hosts/${seg}/grants (not an id): 403 signer_required`, res.status);
      }
      const chainOk = await real.pub("/api/fleet/v1/chain", { method: "POST", body: g.bytes, headers: { cookie: `${APP_COOKIE}=${app.token}`, origin: APP_ORIGIN } });
      ok(chainOk.status === 403 && (await jsonOf(chainOk))?.error === "signer_required", `I1 (${what}): a valid genesis, public: signer_required`);
      await new Promise((res) => setTimeout(res, 200));
      ok((await fleetSnap()) === before && (await touched()) === null, `I1 (${what}): nothing read or written downstream: no fleet row, no rate hit, and the session never looked up (last_active untouched)`);
      // (the control: a route that isn't a signed write goes on to the session and the handler, which touches last_active)
      const look = await real.pub("/api/fleet/v1/pairings/lookup", { method: "POST", body: JSON.stringify({ code: "!" }), headers: { cookie: `${APP_COOKIE}=${app.token}`, origin: APP_ORIGIN } });
      await new Promise((res) => setTimeout(res, 200));
      ok((await jsonOf(look))?.error === "bad_form" && (await touched()) !== null, `I1 (${what}, control): the lookup reaches its handler through the same fetch, and its session read touches last_active`);
      // (other methods on those paths aren't writes: no refusal of theirs)
      ok((await jsonOf(await real.pub("/api/fleet/v1/chain", { headers: { cookie: `${APP_COOKIE}=${app.token}` } })))?.error === "no_fleet", `I1 (${what}): GET /chain is a read, served`);
      // SignerGate, exported by the same entry, still reaches the handlers after its checks
      const reauthMs = Date.now() - 1000;
      const sg = await signerRow(real.shareDb, { reauthMs });
      const sgen = await genesisOf(reauthMs);
      const viaGate = await real.gate("/api/fleet/v1/chain", { method: "POST", body: sgen.bytes, headers: { cookie: sg.cookie, ...SIGNER_POST, "x-fleet-expect-account": sg.account, "x-fleet-expect-reauth-ms": String(reauthMs) } });
      ok(viaGate.status === 200, `I2 (${what}): the entry's SignerGate appends a fresh signer session's genesis`, viaGate.status);
      ok((await jsonOf(await real.gate("/api/fleet/v1/pairings/approve", { method: "POST", body: "{}", headers: { cookie: sg.cookie, ...SIGNER_POST } })))?.error === "bad_form", `I2 (${what}): and its approve reaches the handler (bad_form)`);
      const gr = await jsonOf(await real.gate(`/api/fleet/v1/hosts/${core.newId()}/grants`, { method: "POST", body: "{}", headers: { cookie: sg.cookie, ...SIGNER_POST, "x-fleet-expect-account": sg.account, "x-fleet-expect-reauth-ms": String(reauthMs) } }));
      ok(gr?.error === "bad_form", `I2 (${what}): and a host's grant reaches its handler (bad_form)`, gr);
    } finally { await real.dispose(); }
  }
  // I4: the deployed entries, prod.ts and dev.ts, refuse first too, before sync's and their other handlers: shown with
  // index.ts's refusal AND the fleet's gate both cut out of the bundle, so only the entry's own line is left
  for (const entry of ["prod.ts", "dev.ts"]) {
    for (const [what, opts] of [["as built", {}], ["with index.ts's refusal and the fleet's gate cut out", { openGate: true, cutIndex: true }]]) {
      const e = await signerSite({ script: siteBundle(join(here, "../site/src", entry), opts) });
      try {
        for (const r of writes) for (const path of [r.path, `${r.path}?x`, `${r.path}/`]) {
          const res = await e.pub(path, { method: "POST", body: "{}", headers: { origin: APP_ORIGIN } });
          ok(res.status === 403 && (await jsonOf(res))?.error === "signer_required", `I4: ${entry} ${what}: public POST ${path}: 403 signer_required`, res.status);
        }
      } finally { await e.dispose(); }
    }
  }
  // (the mutant's control: with the fleet's own gate cut out, the share and fleet handlers alone, without index.ts's
  // refusal, take a public append: so the refusal above was index.ts's)
  const bare = await signerSite({ script: siteBundle(join(here, "../share/test-signer-entry.ts"), { openGate: true }) });
  try {
    const app = await (async () => {
      const account = crypto.randomUUID(), token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"), t = nowS();
      await bare.shareDb.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account, t).run();
      await bare.shareDb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, reauth_ms, fresh_until) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3, ?6, ?6 + 900000)").bind(sha(token), account, t, t + 3600, t + 30 * 86400, Date.now() - 1000).run();
      return { account, token, reauth: (await bare.shareDb.prepare("SELECT reauth_ms FROM sessions WHERE token_hash = ?1").bind(sha(token)).first()).reauth_ms };
    })();
    const g = await genesisOf(app.reauth);
    const r = await bare.pub("/api/fleet/v1/chain", { method: "POST", body: g.bytes, headers: { cookie: `${APP_COOKIE}=${app.token}`, origin: APP_ORIGIN, "x-fleet-expect-account": app.account, "x-fleet-expect-reauth-ms": String(app.reauth) } });
    ok(r.status === 200, "I3 (the mutant's control): with the fleet's gate cut out and no index.ts refusal, a public append goes through: the mutant is open", r.status);
  } finally { await bare.dispose(); }
}

console.log(`${count - failures}/${count} fleet signer checks passed`);
process.exit(failures ? 1 : 0);
