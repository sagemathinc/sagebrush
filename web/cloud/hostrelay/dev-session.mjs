#!/usr/bin/env node
// A short session on DEV for the relay's smoke test (smoke.mjs), so that the test itself never has DEV's sign-in token.
// cloud-dev.yml's dev-probe job (host-relay) runs it before and after the test, dispatched by a person.
//
//   DEV_AUTH_TOKEN=... node web/cloud/hostrelay/dev-session.mjs open FILE     signs in; FILE (new, 0600): {site, cookie}
//   node web/cloud/hostrelay/dev-session.mjs close FILE                       signs out, sees that it's dead, removes FILE
//
// The account is fixed below, and the site is DEV's (SMOKE_SITE: a server on 127.0.0.1 instead, for the tests; nothing
// else).  The token comes from the environment only and is sent only in the sign-in's body.  The session ends by itself
// after SESSION_S seconds if `close` never runs.  Printed: check names and HTTP statuses, never the token or the cookie.
import { readFileSync, rmSync, writeFileSync } from "node:fs";

/** the end-to-end check's synthetic account (web/cloud/site/cloudflare.config.ts, HOST_RELAY_ACCOUNTS on DEV) */
const ACCOUNT = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5", SESSION_S = 300, REQUEST_MS = 20_000;
const token = process.env.DEV_AUTH_TOKEN ?? "", [op, file] = process.argv.slice(2);
delete process.env.DEV_AUTH_TOKEN;
const end = (code, what) => { console.log(what); process.exit(code); };
if (!["open", "close"].includes(op) || !file || (op === "open" && !token)) end(2, "usage: DEV_AUTH_TOKEN=... dev-session.mjs open FILE | dev-session.mjs close FILE");
const here = (s) => { const u = new URL(s); return u.origin === "https://dev.sagebrush.space" || (u.protocol === "http:" && u.hostname === "127.0.0.1"); };
const ask = async (site, method, path, { cookie, body } = {}) => {
  const r = await fetch(site + path, { method, redirect: "error", signal: AbortSignal.timeout(REQUEST_MS), headers: { origin: site, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  await r.body?.cancel().catch(() => {});
  return r;
};

if (op === "open") {
  const site = new URL(process.env.SMOKE_SITE ?? "https://dev.sagebrush.space").origin;
  if (!here(site)) end(2, "DEV's sign-in token is sent to DEV only");
  const r = await ask(site, "POST", "/auth/dev", { body: { token, account_id: ACCOUNT, ttl: SESSION_S } }).catch(() => null);
  const cookie = r?.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => /^__Host-sb_session=[^\s]+$/.test(c));
  if (r?.status !== 200 || !cookie) end(1, `FAIL sign in, for ${SESSION_S} seconds: ${r?.status ?? "no answer"}`);
  writeFileSync(file, JSON.stringify({ site, cookie }), { mode: 0o600, flag: "wx" });
  end(0, `ok   signed in, for ${SESSION_S} seconds`);
}
let s = null;
try { s = JSON.parse(readFileSync(file, "utf8")); } catch { end(0, "no session to end"); }
if (!here(s.site)) end(2, "a session of another site");
let out = "no answer", after = "no answer";
for (let i = 0; i < 3 && after !== 401; i++) {
  if (i) await new Promise((r) => setTimeout(r, 1000));
  try {
    out = (await ask(s.site, "POST", "/auth/logout", { cookie: s.cookie, body: {} })).status;
    after = (await ask(s.site, "GET", "/api/share/me", { cookie: s.cookie })).status;
  } catch { /* (asked again) */ }
}
rmSync(file, { force: true });
end(after === 401 ? 0 : 1, `${after === 401 ? "ok  " : "FAIL"} signed out, and the session is dead: ${out}, then ${after}`);
