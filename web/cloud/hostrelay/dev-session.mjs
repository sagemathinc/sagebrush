#!/usr/bin/env node
// A short session on DEV for the relay's smoke test (smoke.mjs), so that the test itself never has DEV's sign-in token.
// cloud-dev.yml's dev-probe job (host-relay) runs it before and after the test, dispatched by a person.
//
//   DEV_AUTH_TOKEN=... node web/cloud/hostrelay/dev-session.mjs open FILE     signs in; FILE (new, 0600): {site, cookie}.
//     The file is made first: with none, nobody is signed in.  A session longer than asked for is ended, and a failure
//   node web/cloud/hostrelay/dev-session.mjs close FILE                       signs out, sees that it's dead, removes FILE.
//     No FILE: nothing to end.  One that can't be read is a failure, as is a sign-out that answers anything but 200
//
// The account is fixed below, and the site is DEV's (SMOKE_SITE: a server on 127.0.0.1 instead, for the tests; nothing
// else).  The token comes from the environment only and is sent only in the sign-in's body.  The session ends by itself
// after SESSION_S seconds if `close` never runs.  Printed: check names and HTTP statuses, never the token or the cookie.
import { closeSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";

/** the end-to-end check's synthetic account (web/cloud/site/cloudflare.config.ts, HOST_RELAY_ACCOUNTS on DEV) */
const ACCOUNT = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5", SESSION_S = 300, REQUEST_MS = 20_000;
const token = process.env.DEV_AUTH_TOKEN ?? "", [op, file] = process.argv.slice(2);
delete process.env.DEV_AUTH_TOKEN;
const end = (code, what) => { console.log(what); process.exit(code); };
if (!["open", "close"].includes(op) || !file || (op === "open" && !token)) end(2, "usage: DEV_AUTH_TOKEN=... dev-session.mjs open FILE | dev-session.mjs close FILE");
const here = (s) => { const u = new URL(s); return u.origin === "https://dev.sagebrush.space" || (u.protocol === "http:" && u.hostname === "127.0.0.1"); };
const send = (site, method, path, { cookie, body } = {}) => fetch(site + path, { method, redirect: "error", signal: AbortSignal.timeout(REQUEST_MS), headers: { origin: site, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const status = async (...a) => { const r = await send(...a); await r.body?.cancel().catch(() => {}); return r.status; };
/** Signs out, asked again only while there's no answer or the session still lives: {ok, said}. */
async function signOut({ site, cookie }) {
  const outs = [];
  let after = "no answer";
  for (let i = 0; i < 3 && after !== 401; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000));
    try {
      outs.push(await status(site, "POST", "/auth/logout", { cookie, body: {} }));
      after = await status(site, "GET", "/api/share/me", { cookie });
    } catch { /* (asked again) */ }
  }
  return { ok: outs.length > 0 && outs.every((x) => x === 200) && after === 401, said: `${outs.join(", ") || "no answer"}, then ${after}` };
}

if (op === "open") {
  const site = new URL(process.env.SMOKE_SITE ?? "https://dev.sagebrush.space").origin;
  if (!here(site)) end(2, "DEV's sign-in token is sent to DEV only");
  let fd;
  try { fd = openSync(file, "wx", 0o600); } catch (e) { end(1, `FAIL the session's file can't be made (${e.code}): not signed in`); }
  const r = await send(site, "POST", "/auth/dev", { body: { token, account_id: ACCOUNT, ttl: SESSION_S } }).catch(() => null);
  const cookie = r?.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => /^__Host-sb_session=[^\s]+$/.test(c));
  const expires = (await r?.json().catch(() => null))?.expires;
  if (r?.status !== 200 || !cookie) { rmSync(file, { force: true }); end(1, `FAIL sign in, for ${SESSION_S} seconds: ${r?.status ?? "no answer"}`); }
  // (its end as the site says it, in seconds, a minute allowed for the clocks)
  const lasts = Number.isSafeInteger(expires) ? expires - Math.floor(Date.now() / 1000) : null;
  let why = lasts === null ? "the site doesn't say when the session ends" : lasts > SESSION_S + 60 ? `the session would last ${lasts} seconds` : lasts <= 0 ? "the session has ended already" : "";
  try { writeSync(fd, JSON.stringify({ site, cookie })); closeSync(fd); } catch (e) { why ||= `the session's file can't be written (${e.code})`; }
  if (!why) end(0, `ok   signed in, for ${SESSION_S} seconds`);
  // (not one to go on with: ended here.  Its file stays only if that failed, for `close` to try again)
  const out = await signOut({ site, cookie });
  if (out.ok) rmSync(file, { force: true });
  end(1, `FAIL sign in, for ${SESSION_S} seconds: ${why}; signed out: ${out.said}`);
}
let s;
try {
  s = JSON.parse(readFileSync(file, "utf8"));
  if (typeof s?.site !== "string" || typeof s.cookie !== "string") throw new Error("not a session");
} catch (e) {
  if (e.code === "ENOENT") end(0, "no session to end");
  end(1, `FAIL the session's file can't be read (${e.code ?? "not a session"}): a session may be left, which ends by itself within ${SESSION_S} seconds`);
}
if (!here(s.site)) end(2, "a session of another site");
const out = await signOut(s);
rmSync(file, { force: true });
end(out.ok ? 0 : 1, `${out.ok ? "ok  " : "FAIL"} signed out, and the session is dead: ${out.said}`);
