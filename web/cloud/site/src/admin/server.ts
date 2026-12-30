// The admin page (admin-visibility-plan r1h): a view of the cloud's metadata for this deployment's admins,
// at ADMIN_PATH on the site Worker.  Every view: a session made within the last 12 hours (an older one signs in again)
// by the deployment's real sign-in (adminKind: never DEV's test sign-in); its account on ADMIN_ACCOUNTS, this deployment's own reviewed list, read every view (no call to any other service);
// then the view's audit row, written before anything is read (a failed write shows nothing); then read-only D1
// queries (./queries.ts) and plain
// HTML (./render.ts), with no script.  Never content or file names.  The account browser (admin-account-browse r2)
// shows verified emails, sign-in providers and labels, and records which accounts each page showed (admin_view_targets)
// after the read and before the page is sent: a failed write shows nothing.  Its search is a POST from this page only,
// so what is typed is never in a URL, and is never stored or logged.
// Three parts change anything: the LTI tool's section, /admin/lti (./lti.ts), a yes to a VAT number, /admin/vat (./vat.ts), and blocking an account or undoing it, on
// the account's own view (./block.ts; with WorkOS sign-in only: a self-hosted site has its own command for it).  Behind
// the same gate, their writes also need a same-origin POST, a re-authentication within 5 minutes and a single-use form
// token, and the audit row is written before the tool (the LTI Worker's LtiAdmin entrypoint, over the LTI_ADMIN service
// binding) is asked, or the account changed.
import { activityBody, activityDetail, activityRoute, type ActivityView } from "./activity.ts";
import { localMode, sessionOf, sha256Hex, workosMode, type Ctx, type D1, type ShareEnv } from "../../../share/server.ts";
import { EMAIL_SQL, ORDER, SQL, type Sort } from "./queries.ts";
import { stuck } from "../../../mail/outbox.ts";
import { inDomain } from "../relay-token.ts";
import { paidNow, siteSetting } from "../../../share/paid.ts";
import * as html from "./render.ts";
import { handleLti, LTI_PATH, type LtiAdminService, type LtiGate } from "./lti.ts";
import { handleVat, VAT_PATH } from "./vat.ts";
import { blockSection, handleBlock, type BlockOp } from "./block.ts";

/** Where the page lives on the site Worker (William's Q1: sagebrush.space/admin; this one constant). */
export const ADMIN_PATH = "/admin";
/** a session older than this signs in again for /admin (seconds) */
export const FRESH_SECONDS = 12 * 3600;
const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The clock (seconds): only the test entry replaces it (r1d S-2). */
let clock = () => Math.floor(Date.now() / 1000);
export function setAdminClock(f: () => number): void {
  clock = f;
}
const now = () => clock();

export interface AdminEnv extends ShareEnv {
  CF_VERSION_METADATA?: { id?: string; tag?: string };
  /** who may see /admin: comma-separated Sagebrush account ids, this deployment's own (reviewed in its config, never a
   * secret); unset or empty, nobody */
  ADMIN_ACCOUNTS?: string;
  // (the account browser's labels: read here, shown as labels only, never the lists)
  SYNC_ACCOUNTS?: string;
  SYNC_TEST_ACCOUNTS?: string;
  REMOTE_ACCOUNTS?: string;
  RELAY_EMAIL_DOMAIN?: string;
  /** the LTI tool's admin operations (web/cloud/lti worker.ts LtiAdmin), over a service binding; unbound, /admin/lti is
   * inert */
  LTI_ADMIN?: LtiAdminService;
}
/** Tests only: called with the view's audit row written and nothing read yet, and before rendering. */
export interface AdminHooks {
  beforeRead?: (view: string) => Promise<void>;
  beforeRender?: (view: string) => Promise<void>;
}
/** The one session kind /admin accepts: the deployment's real sign-in's ('workos' or 'local'), never DEV's test
 * sign-in ('dev', which mints a session for any account its token's holder names); with no sign-in provider, none. */
export const adminKind = (env: AdminEnv): string | null => (workosMode(env) ? "workos" : localMode(env) ? "local" : null);
/** Whether `id` is on ADMIN_ACCOUNTS: an exact match of one entry, the entries trimmed; an id that isn't a UUID never is. */
export function isAdmin(env: AdminEnv, id: string): boolean {
  if (!UUID.test(id)) return false;
  return (env.ADMIN_ACCOUNTS ?? "").split(",").map((s) => s.trim()).some((e) => e === id);
}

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
export async function handleAdmin(req: Request, env: AdminEnv, ctx: Ctx, opts: { build: string; hooks?: AdminHooks }): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== ADMIN_PATH && !url.pathname.startsWith(ADMIN_PATH + "/")) return null;
  if (!env.SHARE_DB) return refuse(404, "not found");
  // (blocking an account or undoing it: its own POST and write checks, block.ts, once the gate below admits)
  const acting = workosMode(env) ? url.pathname.slice(ADMIN_PATH.length).match(/^\/account\/([^/]+)\/(block|unblock)$/) : null;
  const act = acting && UUID.test(acting[1]) ? { id: acting[1], op: acting[2] as BlockOp } : null;
  // (else read-only: GET and HEAD, and the account search's POST, which reads too; that POST only from this page itself,
  // its body read (at most SEARCH_BODY_MAX bytes) and parsed before anything else, and used only once the gate below
  // admits: a refusal reads nothing)
  const searching = url.pathname === SEARCH_PATH;
  // (the LTI tool's section, /admin/lti: its own methods and write checks, lti.ts, once the gate below admits)
  const lti = url.pathname === LTI_PATH || url.pathname.startsWith(LTI_PATH + "/");
  // (VAT numbers that wait for a yes, /admin/vat: likewise, vat.ts)
  const vat = url.pathname === VAT_PATH || url.pathname.startsWith(VAT_PATH + "/");
  const posts = searching || act !== null;
  if (!lti && !vat && (posts ? req.method !== "POST" : req.method !== "GET" && req.method !== "HEAD")) return respond(405, html.refusal(405, posts ? "method" : "read-only"), { allow: posts ? "POST" : "GET, HEAD" });
  if (searching && !sameOrigin(req, url)) return refuse(403, "the search is only from this page");
  const form = searching ? await searchForm(req) : null;
  if (form === "large") return refuse(413, "too large");
  const db = env.SHARE_DB;
  const labelsOf = (id: string, emails: string[]) => labels(env, id, emails);
  // the session, and a fresh one: an older session signs in again first
  const who = await sessionOf(req, env);
  if (!who || who.created < now() - FRESH_SECONDS) return respond(302, null, { location: `/auth/login?return=${encodeURIComponent(ADMIN_PATH)}` });
  // a real sign-in's session (never DEV's test sign-in) of an account on this deployment's list, read every view:
  // anything else refused (and the refusal recorded)
  const t = now();
  if (who.kind !== adminKind(env) || !isAdmin(env, who.id)) {
    await db.prepare(SQL.DENIED).bind(t, who.id, "not-admin").run().catch(() => {});
    return refuse(403, "not an admin");
  }
  const gate: LtiGate = { db, who, now, sameOrigin: sameOrigin(req, url), respond, refuse, page: (title, body) => html.page(title, body, null) };
  if (lti) return handleLti(req, url, env, gate);
  if (vat) return handleVat(req, url, env, gate, hashOf);
  if (act) return handleBlock(req, env, ctx, gate, act.op, act.id, await hashOf(act.id), isAdmin(env, act.id));
  const v: View | number = searching ? (form ? { view: "search", q: form.q, page: form.page } : 400) : route(url);
  if (typeof v === "number") return refuse(v, v === 400 ? "bad request" : "not found");
  // the audit row, before anything is read: if it can't be written, nothing is shown
  // (a search's row holds how long its query was and which page, never the query)
  const target = v.view === "account" ? await hashOf(v.id) : v.view === "log" && v.account ? await hashOf(v.account) : null;
  const detail = v.view === "accounts" ? `sort=${v.sort}&page=${v.page}` : v.view === "activity" ? activityDetail(v) : v.view === "search" ? `len=${v.q.length}&page=${v.page}` : v.view === "log" ? `page=${v.page}` : null;
  let viewId: number;
  try {
    viewId = Number((await db.prepare(SQL.AUDIT).bind(t, who.id, v.view, target, detail, null, null).first<{ id: number }>())!.id);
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
  // (blocked, only where an admin blocks: a self-hosted site also disables an account while its password is being changed)
  const people = async (q: ReturnType<D1["prepare"]>) => (await all<html.AccountRow>(q)).map((r) => (workosMode(env) ? r : { ...r, disabled: null }));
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
      body = html.overview(o1 ?? {}, o2 ?? {}, o3, o4, await stuck(db, t));
    } else if (v.view === "accounts") {
      // (one row past the page: whether there is a next)
      const rows = await people(db.prepare(SQL.A1.replace("<ORDER>", ORDER[v.sort])).bind(t, PAGE + 1, v.page * PAGE));
      const shown = rows.slice(0, PAGE);
      const hashes = await Promise.all(shown.map((r) => hashOf(r.account_id)));
      const sync = new Map<string, Record<string, unknown>>();
      for (const s of await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify(hashes)))) sync.set(shown[hashes.indexOf(String(s.account_hash))].account_id, s);
      title = "Accounts";
      shownTargets = hashes;
      body = html.accounts(shown, sync, await whoOf(shown.map((r) => r.account_id)), v.sort, v.page, rows.length > PAGE);
    } else if (v.view === "account") {
      const [r] = await people(db.prepare(SQL.A2).bind(t, null, null, v.id));
      if (!r) return refuse(404, "no such account");
      const [sync] = await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify([target])));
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
      const paid = workosMode(env) ? await paidNow(db, v.id, t, siteSetting(env).sites) : null;
      title = "Account";
      shownTargets = [target!];
      body = html.account(r, ids, labelsOf(v.id, ids.map((i) => String(i.email ?? ""))), sync ?? null, usage, purges, syncReqs, note, workosMode(env) ? await blockSection(gate, r, isAdmin(env, v.id), req.method === "HEAD") : "", paid);
    } else if (v.view === "search") {
      // (one row past the page: whether there is a next)
      const rows = await people(db.prepare(EMAIL_SQL.SEARCH).bind(t, PAGE + 1, v.page * PAGE, v.q));
      const shown = rows.slice(0, PAGE);
      const hashes = await Promise.all(shown.map((r) => hashOf(r.account_id)));
      const sync = new Map<string, Record<string, unknown>>();
      if (shown.length) for (const s of await all<Record<string, unknown>>(db.prepare(SQL.A3).bind(JSON.stringify(hashes)))) sync.set(shown[hashes.indexOf(String(s.account_hash))].account_id, s);
      title = "Search";
      shownTargets = hashes;
      body = html.search(v.q, shown, sync, await whoOf(shown.map((r) => r.account_id)), v.page, rows.length > PAGE);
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
      body = html.health(opts.build, env.CF_VERSION_METADATA ?? null, workosMode(env) ? siteSetting(env) : null);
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
