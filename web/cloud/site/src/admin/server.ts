// The admin page (admin-visibility-plan r1h): a read-only view of the cloud's metadata for cocalc.ai's admins, at
// ADMIN_PATH on the site Worker.  Every view: the CoCalc sign-in's session, made within the last 12 hours; an admin
// grant for this exact session, from cocalc.ai's fresh 2FA (§1.8: at most 10 minutes from the factor, never slid);
// then cocalc.ai's answer, asked every time (no cache), checked as the plan's L, A and E; then the view's audit row,
// written before anything is read (a failed write shows nothing); then read-only D1 queries (./queries.ts) and plain
// HTML (./render.ts), with no script.  Never content or file names.  The account browser (admin-account-browse r2)
// shows verified emails, sign-in providers and labels, and records which accounts each page showed (admin_view_targets)
// after the read and before the page is sent: a failed write shows nothing.  Its search is a POST from this page only,
// so what is typed is never in a URL, and is never stored or logged.
import { activityBody, activityDetail, activityRoute, type ActivityView } from "./activity.ts";
import { b64url, hmac, putAdminGrant, random, same, sessionOf, sha256Hex, type Ctx, type D1, type ShareEnv } from "../../../share/server.ts";
import { EMAIL_SQL, ORDER, SQL, type Sort } from "./queries.ts";
import { inDomain } from "../relay-token.ts";
import * as html from "./render.ts";

/** Where the page lives on the site Worker (William's Q1: sagebrush.space/admin; this one constant). */
export const ADMIN_PATH = "/admin";
/** cocalc.ai's server-to-server admin check (plan §1.4, §1.8 step 6; the endpoint is cocalc.ai's, reviewed there) */
export const ADMIN_CHECK_PATH = "/api/v2/sagebrush/admin";
/** cocalc.ai's OAuth endpoints (as sign-in's), and the scope of the 2FA handoff (§1.8 step 3) */
export const AUTHORIZE_PATH = "/auth/oauth/authorize";
export const TOKEN_PATH = "/api/v2/auth/oauth/token";
export const ADMIN_SCOPE = "sagebrush-admin";
/** a session older than this signs in again for /admin (seconds) */
export const FRESH_SECONDS = 12 * 3600;
/** a grant lasts at most this long from its factor's verification (seconds; §1.8) */
export const FACTOR_SECONDS = 600;
/** the handoff's cookie: bound to this session, its expiry in its signed payload (§1.8 step 2) */
export const OAUTH_COOKIE = "__Host-sb_admin_oauth";
const OAUTH_SECONDS = 600;
const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The clock (seconds): only the test entry replaces it (r1d S-2; T8's one clock). */
let clock = () => Math.floor(Date.now() / 1000);
export function setAdminClock(f: () => number): void {
  clock = f;
}
const now = () => clock();

export interface AdminEnv extends ShareEnv {
  CF_VERSION_METADATA?: { id?: string; tag?: string };
  // (the account browser's labels: read here, shown as labels only, never the lists)
  SYNC_ACCOUNTS?: string;
  SYNC_TEST_ACCOUNTS?: string;
  REMOTE_ACCOUNTS?: string;
  RELAY_EMAIL_DOMAIN?: string;
}
/** cocalc.ai's answer to the admin check: its JSON body, or no answer to rely on. */
export type AdminAnswer = { body: Record<string, unknown> } | "failed";
export type AdminCheck = (env: AdminEnv, account: string, grant: string | null) => Promise<AdminAnswer>;
/** Tests only: called with the view's audit row written and nothing read yet, and before rendering. */
export interface AdminHooks {
  beforeRead?: (view: string) => Promise<void>;
  beforeRender?: (view: string) => Promise<void>;
}
interface Stored { grant_id: string; factor_at: number; expires_at: number }
type Grant = { factor_verified_at: unknown; expires_at: unknown };

/**
 * The admin check, through cocalc.ai: POST ADMIN_CHECK_PATH with JSON {account_id, grant?} with the Sagebrush client's
 * credentials, as the limits call is made (web/share/server.ts).  A 200 gives its JSON object; a 403 or 404 is
 * cocalc.ai's refusal (`{admin: false}`); anything else, a timeout included, is no answer.
 */
export const cocalcAdminCheck: AdminCheck = async (env, account, grant) => {
  if (!env.COCALC_ORIGIN || !env.COCALC_CLIENT_SECRET) return "failed";
  try {
    const u = new URL(ADMIN_CHECK_PATH, env.COCALC_ORIGIN);
    const r = await fetch(u, {
      method: "POST",
      headers: { authorization: "Basic " + btoa("sagebrush:" + env.COCALC_CLIENT_SECRET), "content-type": "application/json" },
      body: JSON.stringify({ account_id: account, ...(grant !== null ? { grant } : {}) }),
      signal: AbortSignal.timeout(5000),
    });
    if (r.status === 403 || r.status === 404) return { body: { admin: false } };
    if (r.status !== 200) return "failed";
    const body = (await r.json()) as unknown;
    return body && typeof body === "object" && !Array.isArray(body) ? { body: body as Record<string, unknown> } : "failed";
  } catch {
    return "failed";
  }
};

// ---- the four checks of §1.8 step 6 (r1g: each one function, so a control can undo exactly one)

/** fresh(g, t): integer times, the factor not in the future, the view before the expiry, the expiry within
 * FACTOR_SECONDS of the factor */
export function fresh(g: Grant, t: number): boolean {
  const f = g.factor_verified_at, e = g.expires_at;
  return Number.isInteger(f) && Number.isInteger(e) && (f as number) <= t && t < (e as number) && (e as number) <= (f as number) + FACTOR_SECONDS;
}
/** L: a stored grant for this session, not expired */
export const checkL = (s: Stored | null, t: number): s is Stored => !!s && Number.isInteger(s.expires_at) && t < s.expires_at;
/** A: cocalc.ai's answer admits: a literal-true admin with literal-true 2FA, and a fresh grant */
export const checkA = (b: Record<string, unknown>, t: number) => b.admin === true && b.two_factor === true && fresh(b as Grant, t);
/** E: the answer's grant is the stored one */
export const checkE = (b: Record<string, unknown>, s: Stored) => b.factor_verified_at === s.factor_at && b.expires_at === s.expires_at;
/** I: the token exchange's grant, at the callback */
export const checkI = (g: unknown, t: number): g is { grant_id: string; factor_verified_at: number; expires_at: number } =>
  !!g && typeof g === "object" && typeof (g as { grant_id?: unknown }).grant_id === "string" && /^[A-Za-z0-9_-]{8,200}$/.test((g as { grant_id: string }).grant_id) && fresh(g as Grant, t);

const HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  // (form-action 'self': the account search's form, a POST to this page)
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const respond = (status: number, body: string | null, extra: Record<string, string> | Headers = {}) => {
  const h = new Headers(HEADERS);
  for (const [k, v] of extra instanceof Headers ? extra : Object.entries(extra)) h.append(k, v);
  return new Response(body, { status, headers: h });
};
const refuse = (status: number, why: string, extra: Record<string, string> = {}) => respond(status, html.refusal(status, why), extra);
const oauthCookie = (value: string, maxAge: number) => `${OAUTH_COOKIE}=${value}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${maxAge}`;

type View = { view: "overview" } | { view: "accounts"; sort: Sort; page: number } | { view: "account"; id: string } | { view: "health" } | ActivityView
  | { view: "search"; q: string; page: number } | { view: "log"; account: string | null; page: number };
/** The account search's path: the one POST the page takes (r2 §4). */
export const SEARCH_PATH = ADMIN_PATH + "/accounts/search";
/** the search form's body, at most this many bytes (a query is at most 254 characters) */
const SEARCH_BODY_MAX = 2048;
const Q_MAX = 254;
/** The search form's fields, from at most SEARCH_BODY_MAX bytes read before anything is parsed: exactly q and page,
 * urlencoded; anything else is null (a 400).  The query is lowercased and trimmed, as identities.email is stored. */
async function searchForm(req: Request): Promise<{ q: string; page: number } | null | "large"> {
  if ((req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return null;
  const len = req.headers.get("content-length");
  if (len !== null && !(/^[0-9]{1,6}$/.test(len) && Number(len) <= SEARCH_BODY_MAX)) return "large";
  const r = req.body?.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  if (r) for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.byteLength;
    if (n > SEARCH_BODY_MAX) { await r.cancel().catch(() => {}); return "large"; }
    parts.push(value);
  }
  const bytes = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { bytes.set(p, o); o += p.byteLength; }
  let f: URLSearchParams;
  try {
    f = new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const keys = [...f.keys()];
  if (keys.length !== 2 || f.getAll("q").length !== 1 || f.getAll("page").length !== 1) return null;
  const q = (f.get("q") ?? "").trim().toLowerCase(), p = f.get("page") ?? "";
  if (q.length < 1 || q.length > Q_MAX || !/^[0-9]{1,5}$/.test(p) || Number(p) > 10000) return null;
  return { q, page: Number(p) };
}
/** A browser's request from this page itself: Sec-Fetch-Site same-origin, or else an Origin that is this origin. */
const sameOrigin = (req: Request, url: URL) => {
  const site = req.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";
  return req.headers.get("origin") === url.origin;
};
/** The view a path and query name, or the status to answer instead. */
function route(url: URL): View | number {
  const rest = url.pathname.slice(ADMIN_PATH.length);
  if (rest === "" || rest === "/") return { view: "overview" };
  if (rest === "/health") return { view: "health" };
  if (rest === "/activity") return activityRoute(url.searchParams, now());
  if (rest === "/accounts") {
    const sort = url.searchParams.get("sort") ?? "active";
    if (!Object.hasOwn(ORDER, sort)) return 400;
    const p = url.searchParams.get("page") ?? "0";
    if (!/^[0-9]{1,5}$/.test(p) || Number(p) > 10000) return 400;
    return { view: "accounts", sort: sort as Sort, page: Number(p) };
  }
  if (rest === "/log") {
    const a = url.searchParams.get("account"), p = url.searchParams.get("page") ?? "0";
    if ((a !== null && !UUID.test(a)) || !/^[0-9]{1,5}$/.test(p) || Number(p) > 10000) return 400;
    return { view: "log", account: a, page: Number(p) };
  }
  const m = rest.match(/^\/account\/([^/]+)$/);
  if (m && UUID.test(m[1])) return { view: "account", id: m[1] };
  return 404;
}

const DAY = 86400;
const hashOf = (id: string) => sha256Hex("sagebrush-account\n" + id);
const enc = new TextEncoder();
const cookieOf = (req: Request, name: string) => {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
};

// ---- the 2FA handoff (§1.8 steps 2 and 5)

/** /admin/auth/start: a one-time state and PKCE verifier bound to this session, in a signed cookie that expires
 * OAUTH_SECONDS after it is issued (its `exp` checked by the server), then cocalc.ai's authorize page. */
async function start(env: AdminEnv, url: URL, session: string): Promise<Response> {
  if (!env.COCALC_ORIGIN || !env.SESSION_KEY) return refuse(404, "not configured");
  const state = b64url(random(16));
  const verifier = b64url(random(32));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
  const payload = b64url(enc.encode(JSON.stringify({ s: session, state, verifier, exp: now() + OAUTH_SECONDS })));
  const signed = `${payload}.${await hmac(env.SESSION_KEY, "admin-oauth\n" + payload)}`;
  const to = new URL(AUTHORIZE_PATH, env.COCALC_ORIGIN);
  for (const [k, v] of Object.entries({ response_type: "code", client_id: "sagebrush", scope: ADMIN_SCOPE, redirect_uri: `${url.origin}${ADMIN_PATH}/auth/callback`, state, code_challenge: challenge, code_challenge_method: "S256" })) to.searchParams.set(k, v);
  return respond(302, null, { location: to.toString(), "set-cookie": oauthCookie(signed, OAUTH_SECONDS) });
}

/** /admin/auth/callback: the cookie's signature, then its `exp`, then its session and state; the code redeemed with
 * the verifier (its single use at cocalc.ai is the replay guard); the token's account; its grant (I); stored. */
async function callback(env: AdminEnv, req: Request, url: URL, who: { id: string; session: string }): Promise<Response> {
  const clear = { "set-cookie": oauthCookie("", 0) };
  const no = () => refuse(403, "that confirmation can't be used; start again from /admin", clear);
  if (!env.COCALC_ORIGIN || !env.SESSION_KEY || !env.COCALC_CLIENT_SECRET) return refuse(404, "not configured", clear);
  const raw = cookieOf(req, OAUTH_COOKIE) ?? "";
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || !same(sig, await hmac(env.SESSION_KEY, "admin-oauth\n" + payload))) return no();
  let st: { s?: unknown; state?: unknown; verifier?: unknown; exp?: unknown };
  try {
    st = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
  } catch {
    return no();
  }
  if (!Number.isInteger(st.exp) || !(now() < (st.exp as number))) return no();
  if (typeof st.s !== "string" || !same(st.s, who.session)) return no();
  if (typeof st.state !== "string" || !same(st.state, url.searchParams.get("state") ?? "")) return no();
  const code = url.searchParams.get("code");
  if (!code || typeof st.verifier !== "string") return no();
  let tok: { account_id?: unknown; admin_grant?: unknown };
  try {
    const r = await fetch(new URL(TOKEN_PATH, env.COCALC_ORIGIN), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + btoa("sagebrush:" + env.COCALC_CLIENT_SECRET) },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${url.origin}${ADMIN_PATH}/auth/callback`, code_verifier: st.verifier }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return no();
    tok = (await r.json()) as typeof tok;
  } catch {
    return no();
  }
  if (tok.account_id !== who.id) return no();
  const g = tok.admin_grant;
  if (!checkI(g, now())) return no();
  // stored only for this exact session, still live, of an account not being deleted, checked in the write itself: a
  // sign-out, purge or expiry while the token was on its way leaves nothing behind
  let changes = 0;
  try {
    changes = await putAdminGrant(env.SHARE_DB!, who.session, who.id, g, now());
  } catch {
    return refuse(503, "the confirmation couldn't be stored; try again", clear);
  }
  if (changes === 0) return no();
  return respond(302, null, { location: ADMIN_PATH, ...clear });
}

/** An account's labels (r2 §3), from this deployment's own lists: shown as labels, never the lists. */
function labels(env: AdminEnv, id: string, emails: string[]): string[] {
  const listed = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean).includes(id);
  const out: string[] = [];
  if (env.SHARE_DEV === "1" && listed(env.SYNC_TEST_ACCOUNTS)) out.push("DEV test account (sync)");
  if (listed(env.SYNC_ACCOUNTS)) out.push("Sync: on the allow-list");
  if (listed(env.REMOTE_ACCOUNTS)) out.push("Remotes: may enroll");
  const domain = (env.RELAY_EMAIL_DOMAIN ?? "").trim();
  if (domain && emails.some((e) => inDomain(e, domain))) out.push("Relay: email domain eligible");
  return out;
}

/** The admin page's response to req, or null if req isn't for it. */
export async function handleAdmin(req: Request, env: AdminEnv, _ctx: Ctx, opts: { build: string; check?: AdminCheck; hooks?: AdminHooks }): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== ADMIN_PATH && !url.pathname.startsWith(ADMIN_PATH + "/")) return null;
  if (!env.SHARE_DB) return refuse(404, "not found");
  // (read-only: GET and HEAD, and the account search's POST, which reads too; that POST only from this page itself,
  // its body read (at most SEARCH_BODY_MAX bytes) and parsed before anything else, and used only once the gate below
  // admits: a refusal reads nothing)
  const searching = url.pathname === SEARCH_PATH;
  if (searching ? req.method !== "POST" : req.method !== "GET" && req.method !== "HEAD") return respond(405, html.refusal(405, "read-only"), { allow: searching ? "POST" : "GET, HEAD" });
  if (searching && !sameOrigin(req, url)) return refuse(403, "the search is only from this page");
  const form = searching ? await searchForm(req) : null;
  if (form === "large") return refuse(413, "too large");
  const db = env.SHARE_DB;
  const labelsOf = (id: string, emails: string[]) => labels(env, id, emails);
  // the session, and a fresh one: an older session signs in again first
  const who = await sessionOf(req, env);
  if (!who || who.created < now() - FRESH_SECONDS) return respond(302, null, { location: `/auth/login?return=${encodeURIComponent(ADMIN_PATH)}` });
  if (url.pathname === `${ADMIN_PATH}/auth/start`) return start(env, url, who.session);
  if (url.pathname === `${ADMIN_PATH}/auth/callback`) return callback(env, req, url, who);
  const check = opts.check ?? cocalcAdminCheck;
  const denied = (why: "not-admin" | "check-failed") => db.prepare(SQL.DENIED).bind(now(), who.id, why).run().catch(() => {});
  const drop = () => db.prepare(SQL.GRANT_DROP).bind(who.session).run().catch(() => {});
  // this session's grant (L), then cocalc.ai's answer with it, every view (A, E); without one, the answer without a
  // grant, only for the page's two messages
  let stored: Stored | null = null;
  try {
    stored = await db.prepare(SQL.GRANT_GET).bind(who.session, who.id).first<Stored>();
  } catch {
    return refuse(503, "D1 couldn't be read; try again");
  }
  const t0 = now();
  const held = checkL(stored, t0) ? stored : null;
  const answer = await check(env, who.id, held ? held.grant_id : null);
  // the admission time, once the answer is here: an answer valid when cocalc.ai sent it can arrive expired (A and E
  // below are checked at it, the audit row records it; L at it follows from A and E)
  const t = now();
  if (answer === "failed") {
    await denied("check-failed");
    return refuse(503, "the admin check couldn't be made; try again");
  }
  const b = answer.body;
  if (b.admin !== true) {
    if (stored) await drop();
    await denied("not-admin");
    return refuse(403, "not an admin");
  }
  if (!(held && checkA(b, t) && checkE(b, held))) {
    if (stored) await drop();
    if (b.two_factor !== true) return respond(403, html.setup2fa());
    return respond(403, html.confirm2fa(`${ADMIN_PATH}/auth/start`));
  }
  const v: View | number = searching ? (form ? { view: "search", q: form.q, page: form.page } : 400) : route(url);
  if (typeof v === "number") return refuse(v, v === 400 ? "bad request" : "not found");
  // the audit row, before anything is read: if it can't be written, nothing is shown
  // (a search's row holds how long its query was and which page, never the query)
  const target = v.view === "account" ? await hashOf(v.id) : v.view === "log" && v.account ? await hashOf(v.account) : null;
  const detail = v.view === "accounts" ? `sort=${v.sort}&page=${v.page}` : v.view === "activity" ? activityDetail(v) : v.view === "search" ? `len=${v.q.length}&page=${v.page}` : v.view === "log" ? `page=${v.page}` : null;
  let viewId: number;
  try {
    viewId = Number((await db.prepare(SQL.AUDIT).bind(t, who.id, v.view, target, detail, held.factor_at, held.expires_at).first<{ id: number }>())!.id);
  } catch {
    return refuse(503, "the view couldn't be recorded, so nothing is shown");
  }
  await opts.hooks?.beforeRead?.(v.view);
  let read = 0;
  const all = async <T,>(q: ReturnType<D1["prepare"]>): Promise<T[]> => {
    const r = await q.all<T>();
    read += Number((r.meta as { rows_read?: number } | undefined)?.rows_read ?? 0);
    return r.results;
  };
  let title: string, body: string;
  // (the hashes of the accounts whose emails the page holds: recorded below, before the page is sent)
  let shownTargets: string[] = [];
  const whoOf = async (ids: string[]): Promise<html.Who> => {
    const emails = new Map<string, string[]>();
    if (ids.length) for (const e of await all<{ account_id: string; email: string }>(db.prepare(EMAIL_SQL.A1E).bind(JSON.stringify(ids)))) emails.set(e.account_id, [...(emails.get(e.account_id) ?? []), e.email]);
    return { emails, labels: new Map(ids.map((id) => [id, labelsOf(id, emails.get(id) ?? [])])) };
  };
  try {
    if (v.view === "overview") {
      const [o1] = await all<Record<string, unknown>>(db.prepare(SQL.O1).bind(t - DAY, t - 7 * DAY, t - 30 * DAY));
      const [o2] = await all<Record<string, unknown>>(db.prepare(SQL.O2));
      const o3 = await all<Record<string, unknown>>(db.prepare(SQL.O3));
      const o4 = await all<Record<string, unknown>>(db.prepare(SQL.O4).bind(t - 30 * DAY));
      title = "Overview";
      body = html.overview(o1 ?? {}, o2 ?? {}, o3, o4);
    } else if (v.view === "accounts") {
      // (one row past the page: whether there is a next)
      const rows = await all<html.AccountRow>(db.prepare(SQL.A1.replace("<ORDER>", ORDER[v.sort])).bind(t, PAGE + 1, v.page * PAGE));
      const shown = rows.slice(0, PAGE);
      const hashes = await Promise.all(shown.map((r) => hashOf(r.account_id)));
      const sync = new Map<string, Record<string, unknown>>();
      for (const s of await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify(hashes)))) sync.set(shown[hashes.indexOf(String(s.account_hash))].account_id, s);
      const tiers = new Map<string, Record<string, unknown>>();
      for (const r of await all<Record<string, unknown>>(db.prepare(SQL.A4).bind(JSON.stringify(shown.map((r) => r.account_id))))) tiers.set(String(r.account_id), r);
      title = "Accounts";
      shownTargets = hashes;
      body = html.accounts(shown, sync, tiers, await whoOf(shown.map((r) => r.account_id)), v.sort, v.page, rows.length > PAGE);
    } else if (v.view === "account") {
      const [r] = await all<html.AccountRow>(db.prepare(SQL.A2).bind(t, null, null, v.id));
      if (!r) return refuse(404, "no such account");
      const [sync] = await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify([target])));
      const [tier] = await all<Record<string, unknown>>(db.prepare(SQL.A4).bind(JSON.stringify([v.id])));
      const purges = await all<Record<string, unknown>>(db.prepare(SQL.A5).bind(target));
      const syncReqs = await all<Record<string, unknown>>(db.prepare(SQL.A6).bind(target));
      // sync's live usage, from the account's object (its read-only usage call), only where sync is bound here and
      // the account has a sync record not purged
      let usage: Record<string, unknown> | null = null, note = "Sync isn't on for this account.";
      if (!env.SYNC_ACCOUNT) note = "Sync isn't bound on this deployment.";
      else if (sync && sync.state !== "purged") {
        try {
          usage = (await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + target)).usage({ account: v.id })) as Record<string, unknown> | null;
          if (!usage) note = "The sync object has no usage for this account.";
        } catch {
          note = "The sync object didn't answer.";
        }
      }
      const ids = await all<Record<string, unknown>>(db.prepare(EMAIL_SQL.IDS).bind(v.id));
      title = "Account";
      shownTargets = [target!];
      body = html.account(r, ids, labelsOf(v.id, ids.map((i) => String(i.email ?? ""))), sync ?? null, tier ?? null, usage, purges, syncReqs, note);
    } else if (v.view === "search") {
      // (one row past the page: whether there is a next)
      const rows = await all<html.AccountRow>(db.prepare(EMAIL_SQL.SEARCH).bind(t, PAGE + 1, v.page * PAGE, v.q));
      const shown = rows.slice(0, PAGE);
      const hashes = await Promise.all(shown.map((r) => hashOf(r.account_id)));
      const sync = new Map<string, Record<string, unknown>>();
      if (shown.length) for (const s of await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify(hashes)))) sync.set(shown[hashes.indexOf(String(s.account_hash))].account_id, s);
      const tiers = new Map<string, Record<string, unknown>>();
      if (shown.length) for (const r of await all<Record<string, unknown>>(db.prepare(SQL.A4).bind(JSON.stringify(shown.map((r) => r.account_id))))) tiers.set(String(r.account_id), r);
      title = "Search";
      shownTargets = hashes;
      body = html.search(v.q, shown, sync, tiers, await whoOf(shown.map((r) => r.account_id)), v.page, rows.length > PAGE);
    } else if (v.view === "log") {
      const rows = v.account
        ? await all<Record<string, unknown>>(db.prepare(SQL.LOG2).bind(target, PAGE + 1, v.page * PAGE))
        : await all<Record<string, unknown>>(db.prepare(SQL.LOG1).bind(PAGE + 1, v.page * PAGE));
      title = "Access log";
      body = html.log(rows.slice(0, PAGE), v.account, v.page, rows.length > PAGE);
    } else if (v.view === "activity") {
      title = "Activity";
      // (each query prepared from SQL by name, here, as every admin read is (test-admin T5.source))
      const stmt = { ACT1: () => db.prepare(SQL.ACT1), ACT2: () => db.prepare(SQL.ACT2) };
      body = await activityBody(v, (q, a, b) => all<Record<string, unknown>>(stmt[q]().bind(a, b)));
    } else {
      title = "Health";
      body = html.health(opts.build, env.CF_VERSION_METADATA ?? null);
    }
  } catch {
    return refuse(503, "D1 couldn't be read; try again");
  }
  // the accounts the page shows, by hash, in one statement: if they can't be recorded, the page isn't sent
  if (shownTargets.length) {
    try {
      await db.prepare(SQL.TARGETS).bind(viewId, JSON.stringify(shownTargets)).run();
    } catch {
      return refuse(503, "the accounts shown couldn't be recorded, so nothing is shown");
    }
  }
  await opts.hooks?.beforeRender?.(v.view);
  return respond(200, req.method === "HEAD" ? null : html.page(title, body, v.view === "health" ? null : read));
}
