// POST /api/relay/token, DEV only (./dev.ts): a short-lived token for the DEV network relay (relay-dev.sagebrush.cloud),
// the allow-listed Wisp relay that gives Linux in a browser tab (unkernel) its network, so that Claude in the tab can
// reach Anthropic (design/agent-in-tab.md in core). The relay accepts a connection only with one of these tokens.
//
// Who gets one: a POST from this site or the configured Linux origin, with a signed-in WorkOS session
// (core's sessionOf) whose identity has a VERIFIED email in RELAY_EMAIL_DOMAIN
// (a reviewed domain in web/cloud/site/cloudflare.config.ts, not a secret). The email is the one core keeps on the session's
// identity (identities.email): WorkOS's own server-side answer, set only when WorkOS says it's verified, lowercased,
// and cleared by a refresh that no longer says so. A session with no such email (a DEV test sign-in) gets none.
// Anyone else gets a refusal, and with RELAY_HMAC or RELAY_EMAIL_DOMAIN unset the route doesn't exist (null: the 404).
//
// The token: `account.expiry.signature`. The expiry is Unix seconds, 10 minutes ahead (the relay refuses any more than
// 15 ahead, and an expired one). The signature is base64url(HMAC-SHA256(key, "account.expiry")), where the key is
// RELAY_HMAC base64-decoded: 32 random bytes, a secret set on the Worker by hand from the relay's own copy, never in this
// repository or a deploy's secrets file. The relay checks it once, when its WebSocket opens.
//
// GET /api/relay/token, from this site: {"may": true or false}, whether that rule lets this account have one.
//
// Nothing is logged. The answer is never cached.
//
// Production (./prod.ts) answers the same route by another rule, and is off until its settings exist:
//   RELAY_ACCOUNTS   who: exact account ids, comma-separated, a secret set by hand (never in a file here).  Empty means
//                    nobody.  The relay has a list of its own, which also ends open connections (web/cloud/wisp/README.md)
//   RELAY_URL        where: the relay's origin, wss://...
//   RELAY_HMAC       that relay's own key, never DEV's
//   RELAY_LIMIT      tokens a minute per account; without this binding nobody gets one
// A site without a relay says so plainly: GET {"may": false}, POST {"relay": null}, whoever asks.  One whose settings are
// there and malformed gives nobody a token either; its GET is a 503, for that is no answer about the account.
//   GET /api/relay/token    {"may": true or false}: may this account use it?  No token is made
// The token is signed for that one relay: HMAC-SHA256(key, host of RELAY_URL + "\n" + "account.expiry").

import type { Ctx, ShareEnv } from "../../share/server.ts";
import { assetKey, MAX_AGE, ticket } from "../../linux/src/ticket.ts";

export interface RelayTokenEnv extends ShareEnv {
  /** base64 of the relay's HMAC key (32 bytes or more); a secret */
  RELAY_HMAC?: string;
  /** the email domain whose verified addresses may have a token, e.g. "example.com" (exactly that host, no subdomains) */
  RELAY_EMAIL_DOMAIN?: string;
  /** production's rule: the accounts that may have a token, a comma-separated secret */
  RELAY_ACCOUNTS?: string;
  /** production's relay, wss://host */
  RELAY_URL?: string;
  RELAY_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  LINUX_ORIGIN?: string;
  LINUX_ASSET_HMAC?: string;
}

const PATH = "/api/relay/token";
/** a token's life: 10 minutes (the relay's own ceiling is 15) */
export const TTL_S = MAX_AGE;
const ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/;

type Who = { id: string; session: string } | null;
export type SessionOf = (req: Request, env: RelayTokenEnv, ctx?: Ctx) => Promise<Who>;
export type EmailOf = (env: RelayTokenEnv, who: { id: string; session: string }) => Promise<string | null>;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** The verified email core keeps on a WorkOS session's identity, or null (no such session, identity or address). */
const verifiedEmail: EmailOf = async (env, who) => {
  if (!env.SHARE_DB) return null;
  const row = await env.SHARE_DB.prepare(
    "SELECT i.email FROM sessions s JOIN identities i ON i.identity_id = s.identity_id AND i.account_id = s.account_id WHERE s.token_hash = ?1 AND s.account_id = ?2 AND s.kind = 'workos'",
  ).bind(who.session, who.id).first<{ email: string | null }>();
  return typeof row?.email === "string" ? row.email : null;
};

/** Whether `email` is an address at exactly `domain`: one @, something before it, and after it exactly the domain
 * (case-insensitive). Exported for the tests. */
export function inDomain(email: string, domain: string): boolean {
  const e = email.trim().toLowerCase(), at = e.lastIndexOf("@");
  return at > 0 && e.indexOf("@") === at && e.slice(at + 1) === domain.trim().toLowerCase();
}

const no = (status: number, extra: Record<string, string> = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });

/** The token for `account` at `nowS`, signed with `key` (raw bytes), for the relay named `relay` (DEV's has no name). Exported for the tests. */
export async function mint(key: Uint8Array, account: string, nowS: number, relay = ""): Promise<{ token: string; expires: number }> {
  const expires = nowS + TTL_S;
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${relay && relay + "\n"}${account}.${expires}`)));
  const b64url = btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { token: `${account}.${expires}.${b64url}`, expires };
}

/** The relay's origin, as the page connects to it: in the token's answer, and in /linux/'s connect-src. */
export const RELAY = "wss://relay-dev.sagebrush.cloud";

/**
 * Who may use the relay: the account, or the status that refuses this request (401 not signed in; 403 no verified
 * address at the domain; 503 a malformed domain setting).
 */
export async function relayAccess(req: Request, env: RelayTokenEnv, ctx?: Ctx, deps: { sessionOf?: SessionOf; emailOf?: EmailOf } = {}): Promise<{ id: string } | 401 | 403 | 503> {
  const sessionOf = deps.sessionOf ?? ((await import("../../share/server.ts")).sessionOf as SessionOf);
  const who = await sessionOf(req, env, ctx);
  if (!who) return 401;
  const domain = (env.RELAY_EMAIL_DOMAIN ?? "").trim().toLowerCase();
  if (!DOMAIN.test(domain)) return 503;
  const email = await (deps.emailOf ?? verifiedEmail)(env, who);
  if (!email || !inDomain(email, domain) || !ACCOUNT.test(who.id)) return 403;
  return { id: who.id };
}

/**
 * The route, or null where it doesn't exist (another path, or the relay's two settings unset).
 * `deps.sessionOf` is core's, loaded on first use, and `deps.emailOf` reads core's D1; the tests pass their own.
 */
export async function handleRelayToken(req: Request, env: RelayTokenEnv, ctx?: Ctx, deps: { sessionOf?: SessionOf; emailOf?: EmailOf; nowS?: () => number } = {}): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== PATH) return null;
  if (!env.RELAY_HMAC || !env.RELAY_EMAIL_DOMAIN) return null;
  const origin = req.headers.get("origin");
  const linux = !!env.LINUX_ORIGIN && origin === env.LINUX_ORIGIN;
  const cors: Record<string, string> = linux ? {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    vary: "Origin",
  } : {};
  if (req.method === "OPTIONS") {
    return linux ? no(204, { ...cors, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600" }) : no(403);
  }
  // (GET, the Agents page's own: may this account use it? No token is made. A browser sends no Origin with it)
  if (req.method === "GET" && (origin === null || origin === url.origin)) {
    const from = req.headers.get("sec-fetch-site");
    if (from !== null && from !== "same-origin") return no(403);
    // (a setting that isn't right says nothing of the account: an error, and the page keeps the answer it had. Also one
    //  that only a token needs: a yes would offer what then gets a 503)
    if (!relayKey(env) || !(await passReady(env))) return no(503);
    const who = await relayAccess(req, env, ctx, deps);
    if (who === 503) return no(503);
    return Response.json({ may: typeof who !== "number" && who.id !== "proto" }, { headers: { "cache-control": "no-store" } });
  }
  if (req.method !== "POST") return no(405, { ...cors, allow: "POST" });
  if (!linux && origin !== url.origin) return no(403);
  const site = req.headers.get("sec-fetch-site");
  if (site !== null && site !== (linux ? "same-site" : "same-origin")) return no(403, cors);
  const passKey = linux ? await assetKey(env.LINUX_ASSET_HMAC) : null;
  if (linux && !passKey) return no(503, cors);
  const who = await relayAccess(req, env, ctx, deps);
  if (typeof who === "number") return no(who, cors);
  if (linux && who.id === "proto") return no(403, cors);
  const key = relayKey(env);
  if (!key) return no(503, cors);
  const nowS = deps.nowS?.() ?? Math.floor(Date.now() / 1000);
  const { token, expires } = await mint(key, who.id, nowS);
  const pass = passKey ? await ticket(passKey, "linux-pass-v1", who.id, expires) : undefined;
  return Response.json({ token, expires, relay: `${RELAY}/`, pass }, { headers: { "cache-control": "no-store", ...cors } });
}

// (the relay's host name, or null: exactly wss:// and a name the relay itself takes for RELAY_NAME, never a number)
const relayHost = (env: RelayTokenEnv): string | null => {
  const m = /^wss:\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)$/.exec(env.RELAY_URL ?? "");
  return m && m[1].length <= 253 ? m[1] : null;
};
// (one entry that is no account id, and the whole list is nobody: a list is right or it is off)
const listed = (env: RelayTokenEnv): Set<string> => {
  const all = (env.RELAY_ACCOUNTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return new Set(all.every((s) => ACCOUNT.test(s) && s !== "proto") ? all : []);
};
const relayKey = (env: RelayTokenEnv): Uint8Array | null => {
  try {
    const key = Uint8Array.from(atob((env.RELAY_HMAC ?? "").trim()), (c) => c.charCodeAt(0));
    return key.length >= 32 ? key : null;
  } catch {
    return null;
  }
};

/** Whether a page with a Linux origin can get its pass there: its key is right. (A site without that origin needs none.) */
const passReady = async (env: RelayTokenEnv) => (!env.LINUX_ORIGIN && !env.LINUX_ASSET_HMAC) || !!(await assetKey(env.LINUX_ASSET_HMAC));

/** Whether production's settings are all there, right or not. */
const set = (env: RelayTokenEnv) => /[^\s,]/.test(env.RELAY_ACCOUNTS ?? "") && !!env.RELAY_HMAC && !!env.RELAY_URL && !!env.RELAY_LIMIT;

type Deps = { sessionOf?: SessionOf; nowS?: () => number };

/** Production's /api/relay/token (above), or null for another path. */
export async function handleRelayAccounts(req: Request, env: RelayTokenEnv, ctx?: Ctx, deps: Deps = {}): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== PATH) return null;
  const origin = req.headers.get("origin");
  const linux = !!env.LINUX_ORIGIN && origin === env.LINUX_ORIGIN;
  const cors: Record<string, string> = linux ? { "access-control-allow-origin": origin!, "access-control-allow-credentials": "true", vary: "Origin" } : {};
  const say = (body: unknown) => Response.json(body, { headers: { "cache-control": "no-store", ...cors } });
  if (req.method === "OPTIONS") return linux ? no(204, { ...cors, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600" }) : no(403);
  if (req.method !== "GET" && req.method !== "POST") return no(405, { ...cors, allow: "GET, POST" });
  const get = req.method === "GET";
  // (a browser sends no Origin with a page's own GET; a token needs the exact Origin, always)
  if (!linux && origin !== url.origin && !(get && origin === null)) return no(403);
  const site = req.headers.get("sec-fetch-site");
  if (site !== null && site !== (linux ? "same-site" : "same-origin")) return no(403, cors);
  const accounts = listed(env), key = relayKey(env), host = relayHost(env);
  // (off: nobody is listed, or a setting is missing or malformed.  No account and no session is looked at.  A malformed one
  //  says nothing of who may: for GET it's an error, and the page keeps the answer it had)
  if (!accounts.size || !key || !host || typeof env.RELAY_LIMIT?.limit !== "function") return get && set(env) ? no(503, cors) : say(get ? { may: false } : { relay: null });
  if (get && !(await passReady(env))) return no(503, cors);
  const sessionOf = deps.sessionOf ?? ((await import("../../share/server.ts")).sessionOf as SessionOf);
  const who = await sessionOf(req, env, ctx);
  if (get) return say({ may: !!who && accounts.has(who.id) });
  if (!who) return no(401, cors);
  if (!accounts.has(who.id)) return no(403, cors);
  if (!(await env.RELAY_LIMIT.limit({ key: "relay:" + who.id })).success) return no(429, { ...cors, "retry-after": "60" });
  const passKey = linux ? await assetKey(env.LINUX_ASSET_HMAC) : null;
  if (linux && !passKey) return no(503, cors);
  const { token, expires } = await mint(key, who.id, deps.nowS?.() ?? Math.floor(Date.now() / 1000), host);
  const pass = passKey ? await ticket(passKey, "linux-pass-v1", who.id, expires) : undefined;
  return say({ token, expires, relay: `wss://${host}/`, pass });
}
