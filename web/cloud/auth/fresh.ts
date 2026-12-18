// Fresh authentication: a sensitive action needs a sign-in confirmed recently (design: fresh-auth r1.2 §2, §4). For now
// one fixed window, the fleet's (web/cloud/fleet/writers.ts AUTH_MAX_AGE_MS, AUTH_SKEW_MS); fresh-auth PR 1 moves each
// caller into the one SENSITIVE registry and makes the window the session's own. A refusal is always this one shape.

/** how long a confirmed sign-in counts as fresh, and the clock skew allowed ahead */
export const FRESH_MS = 15 * 60_000;
export const FRESH_SKEW_MS = 5 * 60_000;

/** Whether a session's last confirmed sign-in (`reauthMs`, D1's clock in ms; null: never confirmed) is fresh at `now`. */
export function freshCovers(reauthMs: number | null, now = Date.now()): boolean {
  return reauthMs !== null && Number.isFinite(reauthMs) && now - reauthMs <= FRESH_MS && reauthMs <= now + FRESH_SKEW_MS;
}

/** The one refusal: 401, with how fresh a sign-in must be and where to confirm it. */
export function freshRefusal(): Response {
  return new Response(JSON.stringify({ error: "fresh_auth_required", max_age_ms: FRESH_MS, reauth: "/auth/login?reauth=1" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
