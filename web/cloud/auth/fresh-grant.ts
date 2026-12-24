// A session's fresh-auth grant (design: fresh-auth r1.2 §2, §3; durations ported from cocalc-ai
// src/packages/util/auth/fresh-auth-duration.ts at 33958add, without its free-form "<N>h"). A re-authentication asks
// for a duration; what it gets also depends on how the person signed in: only a passkey or Google sign-in may keep it
// past 15 minutes (WorkOS reports no second factor, so a password sign-in with an authenticator code is a "password"
// one: the Staging probe of Dec 12 2026). A signer session's grant also ends with the session (SIGNER_ABS_S, 8 hours).

/** the durations a re-authentication may ask for, and what each is */
export const FRESH_CHOICES = Object.freeze({ default: 15 * 60_000, "8h": 8 * 3600_000, "24h": 24 * 3600_000, "72h": 72 * 3600_000 });
export type FreshChoice = keyof typeof FRESH_CHOICES;
export const FRESH_DEFAULT_MS = FRESH_CHOICES.default;
export const FRESH_MAX_MS = FRESH_CHOICES["72h"];

/** The duration a `fresh` parameter asks for: none is the default; one of 8h, 24h or 72h is that; anything else, the
 * word "default" included, is undefined (refused). */
export function freshChoice(v: string | null): FreshChoice | undefined {
  if (v === null) return "default";
  return v !== "default" && Object.hasOwn(FRESH_CHOICES, v) ? (v as FreshChoice) : undefined;
}

/** How the person signed in, from WorkOS's authentication_method (unknown or missing: "other"). */
export type FreshFactor = "passkey" | "google" | "password" | "magic" | "sso" | "other";
export function factorOf(method: string | null | undefined): FreshFactor {
  switch (method) {
    case "Passkey": return "passkey";
    case "GoogleOAuth": return "google";
    case "Password": return "password";
    case "MagicAuth": return "magic";
    case "SSO": return "sso";
    default: return "other";
  }
}
/** the sign-ins strong enough for a grant past the default */
export const STRONG_FACTORS: ReadonlySet<FreshFactor> = new Set(["passkey", "google"]);

/** The grant (ms) a re-authentication gets: its choice with a strong sign-in, else the default. */
export function grantMs(choice: FreshChoice, factor: FreshFactor): number {
  return STRONG_FACTORS.has(factor) ? FRESH_CHOICES[choice] : FRESH_DEFAULT_MS;
}

/** A browser's name for the active-grants list, from its user agent: "Firefox on Linux". A grant keeps this name, never the
 * user agent itself (sessions.fresh_ua). */
export function browserOf(ua: string | null): string {
  if (!ua) return "";
  const b = /\bEdg(A|iOS)?\//.test(ua) ? "Edge" : /\b(OPR|OPT)\//.test(ua) ? "Opera" : /\bSamsungBrowser\//.test(ua) ? "Samsung Internet" : /\b(Firefox|FxiOS)\//.test(ua) ? "Firefox"
    : /\b(Chrome|CriOS)\//.test(ua) ? "Chrome" : /\bSafari\//.test(ua) ? "Safari" : "A browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}
