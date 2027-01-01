// ci: web-sync.11 order=20 env=TZ=UTC
// First-party active-user counts, the cloud side (active-users plan r2 §5.2, r3 §E-§G, r4a, r4b §3; the country
// addendum r1 §3, r2 §5), in Miniflare with a real D1 and the admin page's fake cocalc.ai.
//   node web/cloud/site/src/test-active.mjs                the cases, then every control
//   ACTIVE_CONTROL=K-3 node …/test-active.mjs        the cases, then that control only
//   ACTIVE_CONTROL=none node …/test-active.mjs       the cases only
// Each control is one fixed set of text substitutions (each asserted to match once) in a copy of the sources, built and
// started afresh; the cases that fail must EQUAL its closed set.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { migrations as shareMigrations } from "../../share/migrations.mjs";
import { dispatch } from "../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url)); // web/cloud/site/src
const web = join(here, "..", "..", "..");
const require = createRequire(join(web, "site", "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test", COCALC = "https://cocalc.test";
const SECRET = "client-secret", SESSION_KEY = "session-key";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const FIX = JSON.parse(readFileSync(join(web, "cloud", "share", "periods-fixtures.json"), "utf8")).rows;
const DAY = 86400;
const ymd = (s) => new Date(s * 1000).toISOString().slice(0, 10);

// ---- the sources a run builds, copied so a control can change them
// (I, J: core's web/share/identity, which cloud/share/server.ts imports for WorkOS sessions and sealed refresh tokens)
// (G, C: the grant and class routes (sagebrush#2345, #4142), which cloud/share/server.ts imports)
const FILES = { G: "cloud/share/grants.ts", C: "cloud/share/classes.ts", A: "cloud/site/src/active.ts", E: "cloud/site/src/test-active-entry.ts", H: "cloud/share/server.ts", P: "cloud/share/periods.ts", S: "cloud/site/src/admin/server.ts", Q: "cloud/site/src/admin/queries.ts", R: "cloud/site/src/admin/render.ts", V: "cloud/site/src/admin/activity.ts", M: "cloud/share/migrations/0008_activity.sql", X: "cloud/remote/server.ts", I: "share/identity/workos.ts", J: "share/identity/seal.ts" };
// (site/src/relay-token.ts: the admin page's labels import its inDomain)
// (share/signer.ts and keys/allow.ts: the signer origin's share pieces, which cloud/share/server.ts imports, and the
// route table they read)
// (linux/src/ticket.ts: relay-token.ts's Linux pass tickets, #16718)
// (cloud/hostrelay: the relay for agent hosts, which cloud/share/server.ts imports for the purge; share/source.ts: its sourceOf)
// (cloud/hostdrive with cloud/sync/device-token.ts, and the two files of cloud/store it signs with: hosts' folders, imported there for the same reason)
// (sync-protocol/protocol.ts and the workspace/paths.ts it imports: cloud/hostdrive takes accountHash from there)
// (cloud/fleet/purge.ts, cloud/auth/fresh.ts, share/files.ts and the server.ts whose types it names: an account's deletion there)
// (cloud/share/paid.ts, shown.ts: which accounts have paid, which the grants, the share server and the relay token ask, and
//  which versions of a share may be shown)
// (cloud/share/put-back.ts: whether the site was put back from an earlier time; cloud/records/stands.ts with signed.ts: how the second copy stands)
// (../host/src/relay/wire.ts: outside web/, so the copy has web/ and host/ side by side, as the repository does)
// (cloud/sync/my-files-on.ts with sync/env.ts: whether the account's files are on, which the relay and the hosts' folders ask; cloud/records/away.ts: what the site says about one folder to the Worker that writes the records)
const EXTRA = ["cloud/billing/block.ts", "cloud/share/paid.ts", "cloud/share/shown.ts", "cloud/hostrelay/server.ts", "cloud/share/source.ts", "cloud/hostrelay/tokens.ts", "cloud/hostdrive/server.ts", "cloud/share/put-back.ts", "cloud/records/stands.ts", "cloud/records/signed.ts", "cloud/sync/device-token.ts", "cloud/store/auth.ts", "cloud/store/backend.ts", "../host/src/relay/wire.ts", "cloud/site/src/admin/lti.ts", "cloud/site/src/admin/block.ts", "cloud/share/periods-fixtures.json", "cloud/site/src/index.ts", "cloud/site/cloudflare.config.ts", "cloud/site/src/relay-token.ts", "cloud/share/signer.ts", "cloud/keys/allow.ts", "cloud/auth/fresh-grant.ts", "cloud/linux/src/ticket.ts", "cloud/fleet/purge.ts", "cloud/auth/fresh.ts", "share/files.ts", "share/server.ts", "sync-protocol/protocol.ts", "workspace/paths.ts", "cloud/sync/my-files-on.ts", "sync/env.ts", "cloud/records/away.ts"];
function build(subs = []) {
  const root = mkdtempSync(join(tmpdir(), "sb-active-")), dir = join(root, "web");
  for (const f of [...Object.values(FILES), ...EXTRA]) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(join(web, f), join(dir, f)); }
  // (the build entry's module graph resolves inside the copy: a module that starts importing another file is named here,
  //  at once, instead of bun build failing to resolve it later (#16718's relay-token.ts -> linux/src/ticket.ts). Only
  //  what the entry reaches is walked; other copied files, read as text or by the controls, may import more)
  // (a whole statement of types, "import type" or "export type", is nothing to copy: bun leaves it out)
  const missing = [], seen = new Set(), todo = [join(dir, FILES.E)];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, "utf8").replace(/^\s*(?:import|export) type\b[^;]*;/gm, "").matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      const to = join(dirname(f), m[1]);
      if (!existsSync(to)) missing.push(`${relative(dir, f)} imports ${m[1]}`);
      else if (/\.[cm]?[jt]s$/.test(to)) todo.push(to);
    }
  }
  if (missing.length) throw new Error(`test-active.mjs: EXTRA is missing what the entry's modules import: ${missing.join("; ")}`);
  for (const { name, path } of shareMigrations()) if (!name.startsWith("0008")) { const to = join(dir, relative(web, path)); mkdirSync(dirname(to), { recursive: true }); cpSync(path, to); }
  // (and the packages they import, jose for WorkOS tokens, resolve from core's own node_modules, as in place; rmSync
  // removes the link, never what it points to)
  symlinkSync(join(web, "..", "node_modules"), join(root, "node_modules"), "dir");
  for (const [k, find, repl] of subs) {
    const p = join(dir, FILES[k] ?? k), s = readFileSync(p, "utf8"), n = s.split(find).length - 1;
    if (n !== 1) throw new Error(`a control's substitution in ${FILES[k] ?? k} matched ${n} times: ${find.slice(0, 80)}`);
    writeFileSync(p, s.replace(find, () => repl));
  }
  const script = execFileSync("bun", ["build", join(dir, FILES.E), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { dir, script };
}

// ---- the fake cocalc.ai: nothing of it is asked any more (sharing's sign-in here is DEV's /auth/dev, the admin page's
// admins ADMIN_ACCOUNTS'); any request to it is a 404
const fake = {};
// (the admin page's admins: ADMIN_ACCOUNTS, this one account)
const ADMIN = "ad000000-0000-4000-8000-0000000000a1";
async function cocalc(req) {
  return new Response("not found", { status: 404 });
}

// ---- one run: a fresh Miniflare with the built script and the migrations
async function start(script, dir) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "site", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      ratelimits: { ACTIVE_LIMIT: { namespace_id: "9001", simple: { limit: 10, period: 60 } } },
      bindings: { SESSION_KEY, AUTH_PROVIDER: "workos", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", SITE_ORIGIN: SITE, ADMIN_ACCOUNTS: ADMIN }, outboundService: cocalc }],
  }));
  const db = await mf.getD1Database("SHARE_DB");
  // (the share database's migrations in order, core's and web/cloud/share's merged, with this run's copy of 0008)
  const migs = shareMigrations().map(({ name, path }) => (name.startsWith("0008") ? join(dir, FILES.M) : path));
  for (const m of migs) for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  return { mf, db };
}

let R;
const results = new Map();
let failNotes = [];
function c(id, ok, what) {
  if (!results.has(id)) results.set(id, true);
  if (!ok) { results.set(id, false); failNotes.push(`${id}: ${what}`); if (process.env.SHOW_FAILS) console.log(`  fail ${id}: ${what}`); }
}
let ipN = 0;
const freshIp = () => `198.51.100.${(++ipN % 250) + 1}`;
async function site(path, { method = "GET", cookie = "", headers = {}, body, cf } = {}) {
  const r = await dispatch(R.mf, SITE + path, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...headers }, body, ...(cf ? { cf } : {}) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, setCookie: r.headers.getSetCookie?.() ?? [] };
}
const setT = (t) => site(`/__test/clock?t=${t}`);
const VALID = '{"v":1,"day":1,"week":1,"month":1,"client":"web"}';
const HDR = { origin: SITE, "sec-fetch-site": "same-origin", "content-type": "application/json" };
/** a ping: the valid body (or another), the right headers (or others), its own client IP unless given */
const ping = (o = {}) => site("/api/active", { method: o.method ?? "POST", cookie: o.cookie ?? "", headers: { ...HDR, "cf-connecting-ip": o.ip ?? freshIp(), ...(o.headers ?? {}) }, body: o.body === undefined ? VALID : o.body, cf: o.cf });
const rows = async (table = "activity_days") => (await R.db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2, 3`).all()).results;
const row = async (day, pop, client = pop === "account" ? "all" : "web") => (await R.db.prepare("SELECT * FROM activity_days WHERE day = ?1 AND population = ?2 AND client = ?3").bind(day, pop, client).first()) ?? null;
const crow = async (day, pop, country) => (await R.db.prepare("SELECT * FROM activity_country_days WHERE day = ?1 AND population = ?2 AND country = ?3").bind(day, pop, country).first()) ?? null;
const wipe = async () => { for (const t of ["activity_days", "activity_country_days"]) await R.db.prepare(`DELETE FROM ${t}`).run(); };

/** a session for an account through /auth/dev (no callback count), its cookie and token hash */
async function devSession(account) {
  const r = await dispatch(R.mf, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: account }) });
  const sc = r.headers.getSetCookie().find((x) => x.startsWith("__Host-sb_session="));
  const token = sc.split(";")[0].split("=")[1];
  return { cookie: `__Host-sb_session=${token}`, hash: sha(token), account };
}
/** a sign-in through /auth/dev that must succeed (its batch counts a new account; it isn't activity, so it counts no
 * first_day: only a WorkOS sign-in's callback does, web/cloud/share/test-identity.mjs) */
async function signIn(account) {
  const r = await site("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: account }) });
  const sc = r.setCookie.find((x) => x.startsWith("__Host-sb_session="));
  if (!sc) throw new Error("sign-in failed: " + r.status + " " + r.text.slice(0, 100));
  const token = sc.split(";")[0].split("=")[1];
  return { cookie: `__Host-sb_session=${token}`, hash: sha(token), account, status: r.status };
}
/** an authenticated request (it runs r1h's touch, and so A1/A1C/A2, after the response) */
const me = (s, country = "US") => site("/api/share/me", { cookie: s.cookie, cf: { country } });
// (the touch runs in waitUntil: Miniflare's dispatch call has drained it by the time it resolves, but a beat more is
// cheap and keeps the reads after it)
const settle = () => sleep(30);

// ---- the cases
/** The one instant every case runs at (the review's pitfall 29), printed in the run's first line. */
const T0_PINNED = Date.UTC(2026, 10, 18, 12, 0, 0) / 1000;
async function cases() {
  // (the review's pitfall 29: one pinned instant for every case, never the real clock: Wednesday 2026-11-18 12:00 UTC,
  // mid-week, mid-month, mid-day, after the view's seeded October; the session lifetime (30 days from creation, on the
  // server's real clock) stays past it for any run date after Oct 19 2026)
  const T0 = T0_PINNED;
  await setT(T0);
  // T-CLOCK.pre: the calendar facts the cases rely on, asserted (T0 ± a day in T0's ISO week and month; 40 days earlier
  // in another month)
  { const { periods } = await import(pathToFileURL(join(R.dir, FILES.P)).href);
    const p0 = periods(T0), pm = periods(T0 - DAY), pp = periods(T0 + DAY), p40 = periods(T0 - 40 * DAY);
    c("T-CLOCK.pre", new Date(T0 * 1000).getUTCDay() === 3 && pm.weekStart === p0.weekStart && pp.weekStart === p0.weekStart && pm.monthStart === p0.monthStart && pp.monthStart === p0.monthStart && p40.monthStart !== p0.monthStart, J({ p0, pm, pp, p40 })); }
  // T-CLOCK.pinned: the server's activity clock is exactly T0 (the next UTC day's start minus T0, as the ping says)
  { const { periods } = await import(pathToFileURL(join(R.dir, FILES.P)).href);
    await wipe(); const j = JSON.parse((await ping()).text || "{}");
    c("T-CLOCK.pinned", j.nd === periods(T0).nextDay - T0 && j.nw === periods(T0).nextWeek - T0, J(j)); }
  // T-U1: periods() against F-ISO (a pure function)
  { const { periods } = await import(pathToFileURL(join(R.dir, FILES.P)).href + "?" + Date.now()).catch(async () => import(pathToFileURL(join(R.dir, FILES.P)).href));
    let bad = [];
    for (const f of FIX) { const p = periods(f.t); for (const k of ["day", "dayStart", "weekStart", "monthStart", "nextDay", "nextWeek", "nextMonth"]) if (p[k] !== f[k]) bad.push(`${f.at} ${k}`); }
    c("T-U1", bad.length === 0, bad.join("; ")); }

  // T-A1: exactly once by period, across the F-ISO edges (one account; 10 requests in an hour, 10 in later hours)
  // (in time order: an account's last_active never moves back)
  const FIXT = [...FIX].sort((x, y) => x.t - y.t);
  { await wipe(); const a = randomUUID(); await setT(FIXT[0].t); const s = await devSession(a); let bad = [];
    for (const f of FIXT) {
      for (let i = 0; i < 10; i++) { await setT(f.t + i); await me(s); }
      const later = Math.min(f.nextDay - 1, f.t + 3 * 3600);
      for (let i = 0; i < 10; i++) { await setT(Math.min(later + i * 60, f.nextDay - 1)); await me(s); }
    }
    await settle();
    // (expected per fixture day: first_day 1; first_week 1 only on the first fixture day of its ISO week; first_month 1 only on the first of its month)
    const seenW = new Set(), seenM = new Set();
    for (const f of FIXT) {
      const r = await row(f.day, "account");
      const w = !seenW.has(f.isoWeek), m = !seenM.has(f.day.slice(0, 7)); seenW.add(f.isoWeek); seenM.add(f.day.slice(0, 7));
      if (!r || r.first_day !== 1 || r.first_week !== (w ? 1 : 0) || r.first_month !== (m ? 1 : 0)) bad.push(`${f.day}: ${J(r)} wanted 1/${w ? 1 : 0}/${m ? 1 : 0}`);
    }
    c("T-A1", bad.length === 0, bad.slice(0, 4).join("; ")); }

  // T-A2: two batches released together on a new day count once
  { await wipe(); const a = randomUUID(); const t = T0; await setT(t - DAY); const s = await devSession(a); await me(s); await settle();
    // (both requests read last_active before either writes: the touch is held, then both released together)
    await setT(t); await site("/__test/hold?on=1"); const both = Promise.all([me(s), me(s)]); await sleep(300); await site("/__test/hold?on=0"); await both; await sleep(400);
    const r = await row(ymd(t), "account"); c("T-A2", r?.first_day === 1, J(r)); }

  // T-A3.self: a touch queued before a self-purge and released after it changes nothing (A1's session EXISTS)
  { await wipe(); const a = randomUUID(); await setT(T0 - DAY); const s = await devSession(a); await me(s); await settle();
    await setT(T0);
    await site("/__test/hold?on=1");
    const pending = me(s);
    await sleep(100);
    // (the self-purge: the account deletes its own data, its sessions with it)
    await site("/api/share/delete-everything", { method: "POST", cookie: s.cookie, headers: { "content-type": "application/json", origin: SITE }, body: J({ confirm: "delete" }) });
    await R.db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(a).run();
    await site("/__test/hold?on=0"); await pending; await sleep(400);
    const r = await row(ymd(T0), "account"); c("T-A3.self", r === null || r.first_day === 0, J(r)); }

  // T-A3.admin (restated: an admin purge tombstones the account, which can't sign in again): after an admin purge (one an
  // older deployment recorded from CoCalc's signed call, which is gone; the scheduled job still runs it to its end), the
  // sign-in is refused and counts nothing
  { await wipe(); const a = randomUUID(); await setT(T0); await signIn(a);
    await R.db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4)").bind(randomUUID(), sha("sagebrush-account\n" + a), a, Math.floor(Date.now() / 1000)).run();
    for (let i = 0; i < 100 && (await R.db.prepare("SELECT 1 AS x FROM accounts WHERE account_id = ?1").bind(a).first()); i++) { await site("/__test/scheduled"); await sleep(50); }
    const before = await row(ymd(T0), "account");
    let refused = false; try { await signIn(a); } catch (e) { refused = /403/.test(String(e)); }
    const r = await row(ymd(T0), "account");
    c("T-A3.admin", refused && r?.new_accounts === 1 && r?.first_day === before?.first_day, `refused ${refused}; ${J(before)} then ${J(r)}`); }

  // T-A4: one first sign-in, no other request: new_accounts 1 (and no first_day: /auth/dev's sign-in isn't activity); a
  // second sign-in that day changes neither
  { await wipe(); const a = randomUUID(); await setT(T0); await signIn(a);
    const r1 = await row(ymd(T0), "account"); await signIn(a); const r2 = await row(ymd(T0), "account");
    c("T-A4", r1?.new_accounts === 1 && (r1?.first_day ?? 0) === 0 && r2?.new_accounts === 1 && (r2?.first_day ?? 0) === 0, `${J(r1)} then ${J(r2)}`); }

  // T-A5: a sign-in then 3 API requests in later hours: first_day 1 overall, new_accounts 1; a sign-in on a later day with
  // no API use counts nothing that day (it isn't activity, and the account isn't new)
  { await wipe(); const a = randomUUID(); const d0 = Math.floor(T0 / DAY) * DAY; await setT(d0 + 3600); const s = await signIn(a);
    for (const h of [3, 5, 7]) { await setT(d0 + h * 3600); await me(s); } await settle();
    const r1 = await row(ymd(d0), "account");
    await setT(d0 + DAY + 3600); await signIn(a); const r2 = await row(ymd(d0 + DAY), "account");
    c("T-A5", r1?.first_day === 1 && r1?.new_accounts === 1 && (r2?.first_day ?? 0) === 0 && (r2?.new_accounts ?? 0) === 0, `${J(r1)}; next day ${J(r2)}`); }
  await setT(T0);

  // T-B1: admission and grammar, each varying one thing, each its own IP; each counts nothing (but .bom and .ok)
  const nothing = async (id, rp, want) => { const r = await rp; const n = (await rows()).length; c(id, r.status === want && n === 0, `${r.status} (wanted ${want}), ${n} rows`); };
  await wipe();
  await wipe(); await nothing("T-B1.method", await ping({ method: "GET", body: null }), 405);
  await wipe(); await nothing("T-B1.method", await ping({ method: "PUT" }), 405);
  await wipe(); await nothing("T-B1.origin", await ping({ headers: { origin: "https://evil.test" } }), 403);
  await wipe(); await nothing("T-B1.origin", await ping({ headers: { origin: "" } }), 403);
  await wipe(); await nothing("T-B1.site", await ping({ headers: { "sec-fetch-site": "cross-site" } }), 403);
  await wipe(); await nothing("T-B1.site", await ping({ headers: { "sec-fetch-site": "" } }), 403);
  await wipe(); await nothing("T-B1.ctype", await ping({ headers: { "content-type": "text/plain" } }), 403);
  await wipe(); await nothing("T-B1.size", await ping({ body: VALID + " ".repeat(129 - VALID.length) }), 400);
  { await wipe(); let pulled = 0;
    const stream = new ReadableStream({ pull(ctl) { if (pulled >= 10_000_000) return ctl.close(); pulled += 1024; ctl.enqueue(new Uint8Array(1024).fill(32)); } });
    // (the Worker stops reading after 128 B and answers 400; the client may then see its unfinished upload aborted
    // instead of the answer. Either way what this pins is the bound on what was pulled; T-B1.size pins the 400 itself)
    let status = "aborted";
    try { const r = await dispatch(R.mf, SITE + "/api/active", { method: "POST", headers: { ...HDR, "cf-connecting-ip": freshIp() }, body: stream, duplex: "half" }); status = r.status; await r.text(); } catch {}
    await sleep(200); const n = (await rows()).length, inWorker = JSON.parse((await site("/__test/pulled")).text).pulled;
    c("T-B1.stream", (status === 400 || status === "aborted") && inWorker <= 4096 && n === 0, `${status}, the handler pulled ${inWorker} B (the client sent ${pulled}), ${n} rows`);
    console.log(`  (info) T-B1.stream: the handler pulled ${inWorker} B of a 10 MB body`); }
  { const r = await ping({ body: "﻿" + VALID }); c("T-B1.bom", r.status === 200, `BOM + valid: ${r.status}`); await wipe(); }
  await wipe(); await nothing("T-B1.nonjson", await ping({ body: "day=1" }), 400);
  await wipe(); await nothing("T-B1.dup", await ping({ body: '{"v":1,"day":1,"day":1,"week":0,"month":0,"client":"web"}' }), 400);
  await wipe(); await nothing("T-B1.space", await ping({ body: '{"v":1,"day": 1,"week":1,"month":1,"client":"web"}' }), 400);
  await wipe(); await nothing("T-B1.order", await ping({ body: '{"v":1,"week":1,"day":1,"month":1,"client":"web"}' }), 400);
  await wipe(); await nothing("T-B1.extra", await ping({ body: '{"v":1,"day":1,"week":1,"month":1,"client":"web","x":1}' }), 400);
  await wipe(); await nothing("T-B1.missing", await ping({ body: '{"v":1,"day":1,"month":1,"client":"web"}' }), 400);
  for (const b of ['{"v":1,"day":0,"week":1,"month":1,"client":"web"}', '{"v":1,"day":1,"week":2,"month":1,"client":"web"}', '{"v":1,"day":1,"week":1,"month":"1","client":"web"}'])
  { await wipe(); await nothing("T-B1.values", await ping({ body: b }), 400); }
  for (const k of ["desktop", "cli", "ios"]) { await wipe(); await nothing("T-B1.client", await ping({ body: VALID.replace('"web"', J(k)) }), 400); }
  await wipe(); await nothing("T-B1.version.absent", await ping({ body: '{"day":1,"week":1,"month":1,"client":"web"}' }), 400);
  await wipe(); await nothing("T-B1.version.zero", await ping({ body: VALID.replace('"v":1', '"v":0') }), 400);
  await wipe(); await nothing("T-B1.version.two", await ping({ body: VALID.replace('"v":1', '"v":2') }), 400);
  await wipe(); await nothing("T-B1.version.str", await ping({ body: VALID.replace('"v":1', '"v":"1"') }), 400);
  { await wipe(); const r = await ping(); const j = JSON.parse(r.text || "{}"); const b = await row(ymd(T0), "browser");
    c("T-B1.ok", r.status === 200 && j.as === "b" && b?.first_day === 1, `${r.status} ${r.text} ${J(b)}`); }

  // T-B2: a live session counts the account (as "a"), no browser row; an expired session counts a browser
  { await wipe(); const a = randomUUID(); const s = await devSession(a);
    const r1 = await ping({ cookie: s.cookie }); const day = ymd(T0);
    const acc = await row(day, "account"), br = await row(day, "browser");
    await R.db.prepare("UPDATE sessions SET expires = 1 WHERE token_hash = ?1").bind(s.hash).run();
    const r2 = await ping({ cookie: s.cookie }); const br2 = await row(day, "browser");
    c("T-B2", JSON.parse(r1.text).as === "a" && acc?.first_day === 1 && br === null && JSON.parse(r2.text).as === "b" && br2?.first_day === 1, `${r1.text} ${J(acc)} ${J(br)}; expired ${r2.text} ${J(br2)}`); }

  // T-B3: the 11th ping in a minute from one IP gets 429 and counts nothing
  // (Miniflare's limiter counts in fixed windows of the real clock, minute-aligned, which the pinned clock does not
  // reach: a burst across a minute's start would see its count restart, so it starts with 5 s of its minute left or more)
  { await wipe(); const ip = freshIp(); let st = [];
    { const left = 60000 - (Date.now() % 60000); if (left < 5000) await sleep(left + 100); }
    for (let i = 0; i < 11; i++) st.push((await ping({ ip })).status);
    const b = await row(ymd(T0), "browser");
    c("T-B3", st.slice(0, 10).every((x) => x === 200) && st[10] === 429 && b?.first_day === 10, `${st.join()} ${J(b)}`); }

  // T-B4: nothing logged (T-B1..T-B6 and a D1 error), and no observability in the site config
  { await site("/__test/d1?mode=fail"); await ping(); await site("/__test/d1?mode=ok");
    const logged = JSON.parse((await site("/__test/console")).text);
    const conf = readFileSync(join(R.dir, "cloud/site/cloudflare.config.ts"), "utf8");
    c("T-B4", logged.length === 0 && !/observability/.test(conf), `logged ${J(logged).slice(0, 200)}; observability ${/observability/.test(conf)}`); }

  // T-B5: with D1 failing the answer is 503, never 200; with D1 delayed, the 200 comes only after the row exists: for a
  // browser's ping and for a signed-in one, which are written apart (every other case gets its answer after the
  // handler's late work, ./test-active-entry.ts, so the order is checked only here)
  for (const pop of ["browser", "account"]) {
    await wipe(); const o = pop === "account" ? { cookie: (await devSession(randomUUID())).cookie } : {}, counted = async () => (await row(ymd(T0), pop))?.first_day === 1;
    await site("/__test/d1?mode=fail"); const r1 = await ping(o); const none = !(await counted()); await site("/__test/d1?mode=delay");
    let seenRow = null; const p = ping(o).then((r) => { seenRow = r; return r; });
    await sleep(500); const early = seenRow; const r2 = await p; await site("/__test/d1?mode=ok");
    const b = await row(ymd(T0), pop);
    c("T-B5", r1.status === 503 && none && !early && r2.status === 200 && JSON.parse(r2.text).as === pop[0] && b?.first_day === 1, `${pop}: failing ${r1.status}; delayed: answered early ${!!early}, ${r2.status} ${r2.text}, ${J(b)}`);
    // (a write that came after its answer (K-12) lands up to 1.5 s later: here, not in the next case's empty tables)
    for (let i = 0; i < 60 && !(await counted()); i++) await sleep(50);
  }

  // T-B7 (a reviewer's R2): a cookie-bearing ping whose session read fails (D1 failing at every statement, "readfail") is 503 and counts nothing: no account
  // row and no browser row (no fallback to the browser count), in either table
  // (the sign-in itself counts the new account on its day, new_accounts 1: the account row must be unchanged by the ping)
  { await wipe(); const a = randomUUID(); const sess = await devSession(a); const day = ymd(T0), acc0 = await row(day, "account");
    await site("/__test/d1?mode=readfail"); const r = await ping({ cookie: sess.cookie }); await site("/__test/d1?mode=ok");
    const acc = await row(day, "account"), br = await row(day, "browser");
    const cr = (await R.db.prepare("SELECT count(*) AS n FROM activity_country_days WHERE day = ?1").bind(day).first())?.n;
    c("T-B7", r.status === 503 && J(acc) === J(acc0) && acc0?.first_day === 0 && br === null && cr === 0, `${r.status} before ${J(acc0)} after ${J(acc)} ${J(br)} country rows ${cr}`); }

  // T-B6: the durations at each F-ISO instant (the injected clock)
  { let bad = [];
    for (const f of FIX) { await setT(f.t); const j = JSON.parse((await ping()).text); if (j.nd !== f.nextDay - f.t || j.nw !== f.nextWeek - f.t || j.nm !== f.nextMonth - f.t) bad.push(`${f.at}: ${J(j)}`); }
    await setT(T0); c("T-B6", bad.length === 0, bad.slice(0, 3).join("; ")); }

  // T-R1: rows 10 years old survive the scheduled job, and its SQL names no activity table
  { await wipe(); await R.db.prepare("INSERT INTO activity_days (day, population, client, first_day) VALUES ('2016-01-01', 'browser', 'web', 7)").run();
    await R.db.prepare("INSERT INTO activity_country_days (day, population, country, first_day) VALUES ('2016-01-01', 'browser', 'FR', 7)").run();
    await site("/__test/scheduled");
    const src = readFileSync(join(R.dir, FILES.H), "utf8"); const sched = src.slice(src.indexOf("export async function scheduled"), src.indexOf("\n}\n", src.indexOf("export async function scheduled")));
    c("T-R1", (await row("2016-01-01", "browser"))?.first_day === 7 && (await crow("2016-01-01", "browser", "FR"))?.first_day === 7 && !/activity_/.test(sched), "old rows or the job's SQL"); }

  // T-P1: the schema pin (r4b §3): exactly the seven r1 columns as frozen; any further column INTEGER NOT NULL DEFAULT 0
  const pinOk = (cols) => {
    const first = [["day", "TEXT", 1, null], ["population", "TEXT", 1, null], ["client", "TEXT", 1, null], ["first_day", "INTEGER", 1, "0"], ["first_week", "INTEGER", 1, "0"], ["first_month", "INTEGER", 1, "0"], ["new_accounts", "INTEGER", 1, "0"]];
    return first.every(([n, t, nn, d], i) => cols[i]?.name === n && cols[i]?.type === t && cols[i]?.notnull === nn && (cols[i]?.dflt_value ?? null) === d) && cols.slice(7).every((x) => x.type === "INTEGER" && x.notnull === 1 && x.dflt_value === "0");
  };
  { const cols = (await R.db.prepare("PRAGMA table_info(activity_days)").all()).results;
    const { SQL } = await import(pathToFileURL(join(R.dir, FILES.Q)).href);
    const sel = SQL.ACT1.slice(SQL.ACT1.indexOf("SELECT") + 6, SQL.ACT1.indexOf("FROM")).split(",").map((x) => x.trim());
    c("T-P1", pinOk(cols) && cols.length === 7 && J(sel) === J(cols.map((x) => x.name)), `${J(cols.map((x) => [x.name, x.type, x.notnull, x.dflt_value]))} / ACT1 ${J(sel)}`);
    // (T-P1's own control, as a case: a fixture migration adding a nullable column must fail the pin)
    await R.db.prepare("ALTER TABLE activity_days ADD COLUMN fixture_nullable INTEGER").run();
    const cols2 = (await R.db.prepare("PRAGMA table_info(activity_days)").all()).results;
    c("T-P1.nullable", !pinOk(cols2), "a nullable column passed the pin");
    await R.db.prepare("ALTER TABLE activity_days DROP COLUMN fixture_nullable").run(); }

  // T-C1: the country value
  // (built by bun, as the worker is: node's own reading of TypeScript refuses a constructor's parameter properties, which
  //  sync-protocol/protocol.ts has)
  { const built = join(R.dir, "share-server.built.mjs");
    writeFileSync(built, execFileSync("bun", ["build", join(R.dir, FILES.H), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 1 << 26 }));
    const { country } = await import(pathToFileURL(built).href + "?c=" + Date.now());
    const mk = (cf) => Object.assign(new Request("https://x/"), cf === undefined ? {} : { cf });
    const want = [["FR", "FR"], ["ZZ", "ZZ"], ["AA", "AA"], ["XX", "other"], ["T1", "other"], [undefined, "other"], ["us", "other"], ["USA", "other"], ["", "other"]];
    const bad = want.filter(([v, w]) => country(mk(v === undefined ? undefined : { country: v })) !== w).map(([v]) => String(v));
    c("T-C1", bad.length === 0, "wrong for " + bad.join(", ")); }
  // T-C2: an account's first request of the day from FR, then 9 from US: one row, under FR; its flags equal activity_days'
  { await wipe(); const a = randomUUID(); await setT(T0 - 40 * DAY); const s = await devSession(a); await me(s); await settle();
    await setT(T0); await me(s, "FR"); for (let i = 0; i < 9; i++) { await setT(T0 + 3600 * (i + 1)); await me(s, "US"); } await settle();
    const day = ymd(T0), fr = await crow(day, "account", "FR"), us = await crow(day, "account", "US"), ad = await row(day, "account");
    c("T-C2", fr?.first_day === 1 && us === null && fr.first_week === ad?.first_week && fr.first_month === ad?.first_month, `FR ${J(fr)} US ${J(us)} days ${J(ad)}`);
    await setT(T0); }
  // T-C3: a browser ping adds its country's row in step with activity_days
  { await wipe(); await ping({ cf: { country: "DE" } }); const day = ymd(T0);
    const de = await crow(day, "browser", "DE"), b = await row(day, "browser");
    c("T-C3", de?.first_day === 1 && b?.first_day === 1 && de.first_week === b.first_week, `${J(de)} ${J(b)}`); }
  // T-C4: activity_country_days has exactly its 6 columns; no table that holds an account id has a country column
  { const cc = (await R.db.prepare("PRAGMA table_info(activity_country_days)").all()).results.map((x) => x.name);
    const tables = (await R.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((x) => x.name).filter((n) => !n.startsWith("_cf_") && !n.startsWith("sqlite_"));
    const bad = [];
    for (const t of tables) { const cols = (await R.db.prepare(`PRAGMA table_info(${t})`).all()).results.map((x) => x.name); if (cols.includes("account_id") && cols.includes("country")) bad.push(t); }
    c("T-C4", J(cc) === J(["day", "population", "country", "first_day", "first_week", "first_month"]) && bad.length === 0, `${J(cc)}; ${J(bad)}`); }

  await viewCases(T0);
}

// ---- T-V1 and T-V.country: the admin view, as ADMIN_ACCOUNTS' admin with a fresh session
async function asAdmin(T0) {
  const s = await devSession(ADMIN);
  // (made the real sign-in's kind, a validated WorkOS session (AUTH_PROVIDER "workos"): /admin never takes DEV's test
  // sign-in)
  const t = Math.floor(Date.now() / 1000);
  await R.db.prepare("UPDATE sessions SET kind = 'workos', validated = ?2, abs_expires = ?3 WHERE token_hash = ?1").bind(s.hash, t, t + 30 * 86400).run();
  // (the session is created on the share server's real clock, so its creation is pinned to a minute before T0, inside
  // the admin page's 12-hour freshness on its pinned clock)
  await R.db.prepare("UPDATE sessions SET created = ?1 WHERE token_hash = ?2").bind(T0 - 60, s.hash).run();
  return s;
}
const view = (s, q) => site("/admin/activity" + q, { cookie: s.cookie });
const cellOf = (html, name, idx = 0) => { const m = [...html.matchAll(new RegExp(`data-cell="${name}">([^<]*)<`, "g"))]; return m[idx]?.[1]; };
async function viewCases(T0) {
  await setT(T0); await wipe();
  const s = await asAdmin(T0);
  // T-V1.grammar: each malformed parameter gets 400
  { const bad = ["?from=2026-13-01", "?to=2026-02-30", "?by=year", "?yoy=2", "?from=2026-10-10&to=2026-10-01", "?from=2016-01-01&to=2026-12-31", "?x=1", "?by=country&yoy=1"];
    const st = []; for (const q of bad) st.push((await view(s, q)).status);
    c("T-V1.grammar", st.every((x) => x === 400), J(st)); }
  // T-V1.to.absent / T-V1.to.explicit (a reviewer's R1): a malformed or empty `to` is 400, never a throw, with from absent
  // (its default is derived from to) and with a valid explicit from
  { const st = []; for (const q of ["?to=garbage", "?to="]) st.push((await view(s, q)).status);
    c("T-V1.to.absent", st.every((x) => x === 400), J(st)); }
  { const st = []; for (const q of ["?from=2026-10-01&to=garbage", "?from=2026-10-01&to="]) st.push((await view(s, q)).status);
    c("T-V1.to.explicit", st.every((x) => x === 400), J(st)); }
  // seeded rows: two ISO weeks of Oct 2026 (Mon 19 .. Sun 25, Mon 26 .. Sat 31) and last year's aligned rows
  const put = (day, pop, fd, fw, fm, na = 0) => R.db.prepare("INSERT OR REPLACE INTO activity_days (day, population, client, first_day, first_week, first_month, new_accounts) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)").bind(day, pop, pop === "account" ? "all" : "web", fd, fw, fm, na).run();
  for (let d = 19; d <= 31; d++) { await put(`2026-10-${d}`, "account", 10, d === 19 || d === 26 ? 4 : 1, d === 19 ? 6 : 1, 1); await put(`2026-10-${d}`, "browser", 20, 2, 3); }
  // (last year: 364 days earlier is the same weekday: 2025-10-20 .. 2025-11-01)
  for (let i = 0; i < 13; i++) { const day = ymd(Date.UTC(2025, 9, 20) / 1000 + i * DAY); await put(day, "account", 5, 2, 3); await put(day, "browser", 10, 1, 1); }
  // T-V1.sums: by week the days' first_week, by month the days' first_month
  { const w = await view(s, "?from=2026-10-19&to=2026-10-31&by=week"), m = await view(s, "?from=2026-10-01&to=2026-10-31&by=month");
    const wk = /2026-W43<\/td><td class="n">(\d+)<\/td>/.exec(w.text)?.[1], mo = /2026-10( <em>\(partial\)<\/em>)?<\/td><td class="n">(\d+)<\/td>/.exec(m.text)?.[2];
    c("T-V1.sums", wk === String(4 + 6 * 1) && mo === String(6 + 12 * 1), `week ${wk} month ${mo}`); }
  // T-V1.yoy: by day, 364 days earlier (the same weekday)
  { const r = await view(s, "?from=2026-10-19&to=2026-10-31&by=day&yoy=1");
    const m = /2026-10-19<\/td><td class="n">10<\/td><td class="n">1<\/td><td class="n">20<\/td><td class="n">(\d+|–)<\/td>/.exec(r.text);
    c("T-V1.yoy", m?.[1] === "5", `last year beside 2026-10-19: ${m?.[1]}`); }
  // T-V1.partial: a week the range cuts is marked; a whole one isn't
  { const r = await view(s, "?from=2026-10-21&to=2026-10-31&by=week");
    c("T-V1.partial", /2026-W43 <em>\(partial\)<\/em>/.test(r.text) && /2026-W44 <em>\(partial\)<\/em>/.test(r.text) && !/2026-W43<\/td>/.test(r.text), "partial marks"); 
    const r2 = await view(s, "?from=2026-10-19&to=2026-11-01&by=week");
    c("T-V1.partial", /2026-W43<\/td>/.test(r2.text) && /2026-W44<\/td>/.test(r2.text), "whole weeks marked partial"); }
  // T-V1.audit: the view's audit row exists before anything renders (r1h G-2), with its detail
  { const before = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE view = 'activity'").first()).n;
    await site("/__test/render"); await view(s, "?from=2026-10-19&to=2026-10-31&by=day&yoy=0");
    const atRender = JSON.parse((await site("/__test/render")).text);
    const r = await R.db.prepare("SELECT detail FROM admin_views WHERE view = 'activity' ORDER BY id DESC").first();
    c("T-V1.audit", atRender?.view === "activity" && atRender.rows === before + 1 && r?.detail === "from=2026-10-19&to=2026-10-31&by=day&yoy=0", `at render ${J(atRender)} (before ${before}); ${J(r)}`); }
  // T-V1.auth: a non-admin is refused
  { const n = await devSession(randomUUID()); await R.db.prepare("UPDATE sessions SET created = ?1 WHERE token_hash = ?2").bind(T0 - 60, n.hash).run();
    const r = await view(n, "?by=day");
    c("T-V1.auth", r.status === 403 && !/Activity by/.test(r.text), `${r.status}`); await asAdmin(T0); }
  // T-V.country.cells / .derived / .range: a cell under 5 shows "<5", its number absent from that cell, and so does its share
  { const s2 = await asAdmin(T0);
    const cput = (country, pop, n) => R.db.prepare("INSERT INTO activity_country_days (day, population, country, first_day, first_week, first_month) VALUES ('2026-10-20', ?1, ?2, ?3, ?3, ?3)").bind(pop, country, n).run();
    await cput("FR", "browser", 3); await cput("US", "browser", 97); await cput("DE", "account", 4);
    const r = await view(s2, "?from=2026-10-01&to=2026-10-25&by=country");
    const rowOf = (cty, pop) => { const m = new RegExp(`<tr><td>${cty}</td><td>${pop}</td>(.*?)</tr>`).exec(r.text); return m?.[1] ?? ""; };
    const fr = rowOf("FR", "browser"), de = rowOf("DE", "account"), us = rowOf("US", "browser");
    const cellsOk = /data-cell="day">&lt;5</.test(fr) && /data-cell="day">&lt;5</.test(de) && !/data-cell="day">3</.test(fr) && !/data-cell="day">4</.test(de) && /data-cell="day">97</.test(us);
    c("T-V.country.cells", cellsOk, `FR ${fr.slice(0, 120)} | DE ${de.slice(0, 80)}`);
    // (FR's share of browsers is 3%: derived from a masked cell, so it must be "<5", and "3.0%" must not appear in its cell)
    c("T-V.country.derived", /data-cell="share">&lt;5</.test(fr) && !/data-cell="share">3\.0%</.test(fr) && /data-cell="share">97\.0%</.test(us), `FR share ${/data-cell="share">([^<]*)</.exec(fr)?.[1]}`);
    const ok366 = (await view(s2, "?from=2025-11-01&to=2026-11-01&by=country")).status, no367 = (await view(s2, "?from=2025-10-31&to=2026-11-01&by=country")).status;
    c("T-V.country.range", ok366 === 200 && no367 === 400, `366 days ${ok366}, 367 days ${no367}`); }
}

// ---- the controls (r3 §G re-derived on this code, r4b §3, the country addendum r2 §5): [name, [file key, find,
// replace]…, the closed FAIL set].  A1 and A1C share A1_FROM (the country twin can't drift from A1's WHERE), so a
// mutation of it reaches T-C2 too; each set below is derived on that.
const A1_GUARD = "WHERE a.account_id = ?1 AND a.deleting IS NULL AND (a.last_active IS NULL OR a.last_active < ?8)";
// (the new-account count in /auth/dev's sign-in batch, the one these cases sign in through; a WorkOS sign-in's batch has
// the same statement)
const A4_NEW_W = "ident.started) : []),\n      db.prepare(\"INSERT INTO activity_days (day, population, client, new_accounts) SELECT ?1, 'account', 'all', 1 ";
const A1_EXISTS = "\n  AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)`;";
const S_AUDIT_TRY = `  try {\n    viewId = Number((await db.prepare(SQL.AUDIT).bind(t, who.id, v.view, target, detail, null, null).first<{ id: number }>())!.id);\n  } catch {\n    return refuse(503, "the view couldn't be recorded, so nothing is shown");\n  }\n`;
const CONTROLS = [
  // (the pinned clock off by one second: the cases that compare exact seconds (the review's pinned-clock assertion's control))
  ["K-CLOCK", [["E", "{ const s = Number(t); setAdminClock(() => s); setTouchClock(() => s * 1000); }", "{ const s = Number(t) + 1; setAdminClock(() => s); setTouchClock(() => s * 1000); }"]], ["T-CLOCK.pinned", "T-B6", "T-A1"]],
  // (a reviewer's R1 undone: from's default derived before to is checked)
  ["K-R1", [["V", "  const to = q.get(\"to\") ?? today;\n  if (!valid(to)) return 400;\n  const from = q.get(\"from\") ?? ymd(secs(to) - 89 * DAY);", "  const to = q.get(\"to\") ?? today;\n  const from = q.get(\"from\") ?? ymd(secs(to) - 89 * DAY);\n  if (!valid(to)) return 400;"]], ["T-V1.to.absent"]],
  // (a reviewer's R2 undone: the session read outside the guarded flow)
  ["K-R2", [["A", "  let who: Awaited<ReturnType<typeof sessionOf>> = null;\n  try {\n    who = await sessionOf(req, env);\n", "  const who = await sessionOf(req, env);\n  try {\n"]], ["T-B7"]],
  ["K-1", [["H", A1_GUARD, "WHERE a.account_id = ?1 AND a.deleting IS NULL AND ?8 IS NOT NULL"]], ["T-A1", "T-A2", "T-A5", "T-C2"]],
  ["K-2", [["H", A1_EXISTS, "\n  AND ?2 IS NOT NULL AND ?4 IS NOT NULL`;"]], ["T-A3.self"]],
  ["K-3", [["H", "SELECT ?5, 'account', 'all', 1, (a.last_active IS NULL OR a.last_active < ?6),", "SELECT ?5, 'account', 'all', 1, 1,"]], ["T-A1"]],
  ["K-4", [["H", "SELECT ?5, 'account', 'all', 1, (a.last_active IS NULL OR a.last_active < ?6), (a.last_active IS NULL OR a.last_active < ?7)", "SELECT ?5, 'account', 'all', 1, (a.last_active IS NULL OR a.last_active < ?6), 1"]], ["T-A1"]],
  // (K-5: the new-account count of a sign-in in WorkOS mode, this suite's mode, whose /auth/dev sign-ins take that path)
  ["K-5", [["H", A4_NEW_W + "WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2) ON CONFLICT (day, population, client)", A4_NEW_W + "WHERE ?2 IS NOT NULL ON CONFLICT (day, population, client)"]], ["T-A4", "T-A5"]],
  ["K-7m", [["A", '  if (req.method !== "POST") return no(405, { allow: "POST" }); // M-method\n', ""]], ["T-B1.method"]],
  ["K-7o", [["A", '  if (!env.SITE_ORIGIN || req.headers.get("origin") !== env.SITE_ORIGIN) return no(403); // M-origin\n', ""]], ["T-B1.origin"]],
  ["K-7s", [["A", '  if (req.headers.get("sec-fetch-site") !== "same-origin") return no(403); // M-site\n', ""]], ["T-B1.site"]],
  ["K-7c", [["A", '  if (req.headers.get("content-type") !== "application/json") return no(403); // M-ctype\n', ""]], ["T-B1.ctype"]],
  ["K-7r", [["A", "    if (n > MAX_BODY) {\n      await r.cancel().catch(() => {});\n      return null;\n    }\n", ""], ["A", "  const out = new Uint8Array(n);", "  if (n > MAX_BODY) return null;\n  const out = new Uint8Array(n);"]], ["T-B1.stream"]],
  ["K-7k", [["A", "  if (JSON.stringify(v) !== text) return no(400); // M-canon\n", ""]], ["T-B1.dup", "T-B1.space"]],
  ["K-7y", [["A", "  if (Object.keys(o).join() !== BODY[1].join()) return no(400); // M-keys\n", ""]], ["T-B1.order", "T-B1.extra"]],
  ["K-7v", [["A", "  if (!(o.v === 1 && o.day === 1 && (o.week === 0 || o.week === 1) && (o.month === 0 || o.month === 1))) return no(400); // M-values\n", ""]], ["T-B1.values", "T-B1.version.zero", "T-B1.version.two", "T-B1.version.str"]],
  ["K-7ver", [["A", "  if (!(o.v === 1 && o.day === 1 &&", "  if (!(o.day === 1 &&"]], ["T-B1.version.zero", "T-B1.version.two", "T-B1.version.str"]],
  ["K-7l", [["A", '  if (o.client !== "web") return no(400); // M-client\n', ""]], ["T-B1.client"]],
  ["K-8", [["A", "    who = await sessionOf(req, env);\n", "    who = (await sessionOf(req, env)) && null;\n"]], ["T-B2", "T-B5"]],
  ["K-9", [["A", "  if (!env.ACTIVE_LIMIT || !(await env.ACTIVE_LIMIT.limit({ key: ip })).success) return no(429); // M-rate\n", ""]], ["T-B3"]],
  ["K-10", [["A", "  if (!env.ACTIVE_LIMIT || !(await env.ACTIVE_LIMIT.limit({ key: ip })).success) return no(429); // M-rate\n", "  if (!env.ACTIVE_LIMIT || !(await env.ACTIVE_LIMIT.limit({ key: ip })).success) return Response.json({ as: \"b\", nd: 1, nw: 1, nm: 1 }); // M-rate\n"]], ["T-B3"]],
  ["K-11", [["A", "  let v: unknown;\n", "  console.log(\"ping\", text);\n  let v: unknown;\n"]], ["T-B4"]],
  ["K-12", [["A", "    if (who) await db.batch(activityBatch(db, who.id, who.session, ms, cty));\n    else await db.batch([db.prepare(BROWSER).bind(p.day, o.week, o.month), db.prepare(BROWSER_C).bind(p.day, cty, o.week, o.month)]);", "    _ctx.waitUntil((who ? db.batch(activityBatch(db, who.id, who.session, ms, cty)) : db.batch([db.prepare(BROWSER).bind(p.day, o.week, o.month), db.prepare(BROWSER_C).bind(p.day, cty, o.week, o.month)])).catch(() => {}));"]], ["T-B5"]],
  // (the signed-in ping's write alone after its answer: T-B5's second half)
  ["K-12s", [["A", "    if (who) await db.batch(activityBatch(db, who.id, who.session, ms, cty));", "    if (who) _ctx.waitUntil(db.batch(activityBatch(db, who.id, who.session, ms, cty)).catch(() => {}));"]], ["T-B5"]],
  ["K-13", [["A", "nw: p.nextWeek - s,", "nw: p.nextDay - s,"]], ["T-B6", "T-CLOCK.pinned"]],
  ["K-14", [["H", '  await db.prepare("DELETE FROM sessions WHERE expires < ?1").bind(t).run();\n', '  await db.prepare("DELETE FROM sessions WHERE expires < ?1").bind(t).run();\n  await db.prepare("DELETE FROM activity_days WHERE day < ?1").bind("2020-01-01").run();\n']], ["T-R1"]],
  ["K-15", [["Q", "  ACT1: `SELECT day, population,", "  ACT1: `SELECT 1 AS extra, day, population,"]], ["T-P1"]],
  ["K-16", [["V", "  if (by === \"day\") return ymd(secs(key) + 364 * DAY);", "  if (by === \"day\") return ymd(secs(key) + 365 * DAY);"], ["V", "  if (v.by === \"day\") return [ymd(secs(v.from) - 364 * DAY), ymd(secs(v.to) - 364 * DAY)];", "  if (v.by === \"day\") return [ymd(secs(v.from) - 365 * DAY), ymd(secs(v.to) - 365 * DAY)];"]], ["T-V1.yoy"]],
  ["K-17", [["S", S_AUDIT_TRY, ""], ["S", "  await opts.hooks?.beforeRender?.(v.view);\n", "  await opts.hooks?.beforeRender?.(v.view);\n" + S_AUDIT_TRY]], ["T-V1.audit"]],
  ["K-C1", [["H", '  return typeof c === "string" && /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : "other";', '  return typeof c === "string" ? c : "other";']], ["T-C1"]],
  ["K-C2", [["H", "${A1_FROM}\nON CONFLICT (day, population, country)", "FROM accounts a WHERE a.account_id = ?1\nON CONFLICT (day, population, country)"]], ["T-C2"]],
  ["K-C3", [["V", '    const cell = (n: number) => (n < MASK ? "&lt;5" : esc(n.toLocaleString("en-US")));', '    const cell = (n: number) => esc(n.toLocaleString("en-US"));']], ["T-V.country.cells"]],
  ["K-C3b", [["V", '    const share = (n: number, of: number) => (n < MASK ? "&lt;5" : of ?', '    const share = (n: number, of: number) => (of ?']], ["T-V.country.derived"]],
  ["K-C4", [["M", ") WITHOUT ROWID;\n\n-- activity_country_days", ") WITHOUT ROWID;\nALTER TABLE accounts ADD COLUMN country TEXT;\n\n-- activity_country_days"]], ["T-C4"]],
  ["K-C5", [["H", "    db.prepare(A1C).bind(id, session, h, t, p.day, p.weekStart, p.monthStart, p.dayStart, cty),\n    db.prepare(TOUCH).bind(id, session, h, t),", "    db.prepare(TOUCH).bind(id, session, h, t),\n    db.prepare(A1C).bind(id, session, h, t, p.day, p.weekStart, p.monthStart, p.dayStart, cty),"]], ["T-C2"]],
  ["K-C6", [["V", '  if (span < 1 || span > (by === "country" ? MAX_COUNTRY_DAYS : MAX_DAYS)) return 400;', "  if (span < 1 || span > MAX_DAYS) return 400;"]], ["T-V.country.range"]],
];

// ---- run
if (process.env.CHECK_SUBS) {
  let n = 0;
  for (const [name, subs] of CONTROLS) { try { const b = build(subs); rmSync(dirname(b.dir), { recursive: true, force: true }); n++; } catch (e) { console.log(`FAIL ${name}: ${String(e.message).slice(0, 200)}`); } }
  console.log(`substitutions: ${n} of ${CONTROLS.length} build`); process.exit(n === CONTROLS.length ? 0 : 1);
}
let bad = 0;
console.log(`T0 ${new Date(T0_PINNED * 1000).toISOString()} (pinned; every case runs at it), TZ=${process.env.TZ ?? "unset"}`);
async function runWith(subs) {
  const b = build(subs);
  const { mf, db } = await start(b.script, b.dir);
  R = { mf, db, dir: b.dir };
  results.clear(); failNotes = [];
  try { await cases(); } catch (e) { c("threw", false, String(e?.stack ?? e).slice(0, 500)); }
  await mf.dispose(); rmSync(dirname(b.dir), { recursive: true, force: true });
  return [...results].filter(([, v]) => !v).map(([k]) => k).sort();
}
const t0 = Date.now();
const baseFailed = await runWith([]);
console.log(`${baseFailed.length ? "FAIL" : "ok  "} the cases: ${results.size}${baseFailed.length ? "; failed: " + baseFailed.join(", ") : ""} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
if (baseFailed.length && !process.env.SHOW_FAILS) for (const n of failNotes) console.log("  " + n.slice(0, 300));
bad += baseFailed.length;
// (the closed record: the case roster, sorted; with ROSTER=<file>, one id a line, it must equal that frozen list)
const roster = [...results.keys()].sort();
console.log(`ROSTER ${roster.length}: ${roster.join(", ")}`);
if (process.env.ROSTER) {
  const want = readFileSync(process.env.ROSTER, "utf8").split("\n").filter(Boolean).sort();
  const same = want.join() === roster.join();
  console.log(`${same ? "ok  " : "FAIL"} the roster ${same ? "equals" : "DIFFERS from"} the frozen list (${want.length} ids)${same ? "" : `: missing {${want.filter((x) => !roster.includes(x)).join(", ")}}, extra {${roster.filter((x) => !want.includes(x)).join(", ")}}`}`);
  if (!same) bad++;
}
const which = process.env.ACTIVE_CONTROL;
if (which !== "none" && !baseFailed.length) {
  for (const [name, subs, want] of CONTROLS) {
    if (which && which !== name) continue;
    const t1 = Date.now(), f = await runWith(subs), w = [...want].sort();
    const ok = f.length > 0 && f.join() === w.join();
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${ok ? "exactly its set" : "NOT its set"}: failed {${f.join(", ")}}, wanted {${w.join(", ")}} (${((Date.now() - t1) / 1000).toFixed(0)} s)`);
    if (!ok) bad++;
  }
}
console.log(bad ? `${bad} problems` : "every case passed and every control failed exactly its set");
process.exit(bad ? 1 : 0);
