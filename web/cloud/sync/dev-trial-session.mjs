#!/usr/bin/env node
// The sessions of the trial of deleting an account on DEV (delete-trial.mjs), begun and ended apart from it: the trial runs
// a browser and the page's code, so its step never has DEV's sign-in token, only the file this leaves it (0600). cloud-dev.yml's
// dev-probe job (delete-trial) runs these, dispatched by a person.
//
//   DEV_AUTH_TOKEN=... TRIAL="1" node web/cloud/sync/dev-trial-session.mjs open FILE
//     TRIAL: which three accounts, "1" or "2" (a closed account can't come back, so each three are used once), and
//     " watch" after it to look at the account that stays until after the next daily job (03:17 UTC).
//   DEV_AUTH_TOKEN=... node web/cloud/sync/dev-trial-session.mjs refused FILE   an account the trial closed can't sign in again
//   node web/cloud/sync/dev-trial-session.mjs close FILE                        ends every session, sees that they're dead
//
// The accounts are made for this, fixed below, and nobody's; the site is DEV's (SMOKE_SITE: a server on 127.0.0.1 instead, for
// the test; nothing else). The token comes from the environment only and is sent only in a sign-in's body. The sessions end by
// themselves if `close` never runs. Printed: what was done, and HTTP statuses.
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const SETS = {
  1: ["9f8f907d-dcb3-42c2-bee3-540c8eaa0304", "c6720ca2-ab5a-4424-addd-735c07ca05d2", "53ce7890-725b-465b-b046-9c809f48c5bb"],
  2: ["aff4d612-47bc-4a96-912d-635f885b3d8c", "8d6684b7-5180-4b3e-bcc4-4caf9fdde7f6", "c82d1759-9c8e-4e2a-a145-9546445643b4"],
};
const REQUEST_MS = 20_000, SHORT_S = 40 * 60, MIN = 60_000, DAY = 86_400_000;
/** a synced folder counts as deleted some 80 minutes after its account closed; one that does not by the daily job waits for the next day's */
const SETTLE = 95 * MIN, WATCH_MAX = 135 * MIN;
const token = process.env.DEV_AUTH_TOKEN ?? "", [op, file] = process.argv.slice(2);
delete process.env.DEV_AUTH_TOKEN;
const end = (code, what) => { console.log(what); process.exit(code); };
if (!["open", "refused", "close"].includes(op) || !file || (op !== "close" && !token)) end(2, "usage: DEV_AUTH_TOKEN=... TRIAL=1 dev-trial-session.mjs open FILE | DEV_AUTH_TOKEN=... dev-trial-session.mjs refused FILE | dev-trial-session.mjs close FILE");
const here = (s) => { const u = new URL(s); return u.origin === "https://dev.sagebrush.space" || (u.protocol === "http:" && u.hostname === "127.0.0.1"); };
const send = (site, method, path, { cookie, body } = {}) => fetch(site + path, { method, redirect: "error", signal: AbortSignal.timeout(REQUEST_MS), headers: { origin: site, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const status = async (...a) => { const r = await send(...a); await r.body?.cancel().catch(() => {}); return r.status; };
const signIn = async (site, account_id, ttl) => {
  const r = await send(site, "POST", "/auth/dev", { body: { token, account_id, ttl } }).catch(() => null);
  await r?.body?.cancel().catch(() => {});
  return { status: r?.status ?? "no answer", cookie: r?.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => /^__Host-sb_session=[^\s]+$/.test(c)) ?? "" };
};
/** Ends these sessions, each asked again only while there's no answer or it still lives: how many are left. */
async function signOut(site, cookies) {
  let live = 0;
  for (const cookie of cookies) {
    let after = 0;
    for (let i = 0; i < 3 && after !== 401; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1000));
      try { await status(site, "POST", "/auth/logout", { cookie, body: {} }); after = await status(site, "GET", "/api/share/me", { cookie }); } catch { /* (asked again) */ }
    }
    if (after !== 401) live++;
  }
  return live;
}

if (op === "open") {
  const site = new URL(process.env.SMOKE_SITE ?? "https://dev.sagebrush.space").origin, m = /^([12])( watch)?$/.exec(process.env.TRIAL ?? "");
  if (!here(site)) end(2, "DEV's sign-in token is sent to DEV only");
  if (!m) end(2, 'which accounts? probe_run: "1" or "2", or "1 watch"');
  let until = 0;
  if (m[2]) {
    const job = Math.floor(Date.now() / DAY) * DAY + (3 * 60 + 17) * MIN, next = job > Date.now() + SETTLE ? job : job + DAY;
    until = next + 10 * MIN;
    if (until - Date.now() > WATCH_MAX) end(2, "to watch, begin between 01:12 and 01:42 UTC: nothing was signed in");
  }
  const [A, B, C] = SETS[m[1]], ttl = until ? Math.ceil((until - Date.now()) / 1000) + 1800 : SHORT_S;
  const sessions = {}, bad = [];
  // (A has two browsers)
  for (const [name, id] of [["A", A], ["A2", A], ["B", B], ["C", C]]) {
    const s = await signIn(site, id, ttl);
    if (s.cookie) sessions[name] = s.cookie;
    if (s.status !== 200 || !s.cookie) { bad.push(`${name}: ${s.status}`); break; }
  }
  if (!bad.length) {
    try { writeFileSync(file, JSON.stringify({ site, ids: { A, B, C }, sessions, until, closed: [] }), { flag: "wx", mode: 0o600 }); }
    catch (e) { bad.push(`the sessions' file can't be written (${e.code})`); }
  }
  if (!bad.length) end(0, `ok   signed in as the three accounts of set ${m[1]}, for ${Math.round(ttl / 60)} minutes`);
  const live = await signOut(site, Object.values(sessions));
  end(1, `FAIL sign in: ${bad.join(", ")}; ${live ? `${live} sessions are left, which end by themselves within ${Math.round(ttl / 60)} minutes` : "no session is left"}`);
}
let s;
try {
  s = JSON.parse(readFileSync(file, "utf8"));
  if (typeof s?.site !== "string" || !s.sessions || !s.ids || !Array.isArray(s.closed)) throw new Error("not the sessions");
} catch (e) {
  if (e.code === "ENOENT") end(0, "no sessions");
  end(1, `FAIL the sessions' file can't be read (${e.code ?? "not the sessions"}): sessions may be left, which end by themselves`);
}
if (!here(s.site)) end(2, "sessions of another site");
if (op === "refused") {
  if (!s.closed.length) end(0, "no account was closed");
  let bad = 0;
  for (const name of s.closed) {
    const r = await signIn(s.site, s.ids[name], 300), no = r.status === 403 && !r.cookie;
    if (r.cookie) await signOut(s.site, [r.cookie]);
    if (!no) bad++;
    console.log(`${no ? "ok  " : "FAIL"} ${name}, closed, can't sign in again: ${r.status}`);
  }
  end(bad ? 1 : 0, bad ? `${bad} WRONG` : "all refused");
}
const live = await signOut(s.site, Object.values(s.sessions));
rmSync(file, { force: true });
end(live ? 1 : 0, live ? `FAIL ${live} sessions still live; they end by themselves` : `ok   every session has ended (${Object.keys(s.sessions).length})`);
