// The signer origin's part of the share API (signer-session-gate-d1.md §2, §3, §7 G1-G8, §8 H1-H2, §9 H3-H4): every
// piece of share code that is the signer's own, in one file, so that widening what the signer context accepts, or
// loosening what the public path refuses, is a change here. server.ts keeps the session store, the WorkOS sign-in and
// the HMAC'd state, and calls in at a few thin points; the site's SignerGate (web/cloud/keys/signer-gate.ts) is the one
// place a SignerContext is made.
//
//   - the cookies: __Host-sb_signer (the signer session, G6) and __Host-sb_signer_oauth (its sign-in state, G7);
//   - the kind sets the one session lookup (server.ts readSession) requires: SIGNER_KINDS, 'signer' alone, and
//     PUBLIC_KINDS, the deployment's own kinds and never 'signer' (G1, G6);
//   - a signer session's lifetimes: an hour idle, 8 hours at most;
//   - the sign-in's two contexts (H2): each one's kind, origin, redirect_uri, state cookie and return location, all from
//     the configured origin, never the request's URL or Host (G4), and the callback's check that a state is its own;
//   - the signer's /auth routes (login, callback, sign-out) and the Origin check every signer POST passes first (G3).
import { readSession, returnPath, type Ctx, type SessionRow, type ShareEnv } from "./server.ts";
import { publicSignedWrite } from "../keys/allow.ts";

/**
 * The signer origin's context: a request the site's SignerGate entrypoint serves (web/cloud/keys/signer-gate.ts,
 * exported by web/cloud/site/src/index.ts), which only the keys Worker's service binding reaches. SignerGate's fetch is
 * the only place one is made, from its own SIGNER_ORIGIN binding; it is passed down as an argument, never read from a
 * header, a URL or anything else a request carries, and the public fetch has none. It only narrows (G1): under it a
 * session is a 'signer' one read from SIGNER, and nothing else counts.
 */
export interface SignerContext { readonly signer: true; readonly origin: string }

/**
 * The contexts mintSignerContext made, and no others: membership here, not any field, is what makes a SignerContext.
 * Module-private, so nothing outside this file can add to it; an object with the same fields made anywhere else (by a
 * literal, an assignment, a class, JSON.parse, a copy of a minted one's fields) is no signer context, and every
 * consumer treats it as the public path.
 */
const MINTED = new WeakSet<object>();
/** A signer context for `origin`, frozen and recorded. Called only by SignerGate's fetch (web/cloud/keys/signer-gate.ts;
 * web/cloud/keys/test-signer-gate-census.mjs holds that). */
export function mintSignerContext(origin: string): SignerContext {
  const c: SignerContext = Object.freeze({ signer: true, origin });
  MINTED.add(c);
  return c;
}
/** Whether `x` is a context mintSignerContext made. */
export function isSignerContext(x: unknown): x is SignerContext {
  return typeof x === "object" && x !== null && MINTED.has(x);
}
/** `x` if it is a minted signer context, else undefined (the public path): what every consumer keys its decisions off. */
export const signerOf = (x: unknown): SignerContext | undefined => (isSignerContext(x) ? x : undefined);

/** The signer origin's session cookie (G6, H4): a cookie jar of its own, never the app's __Host-sb_session. */
export const SIGNER = "__Host-sb_signer";
/** The signer origin's sign-in state cookie (G7): the app's __Host-sb_oauth, under its own name. */
export const SIGNER_OAUTH = "__Host-sb_signer_oauth";
/** The HMAC label of the signer's sign-in state (the app's is "workos-oauth"). */
export const SIGNER_STATE_LABEL = "workos-signer-oauth";
/** The signer session's kind, in the sessions table beside the app's. */
export const SIGNER_KIND = "signer";
/** A signer session's idle limit and its absolute end (seconds; d1 §2, fleet-signer-origin-auth-input.md §A): at most
 * an hour unused, and 8 hours whatever happens. */
export const SIGNER_IDLE_S = 3600, SIGNER_ABS_S = 8 * 3600;

/**
 * Which sessions a lookup accepts (B2): server.ts's readSession, the one function that reads the sessions table for
 * authentication, takes one of these two, required (web/cloud/keys/test-session-lookup-census.mjs). By identity: any other
 * object accepts nothing.
 */
export interface KindSet { readonly context: "signer" | "public" }
/** The signer context's: kind 'signer' alone. */
export const SIGNER_KINDS: KindSet = Object.freeze({ context: "signer" });
/** The public path's: the deployment's own mode's kinds (server.ts), and never 'signer'. */
export const PUBLIC_KINDS: KindSet = Object.freeze({ context: "public" });

/**
 * The SQL condition a lookup adds for `set` (s: the session row, a: its account; ?2: now, as every lookup binds it).
 * SIGNER_KINDS: a 'signer' row, made only by a WorkOS sign-in at the signer origin, so counted only in WorkOS mode, and
 * only whole: its fixed idle limit, its last use, and an absolute end no later than SIGNER_ABS_S after it was made, so
 * its expires is its idle check (as for 'local'). PUBLIC_KINDS: `publicKinds`, the mode's own lists, with 'signer'
 * refused here as well, whatever those lists say. Anything else: no session at all.
 */
export function kindsSql(set: KindSet, mode: { workos: boolean; publicKinds: () => string }): string {
  if (set === SIGNER_KINDS)
    return mode.workos ? ` AND s.kind = '${SIGNER_KIND}' AND s.idle_s = ${SIGNER_IDLE_S} AND s.last_used IS NOT NULL AND s.last_used <= ?2 AND s.abs_expires IS NOT NULL AND s.abs_expires <= s.created + ${SIGNER_ABS_S} AND s.expires <= s.abs_expires AND s.expires <= s.last_used + s.idle_s AND a.disabled IS NULL AND s.abs_expires > ?2` : " AND 0";
  if (set === PUBLIC_KINDS) return `${mode.publicKinds()} AND s.kind != '${SIGNER_KIND}'`;
  return " AND 0";
}

/**
 * The session a token names, as the context it comes in accepts it: under SignerGate's context (the only place one is
 * made), SIGNER_KINDS; anywhere else, PUBLIC_KINDS. The only place outside this file and web/cloud/keys that can reach
 * SIGNER_KINDS, and only with a SignerContext (web/cloud/keys/test-session-lookup-census.mjs: nothing else may name it).
 */
export function readSessionFor(env: ShareEnv, hash: string, signer: SignerContext | undefined): Promise<SessionRow | null> {
  return isSignerContext(signer) ? readSession(env, hash, SIGNER_KINDS) : readSession(env, hash, PUBLIC_KINDS);
}

/** A statement's condition that it touches only signer rows, under the signer context (its sign-out, and a new signer
 * sign-in replacing the session it held); nothing on the public path. */
export const signerRowsOnly = (signer?: SignerContext) => (isSignerContext(signer) ? ` AND kind = '${SIGNER_KIND}'` : "");

/** Every value the request's Cookie header gives `name`, in order. */
export function cookieValues(req: Request, name: string): string[] {
  const out: string[] = [];
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) out.push(part.slice(i + 1).trim());
  }
  return out;
}
/** The signer session's token: SIGNER only, and none when the request carries it twice (S2: a second cookie of the
 * name, however it got there, is never chosen between). */
export function signerToken(req: Request): string | undefined {
  const v = cookieValues(req, SIGNER);
  return v.length === 1 ? v[0] : undefined;
}
/** The signer session's cookie: __Host- (Secure, Path=/, no Domain), HttpOnly, SameSite=Strict (no cross-site request
 * carries it; the Origin check, G3, is the boundary still, since keys-dev and dev are the same site). */
export const signerCookie = (value: string, maxAge: number) => `${SIGNER}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;

/**
 * A sign-in's context (H2): the app's, at AUTH_ORIGIN, or the signer origin's, at SIGNER_ORIGIN. Its signed state names
 * `kind` and the exact `redirectUri` sent to WorkOS, and its callback accepts only a state of its own (stateFits).
 * Every origin and location here is the configured one, never the request's URL, Host or X-Forwarded-Host (G4).
 */
export interface SignIn {
  readonly kind: "app" | "signer";
  readonly origin: string;
  readonly redirectUri: string;
  /** the state cookie's name (both __Host-, Lax: it must come back on WorkOS's redirect, a cross-site navigation) */
  readonly stateCookie: string;
  /** the HMAC label the state is signed under: each context its own (domain separation, beside the kind and
   * redirect_uri check), so a state signed for one never verifies in the other */
  readonly stateLabel: string;
  /** whether the sign-in asks WorkOS for a fresh one (max_age=0): the app's when asked; the signer's always (d1 §2) */
  reauth(asked: boolean): boolean;
  /** whether it shows WorkOS's sign-up screen: the app's when asked; the signer's never */
  signUp(asked: boolean): boolean;
  /** the return path a login stores, and a callback checks again */
  returnTo(p: string | null): string;
  /** the callback's Location for that path */
  location(ret: string): string;
  /** the state cookie's value as the callback reads it: the app's as before (its last); the signer's only if it came
   * exactly once (S2) */
  state(req: Request): string | undefined;
}
/** The sign-in for a context: the app's (`app`: AUTH_ORIGIN and its state cookie, as server.ts has them), or the
 * signer's under its context. */
export function signInOf(app: { origin: string; stateCookie: string }, signer?: SignerContext): SignIn {
  if (!isSignerContext(signer)) {
    return {
      kind: "app", origin: app.origin, redirectUri: `${app.origin}/auth/callback`, stateCookie: app.stateCookie, stateLabel: "workos-oauth",
      reauth: (asked) => asked, signUp: (asked) => asked, returnTo: (p) => returnPath(p, app.origin), location: (ret) => ret,
      state: (req) => cookieValues(req, app.stateCookie).at(-1),
    };
  }
  const origin = signer.origin;
  return {
    kind: "signer", origin, redirectUri: `${origin}/auth/callback`, stateCookie: SIGNER_OAUTH, stateLabel: SIGNER_STATE_LABEL,
    reauth: () => true, signUp: () => false, returnTo: (p) => signerReturn(p, origin), location: (ret) => origin + ret,
    state: (req) => {
      const v = cookieValues(req, SIGNER_OAUTH);
      return v.length === 1 ? v[0] : undefined;
    },
  };
}
/** H2: whether a verified state is this context's own: its kind, and the exact redirect_uri it was sent with. */
export const stateFits = (st: { kind?: unknown; redirect_uri?: unknown }, si: SignIn) => st.kind === si.kind && st.redirect_uri === si.redirectUri;

/**
 * Where a sign-in at the signer origin returns to: returnPath against SIGNER_ORIGIN, then only a plain path (segments of
 * letters, digits and - . _ ~, none starting with a dot; no query, fragment or percent-escape), anything else "/". The
 * signer's pages are few and need no more, and an escape a page might decode into // or a backslash is never kept.
 */
export function signerReturn(p: string | null, origin: string): string {
  const r = returnPath(p, origin);
  return /^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*\/?$/.test(r) ? r : "/";
}

/** G4: the request is at SIGNER_ORIGIN, as SignerGate rebuilds every request it serves: under the signer context, the
 * handlers serve nothing for another origin, so no request's own URL or Host can stand in for the configured origin. */
export const atSignerOrigin = (req: Request, signer: SignerContext) => isSignerContext(signer) && new URL(req.url).origin === signer.origin;

/** G3: a signer POST's Origin is SIGNER_ORIGIN exactly (a missing one is refused), and the browser says same-origin. */
export const signerOriginOk = (req: Request, signer: SignerContext) => isSignerContext(signer) && req.headers.get("origin") === signer.origin && req.headers.get("sec-fetch-site") === "same-origin";

/** What the signer's /auth routes need of server.ts: WorkOS's sign-in and callback, and the session store's sign-out. */
export interface SignerAuthDeps {
  /** sign-in is on here: the session database is bound and the mode is WorkOS's */
  on: boolean;
  login(req: Request, signer: SignerContext): Promise<Response>;
  callback(req: Request, ctx: Ctx, signer: SignerContext): Promise<Response>;
  /** end the session the token names (only a signer row: signerRowsOnly) */
  signOut(ctx: Ctx, token: string | undefined, signer: SignerContext): Promise<void>;
  /** a JSON error answer, as server.ts writes them */
  err(status: number, error: string): Response;
  /** a JSON answer with headers */
  json(v: unknown, status: number, headers: Record<string, string>): Response;
}

/**
 * The signer origin's /auth routes, under its context only: its sign-in (always a fresh one), the callback that makes
 * its 'signer' session, and its sign-out, nothing else. SignerGate has already matched the route against the shared
 * table (web/cloud/keys/allow.ts) and, for the sign-out, checked its Origin (G3); the check is made again here, so no
 * caller that skipped it can end a session.
 */
export async function signerAuth(req: Request, ctx: Ctx, signer: SignerContext, d: SignerAuthDeps): Promise<Response> {
  if (!d.on || !isSignerContext(signer) || !atSignerOrigin(req, signer)) return d.err(404, "not found");
  const p = new URL(req.url).pathname, m = req.method;
  if (p === "/auth/login" && m === "GET") return d.login(req, signer);
  if (p === "/auth/callback" && m === "GET") return d.callback(req, ctx, signer);
  if (p === "/auth/logout" && m === "POST") {
    if (!signerOriginOk(req, signer)) return d.err(403, "origin");
    // (S2: two cookies of SIGNER's name are refused, and neither is ended)
    const t = cookieValues(req, SIGNER);
    if (t.length > 1) return d.err(400, "two signer cookies");
    await d.signOut(ctx, t[0], signer);
    return d.json({ ok: true }, 200, { "set-cookie": signerCookie("", 0) });
  }
  return d.err(404, "not found");
}

/**
 * The public site's refusal of the signed fleet writes (d1 §3), the table's own signedWrite entries
 * (web/cloud/keys/allow.ts publicSignedWrite): 403 signer_required, or null for any other request. The site's public
 * fetch (web/cloud/site/src/index.ts) asks this first, before any body, session, rate limit or handler is read, so the
 * refusal stands even if the fleet's own gate (person.ts, pairing.ts: the second line) were opened. SignerGate's fetch
 * never asks it.
 */
export function publicSignedWriteRefusal(req: Request): Response | null {
  if (!publicSignedWrite(req.method, new URL(req.url))) return null;
  return new Response(JSON.stringify({ error: "signer_required" }), { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/**
 * The signer callback's answer for a person with no account here yet (a signer sign-in makes neither an account nor a
 * session): a plain page, no script, telling them to sign up on the app first, linking `appOrigin`, the configured
 * AUTH_ORIGIN, never anything the request carried; and the spent state cookie cleared (`clear`).
 */
export function signerNoAccount(appOrigin: string, clear: string): Response {
  const app = html(new URL(appOrigin).origin + "/");
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign up first</title></head><body><h1>Sign up first</h1><p>There is no Sagebrush account for this sign-in yet. Sign up on <a href="${app}">${app}</a> first, then come back here to sign in.</p></body></html>`;
  return new Response(body, { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "set-cookie": clear } });
}
