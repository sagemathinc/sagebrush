// The sensitive actions, and the one check of them (design: fresh-auth r1.2 §4). An action listed in SENSITIVE needs a
// session whose person confirmed their sign-in recently: within the session's own grant (sessions.fresh_until,
// fresh-grant.ts), and for an action with a max_age_ms also that recently, whatever the grant.
//
// Every router that serves one calls requireFresh for EVERY request, once its session is known and before anything is
// read or written for it, so adding an action here is all it takes to protect it, and a refused request did nothing (a
// client may confirm the sign-in and send it again). test-sensitive.mjs reads every route path in web/cloud and fails on
// one that looks sensitive and is in neither list.
import { FRESH_DEFAULT_MS, FRESH_MAX_MS } from "./fresh-grant.ts";

export interface SensitiveAction {
  readonly id: string;
  /** the methods it covers; "*" is every method, reads included */
  readonly methods: readonly string[] | "*";
  /** the paths it covers: at least every path its handler takes */
  readonly path: RegExp;
  /** a path it covers, for the tests, which take every action in turn */
  readonly example: string;
  /** the sign-in is at most this old (ms), however long the session's grant is */
  readonly max_age_ms?: number;
  /** the request must name the account its page showed (ACCOUNT_HEADER); without this, a name is checked when sent */
  readonly names_account?: true;
}

/** The account a page showed when the person chose the action (web/auth-client/request.ts sends it): confirming a sign-in
 * may switch accounts, and the action is then the other account's to refuse, not to carry out. */
export const ACCOUNT_HEADER = "x-sagebrush-account";

/** Actions on other people's accounts: a sign-in at most 5 minutes old, whatever the person chose. */
export const ADMIN_MAX_AGE_MS = 300_000;
/** How far ahead of this clock a sign-in time may be (the fleet's AUTH_SKEW_MS). */
export const FRESH_SKEW_MS = 300_000;

export const SENSITIVE: readonly SensitiveAction[] = Object.freeze([
  { id: "fleet.chain", methods: ["POST"], path: /^\/api\/fleet\/v1\/chain$/, example: "/api/fleet/v1/chain" },
  { id: "fleet.host_grant", methods: ["POST"], path: /^\/api\/fleet\/v1\/hosts\/[^/]+\/grants$/, example: "/api/fleet/v1/hosts/h1/grants" },
  { id: "fleet.pair_approve", methods: ["POST"], path: /^\/api\/fleet\/v1\/pairings\/approve$/, example: "/api/fleet/v1/pairings/approve" },
  { id: "e2e.volume_key_put", methods: ["PUT"], path: /^\/api\/sync\/v1\/e2e\/volume-key\/[^/]+$/, example: "/api/sync/v1/e2e/volume-key/v1" },
  { id: "sync.delete", methods: ["POST"], path: /^\/api\/sync\/v1\/delete$/, example: "/api/sync/v1/delete", names_account: true },
  { id: "sync.grant_make", methods: ["POST"], path: /^\/api\/sync\/v1\/grants$/, example: "/api/sync/v1/grants", names_account: true },
  // (a new token for a grant; revoking one only takes access away, and never waits for a sign-in)
  { id: "sync.grant_rotate", methods: ["POST"], path: /^\/api\/sync\/v1\/grants\/[^/]+\/rotate$/, example: "/api/sync/v1/grants/abcdefghijkl/rotate", names_account: true },
  { id: "share.delete_everything", methods: ["POST"], path: /^\/api\/share\/delete-everything$/, example: "/api/share/delete-everything", names_account: true },
  { id: "admin.grants", methods: "*", path: /^\/api\/admin\/grants(\/|$)/, example: "/api/admin/grants", max_age_ms: ADMIN_MAX_AGE_MS },
  { id: "admin.classes", methods: "*", path: /^\/api\/admin\/classes(\/|$)/, example: "/api/admin/classes", max_age_ms: ADMIN_MAX_AGE_MS },
  { id: "admin.lti", methods: ["POST"], path: /^\/admin\/lti(\/|$)/, example: "/admin/lti/codes", max_age_ms: ADMIN_MAX_AGE_MS },
]);

/** Adding a device to the account's encrypted sync. Its path takes every entry of the key chain, and only an add needs a
 * recent sign-in (removing a lost device never waits for one), so it isn't in SENSITIVE: the chain's store says which
 * entry is an add, once it has verified it (web/sync/e2e-chain.ts), and the route answers with this action's refusal. */
export const E2E_DEVICE_ADD: SensitiveAction = Object.freeze({ id: "e2e.device_add", methods: ["POST"], path: /^\/api\/sync\/v1\/e2e\/chain$/, example: "/api/sync/v1/e2e/chain" });

/** The sensitive action a request is, or null. */
export const sensitiveAction = (method: string, pathname: string): SensitiveAction | null =>
  SENSITIVE.find((a) => (a.methods === "*" || a.methods.includes(method)) && a.path.test(pathname)) ?? null;

/** A session's confirmed sign-in: when (sessions.reauth_ms) and until when it counts (sessions.fresh_until), in ms. */
export interface FreshSession { readonly reauthMs: number | null; readonly freshUntil?: number | null }

/**
 * Whether the session's grant covers `now`: it has a confirmed sign-in, not more than the skew ahead, and a grant from
 * it that hasn't ended and is at most FRESH_MAX_MS long; and the sign-in is at most `maxAgeMs` old. No grant
 * (fresh_until NULL: a sign-in from before grants, or one ended) covers nothing.
 */
export function freshCovers(s: FreshSession, now: number, maxAgeMs = FRESH_MAX_MS): boolean {
  const { reauthMs, freshUntil } = s;
  if (reauthMs === null || !Number.isSafeInteger(reauthMs) || freshUntil === null || freshUntil === undefined || !Number.isSafeInteger(freshUntil)) return false;
  return freshUntil <= reauthMs + FRESH_MAX_MS && now <= freshUntil && now - reauthMs <= maxAgeMs && reauthMs <= now + FRESH_SKEW_MS;
}

/** The one refusal's body: the action refused, how old a sign-in may be when nothing longer was chosen, whether that is
 * the action's own limit (whatever was chosen) or only the default, and where to confirm it. */
export const freshRefusalBody = (a: SensitiveAction) =>
  ({ error: "fresh_auth_required", action: a.id, max_age_ms: a.max_age_ms ?? FRESH_DEFAULT_MS, own_limit: a.max_age_ms !== undefined, reauth: "/auth/login?reauth=1" });
/** The one refusal: 401 fresh_auth_required. */
export const freshRefusal = (a: SensitiveAction): Response =>
  refuse(401, freshRefusalBody(a));

const refuse = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** What a request is judged by: its method, and the account it names. */
export interface Asked { readonly method: string; readonly headers: { get(name: string): string | null } }
/** The request's session: its confirmed sign-in, and every name a page may know its account by (its id; its hash). */
export interface GateSession extends FreshSession { readonly accounts: readonly string[] }

/** One action's judgement: the account first, so that no page asks somebody to confirm for another's action, then the
 * sign-in. Null when both hold. */
export function judge(a: SensitiveAction, req: Asked, s: GateSession, now: number): Response | null {
  const named = req.headers.get(ACCOUNT_HEADER);
  if (named === null) {
    // (a page from before this check, still open)
    if (a.names_account) return refuse(400, { error: "account_required", message: "This page is out of date: reload it, then try again. Nothing was changed." });
  } else if (!s.accounts.includes(named)) return refuse(409, { error: "account_mismatch", message: "This page was for another account than the one signed in now. Nothing was changed." });
  return freshCovers(s, now, a.max_age_ms) ? null : freshRefusal(a);
}

/** The gate: null when the request isn't a sensitive action or passes its judgement, else the refusal. */
export function requireFresh(req: Asked, pathname: string, s: GateSession, now: number): Response | null {
  const a = sensitiveAction(req.method, pathname);
  return a === null ? null : judge(a, req, s, now);
}
