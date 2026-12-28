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
}

/** Actions on other people's accounts: a sign-in at most 5 minutes old, whatever the person chose. */
export const ADMIN_MAX_AGE_MS = 300_000;
/** How far ahead of this clock a sign-in time may be (the fleet's AUTH_SKEW_MS). */
export const FRESH_SKEW_MS = 300_000;

export const SENSITIVE: readonly SensitiveAction[] = Object.freeze([
  { id: "fleet.chain", methods: ["POST"], path: /^\/api\/fleet\/v1\/chain$/, example: "/api/fleet/v1/chain" },
  { id: "fleet.host_grant", methods: ["POST"], path: /^\/api\/fleet\/v1\/hosts\/[^/]+\/grants$/, example: "/api/fleet/v1/hosts/h1/grants" },
  { id: "fleet.pair_approve", methods: ["POST"], path: /^\/api\/fleet\/v1\/pairings\/approve$/, example: "/api/fleet/v1/pairings/approve" },
  { id: "e2e.volume_key_put", methods: ["PUT"], path: /^\/api\/sync\/v1\/e2e\/volume-key\/[^/]+$/, example: "/api/sync/v1/e2e/volume-key/v1" },
  { id: "e2e.cli_code", methods: ["POST"], path: /^\/api\/sync\/v1\/e2e\/enroll-cli$/, example: "/api/sync/v1/e2e/enroll-cli" },
  { id: "admin.grants", methods: "*", path: /^\/api\/admin\/grants(\/|$)/, example: "/api/admin/grants", max_age_ms: ADMIN_MAX_AGE_MS },
  { id: "admin.classes", methods: "*", path: /^\/api\/admin\/classes(\/|$)/, example: "/api/admin/classes", max_age_ms: ADMIN_MAX_AGE_MS },
  { id: "admin.lti", methods: ["POST"], path: /^\/admin\/lti(\/|$)/, example: "/admin/lti/codes", max_age_ms: ADMIN_MAX_AGE_MS },
]);

/** Beginning the key chain of the account's encrypted sync, or changing its devices or recovery code. Its path takes every
 * entry of the chain, and not every one needs a recent sign-in, so it isn't in SENSITIVE: the chain's store says which
 * entry does, once it has verified it (web/sync/e2e-chain.ts), and the route answers with this action's refusal. */
export const E2E_CHAIN_CHANGE: SensitiveAction = Object.freeze({ id: "e2e.chain_change", methods: ["POST"], path: /^\/api\/sync\/v1\/e2e\/chain$/, example: "/api/sync/v1/e2e/chain" });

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

/** The one refusal's body: the action refused, how old a sign-in may be when nothing longer was chosen, and where to
 * confirm it. */
export const freshRefusalBody = (a: SensitiveAction) =>
  ({ error: "fresh_auth_required", action: a.id, max_age_ms: a.max_age_ms ?? FRESH_DEFAULT_MS, reauth: "/auth/login?reauth=1" });
/** The one refusal: 401 fresh_auth_required. */
export const freshRefusal = (a: SensitiveAction): Response =>
  new Response(JSON.stringify(freshRefusalBody(a)), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** The gate: null when the request isn't a sensitive action or its session's grant covers it, else the refusal. */
export function requireFresh(method: string, pathname: string, s: FreshSession, now: number): Response | null {
  const a = sensitiveAction(method, pathname);
  return a === null || freshCovers(s, now, a.max_age_ms) ? null : freshRefusal(a);
}
