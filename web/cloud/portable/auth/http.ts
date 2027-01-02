// The built-in sign-in's routes on a self-hosted site, ahead of sync and sharing (web/cloud/portable/sync-server.ts):
//   GET  /auth/login, POST /auth/login             sign in (a forced change first, when the account must change); with
//                                                  ?return=PATH (a path on this site: safeReturn), back to it after
//   GET  /auth/signup, POST                        make an account (only where the site has sign-up on: its config's
//                                                  `signup`, off by default); signed in with it at once
//   GET  /auth/change-password, POST               the forced change (only a pending session reaches it)
//   GET  /auth/password, POST                      a signed-in account changes its own password; every session of it ends
//   POST /auth/logout                              with a pending cookie: answered here; otherwise core's, unchanged
//   GET  /site-admin/accounts, POST                the admin's page: create, reset, disable, enable, promote, demote,
//                                                  set-limit (each change with the admin's own password, and
//                                                  re-checked inside its own transaction)
// Every other /auth/ path is 404 (/auth/signup too, with sign-up off): no /auth/dev, no CoCalc or WorkOS route.  A request
// carrying a live pending cookie reaches nothing but change-password and logout (no API, no socket), whatever else
// it carries: a navigation is sent to the change, anything else (a page's API call) is a 401, as signed out.  HTML pages are self-contained (no scripts; one hashed style), no-store, under a CSP; redirects are
// no-store; the bare 403 and 404 answers carry neither.  Pages and redirects are Referrer-Policy "same-origin": no
// referrer leaves the site, and the site's own forms still send their Origin ("no-referrer" makes a browser send
// `Origin: null` on a form POST, which the same-origin rule below refuses: test/auth-browser.ts).
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { canonEmail } from "./email.ts";
import { makeOtp, makeVerifier, normalizeOtp, PASSWORD_MAX_BYTES, passwordProblem, verify } from "./password.ts";
import { admitSignup, blocked, fail, succeeded, type Gate } from "./limits.ts";
import { readBounded } from "./body.ts";
import { byEmail, byId, commitForcedChange, deletePending, insertAccount, issuePending, issueSession, livePending, liveSession, nowS, signUp, touchSession, PENDING, PENDING_S, SESSION, SESSION_ABS_S } from "./store.ts";
import { change, CONFIRM, enable, finish, lock, mayChange, OpRefused, promote, setLimit, type Actor, type OpKind, type Revoke } from "./machine.ts";

export interface AuthDeps {
  db: Database;
  /** ends a session's sync sockets, durably (the sync account object's revoke) */
  revoke: Revoke;
  /** the site's public origin: every state change must come from it */
  origin: string;
  /** the request's source address (the socket's peer, or a trusted proxy's header) */
  addr(req: Request): string;
  /** the scrypt gate: the process's one (password.ts) unless a test passes its own */
  gate?: Gate;
  /** sign-up is on: whoever can reach the site can make a user account (never an admin's).  The site has no mail, so an
   * address is a name to sign in with, not proof of who holds it. */
  signup?: boolean;
  /** the routes after this one (sync, then sharing): a sign-out with both cookies goes through core's, then clears the
   * pending cookie too */
  next(req: Request): Promise<Response>;
}

/** A form's size at most: three passwords (the current one, the new one, the new one again) with every byte
 * percent-encoded, and 5,120 bytes for the rest (a return, an email, a name) */
const BODY_MAX = 5120 + 3 * 3 * PASSWORD_MAX_BYTES;
/** A kept return's form-encoded size at most: the other fields take the rest of BODY_MAX */
export const RETURN_MAX = 1024;
// (a sign-in page's two ways on, its own button and the link to the other page, are both full width: the link is a
// button's size and shape, so a person with no account sees where to go)
const STYLE = ":root{color-scheme:light dark}*{box-sizing:border-box}body{font:16px system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}label{display:block;margin:.8rem 0 .2rem}input,select{width:100%;padding:.4rem;font:inherit}button{margin-top:1rem;padding:.5rem 1rem;font:inherit}.e{color:#b00}.otp{font:1.3rem monospace;background:#eee;padding:.5rem}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:.3rem;text-align:left}.go,.alt a{display:block;width:100%;padding:.65rem 1rem;border:1px solid #2f6b3f;border-radius:.4rem;font:inherit;font-weight:600;text-align:center}.go{background:#2f6b3f;color:#fff;cursor:pointer}.alt{margin-top:2rem;padding-top:.5rem;border-top:1px solid #8886;text-align:center}.alt a{color:#2f6b3f;text-decoration:none}.alt a:hover{text-decoration:underline}.go:focus-visible,.alt a:focus-visible{outline:3px solid #1a73e8;outline-offset:2px}@media(prefers-color-scheme:dark){.e{color:#ff8a80}.otp{background:#333}td,th{border-color:#444}.alt a{color:#9fd3ab;border-color:#9fd3ab}.go:focus-visible,.alt a:focus-visible{outline-color:#8ab4f8}}";
const CSP = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const page = (title: string, body: string, status = 200, cookies: string[] = []) => {
  const h = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "same-origin", "content-security-policy": CSP, "x-content-type-options": "nosniff" });
  for (const c of cookies) h.append("set-cookie", c);
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>${STYLE}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`, { status, headers: h });
};
const go = (to: string, cookies: string[] = []) => {
  const h = new Headers({ location: to, "cache-control": "no-store", "referrer-policy": "same-origin" });
  for (const c of cookies) h.append("set-cookie", c);
  return new Response(null, { status: 303, headers: h });
};
const cookie = (name: string, value: string, maxAge: number, strict = false) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${strict ? "Strict" : "Lax"}; Max-Age=${maxAge}`;
export function cookiesOf(req: Request): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) m.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return m;
}
/** A form's fields, its body read to at most BODY_MAX bytes (auth/body.ts); null if larger or not a form */
async function form(req: Request): Promise<URLSearchParams | null> {
  if (!/^application\/x-www-form-urlencoded\b/.test(req.headers.get("content-type") ?? "")) return null;
  const buf = await readBounded(req, BODY_MAX);
  return buf ? new URLSearchParams(new TextDecoder().decode(buf)) : null;
}

/**
 * The page to come back to after signing in (`return`, from a page's Sign in link): a path on this site only, never
 * another site's (no scheme or host, no "//", no backslash, no control character, at most 2,048 UTF-16 code units),
 * and never a sign-in page itself; judged both as given and as normalized (dot segments resolved), with no encoded
 * slash or backslash left in it, and at most RETURN_MAX bytes once form-encoded.  Anything else is dropped: the
 * sign-in then ends on the home page.
 */
export function safeReturn(v: string | null | undefined): string | null {
  if (!v || v.length > 2048 || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return null;
  let u: URL;
  try {
    u = new URL(v, "http://site.invalid");
  } catch {
    return null;
  }
  if (u.origin !== "http://site.invalid") return null;
  // (judged again as normalized: dot segments can turn "/a/..//host/x" into "//host/x", a path no longer, which a
  // browser reads as another site)
  // Leave out notebook cells and connection links, as the other sites do. Keep ordinary anchors such as Fleet's #submit.
  const out = u.pathname + u.search + (/[zc]=[\w-]|[#&](?:outside|code|pair|k)=/.test(u.hash) ? "" : u.hash);
  if (!out.startsWith("/") || out.startsWith("//") || out.includes("\\") || /%2f|%5c/i.test(u.pathname) || u.pathname.startsWith("/auth/")) return null;
  if (new URL(out, "http://site.invalid").origin !== "http://site.invalid") return null;
  // (form-encoded, at most RETURN_MAX bytes: with every other field at its longest it still fits a form's BODY_MAX)
  if (encodeURIComponent(out).length > RETURN_MAX) return null;
  return out;
}
const keep = (ret: string | null) => (ret ? `<input type="hidden" name="return" value="${esc(ret)}">` : "");
const withReturn = (path: string, ret: string | null) => (ret ? `${path}?return=${encodeURIComponent(ret)}` : path);

const loginPage = (signup: boolean, msg = "", ret: string | null = null) => page("Sign in", `${msg ? `<p class="e">${esc(msg)}</p>` : ""}<form method="post" action="/auth/login">${keep(ret)}<label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password (or one-time password)<input name="password" type="password" autocomplete="current-password" required></label><button class="go">Sign in</button></form>${signup ? `<div class="alt"><p>New here?</p><a href="${esc(withReturn("/auth/signup", ret))}">Create an account</a></div>` : ""}`);
/** Sign-up's form; the name and the address typed are kept over a refusal, the passwords never */
const SIGNUP = (msg = "", ret: string | null = null, was: { name: string; email: string } = { name: "", email: "" }) => page("Create an account", `${msg ? `<p class="e">${esc(msg)}</p>` : ""}<form method="post" action="/auth/signup">${keep(ret)}<label>Name<input name="name" autocomplete="name" maxlength="100" value="${esc(was.name)}"></label><label>Email<input name="email" type="email" autocomplete="username" required value="${esc(was.email)}"></label><label>Password (at least 15 characters)<input name="password" type="password" autocomplete="new-password" required></label><label>The same password again<input name="confirm" type="password" autocomplete="new-password" required></label><button class="go">Create account</button></form><div class="alt"><p>Have an account already?</p><a href="${esc(withReturn("/auth/login", ret))}">Sign in</a></div>`);
/** The name an account shows: one line of text, at most 100 characters; null for anything else */
const nameOf = (v: string): string | null => {
  const s = v.trim();
  return s.length <= 100 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(s) ? s : null;
};
const CHANGE = (msg = "", ret: string | null = null) => page("Choose your password", `${msg ? `<p class="e">${esc(msg)}</p>` : ""}<p>At least 15 characters.</p><form method="post" action="/auth/change-password">${keep(ret)}<label>New password<input name="password" type="password" autocomplete="new-password" required></label><label>Again<input name="confirm" type="password" autocomplete="new-password" required></label><button>Save and sign in</button></form><form method="post" action="/auth/logout"><button>Cancel</button></form>`);
/** A signed-in account's own change, with the password it has now */
const PASSWORD = (msg = "", status = 200) => page("Change your password", `${msg ? `<p class="e">${esc(msg)}</p>` : ""}<p>This signs you out in every browser, this one too. Then sign in with the new password.</p><p>It doesn't lock a browser out of your computers. If you lost a device, remove its browser at each computer too: on the Agents page, in that computer's window, under Details.</p><form method="post" action="/auth/password"><label>The password you have now<input name="current" type="password" autocomplete="current-password" required></label><label>New password (at least 15 characters)<input name="password" type="password" autocomplete="new-password" required></label><label>The new password again<input name="confirm" type="password" autocomplete="new-password" required></label><button>Change it</button></form>`, status);
const WRONG = "That email and password don't match an account here.";

export async function handleAuth(req: Request, deps: AuthDeps): Promise<Response | null> {
  const url = new URL(req.url);
  const p = url.pathname, m = req.method, db = deps.db;
  const gate = deps.gate;
  const LOGIN = (msg = "", ret: string | null = null) => loginPage(!!deps.signup, msg, ret);
  const jar = cookiesOf(req);
  const pending = livePending(db, jar.get(PENDING));
  const sameOrigin = req.headers.get("origin") === deps.origin;

  // ---- a pending session reaches only its change and its sign-out, whatever else the request carries
  if (pending && !(p === "/auth/change-password" || p === "/auth/logout")) {
    if (req.headers.get("upgrade")) return new Response("finish changing your password first", { status: 403 });
    // (a page's own requests (its API calls, fetches) get a 401, as signed out, so the page keeps its Sign in control;
    // only a navigation is sent to the change)
    const mode = req.headers.get("sec-fetch-mode");
    const navigation = mode ? mode === "navigate" : /\btext\/html\b/.test(req.headers.get("accept") ?? "");
    if (p.startsWith("/api/") || !navigation)
      return Response.json({ error: "finish choosing your password first", change: "/auth/change-password" }, { status: 401, headers: { "cache-control": "no-store" } });
    // (the page being navigated to is carried into the change: a Sign in link's own return, or the page itself)
    return go(withReturn("/auth/change-password", safeReturn(p === "/auth/login" ? url.searchParams.get("return") : url.pathname + url.search)));
  }
  if (p === "/auth/logout" && m === "POST" && jar.has(PENDING)) {
    if (!sameOrigin) return new Response("cross-site request", { status: 403 });
    const h = jar.get(PENDING)!;
    deletePending(db, createHash("sha256").update(h).digest("hex"));
    // (a normal cookie the same browser carries goes through core's sign-out, which ends its sockets before its row
    // goes and clears its cookie; the pending cookie is cleared on the same answer)
    if (liveSession(db, jar.get(SESSION))) {
      const r = await deps.next(req);
      const headers = new Headers(r.headers);
      headers.append("set-cookie", cookie(PENDING, "", 0, true));
      return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
    }
    return go("/auth/login", [cookie(PENDING, "", 0, true), cookie(SESSION, "", 0)]);
  }
  if (p.startsWith("/site-admin/")) return admin(req, url, deps);
  if (!p.startsWith("/auth/")) return null;
  if (p === "/auth/logout") return null; // core's, unchanged
  if (p === "/auth/login" && m === "GET") return LOGIN("", safeReturn(url.searchParams.get("return")));
  if (p === "/auth/change-password" && m === "GET") return pending ? CHANGE("", safeReturn(url.searchParams.get("return"))) : go("/auth/login");
  if (p === "/auth/signup" && !deps.signup) return new Response("not found", { status: 404 });
  if (p === "/auth/signup" && m === "GET") {
    const ret = safeReturn(url.searchParams.get("return"));
    return liveSession(db, jar.get(SESSION)) ? go(ret ?? "/") : SIGNUP("", ret);
  }
  if (m === "POST" && !sameOrigin) return new Response("cross-site request", { status: 403 });

  if (p === "/auth/signup" && m === "POST") {
    // (never over a live session: its own sign-out ends its sockets first)
    if (liveSession(db, jar.get(SESSION))) return page("Sign out first", `<p>This browser is signed in. Sign out, then create the account.</p><form method="post" action="/auth/logout"><button>Sign out</button></form>`, 409);
    const f = await form(req);
    if (!f) return SIGNUP("That form couldn't be read.");
    const ret = safeReturn(f.get("return"));
    const was = { name: (f.get("name") ?? "").slice(0, 200), email: (f.get("email") ?? "").slice(0, 254) };
    const email = canonEmail(f.get("email") ?? ""), name = nameOf(f.get("name") ?? "");
    const pw = f.get("password") ?? "";
    if (!email) return SIGNUP("That isn't an email address this site accepts (plain ASCII).", ret, was);
    if (name === null) return SIGNUP("The name is one line of plain text, at most 100 characters.", ret, was);
    if (pw !== f.get("confirm")) return SIGNUP("The two passwords differ.", ret, was);
    const why = passwordProblem(pw);
    if (why) return SIGNUP(`The password needs ${why}.`, ret, was);
    // (counted before anything is looked up or computed: what a source address can make, or learn of who has an
    // account here, is bounded)
    if (!admitSignup(db, deps.addr(req))) return page("Create an account", `<p class="e">Too many new accounts for now. Try again in 15 minutes.</p>`, 429);
    const v = await makeVerifier(pw, gate);
    if (!v) return page("Create an account", `<p class="e">The site is busy. Try again in a moment.</p>`, 429);
    const s = signUp(db, { email, name: name || null, v });
    if (s === "exists") return SIGNUP("That email has an account here already. Sign in instead, or ask the site's admin to reset its password.", ret, was);
    return go(ret ?? "/", [cookie(SESSION, s.token, SESSION_ABS_S)]);
  }

  if (p === "/auth/login" && m === "POST") {
    const f = await form(req);
    if (!f) return LOGIN("That form couldn't be read.");
    const ret = safeReturn(f.get("return"));
    const email = canonEmail(f.get("email") ?? "");
    const password = f.get("password") ?? "";
    const addr = deps.addr(req);
    if (Buffer.byteLength(password) > 1024 || blocked(db, email, addr)) return page("Sign in", `<p class="e">Too many attempts. Try again later.</p>`, 429);
    const x = email ? byEmail(db, email) : null;
    const usable = !!x && x.status === "active" && x.verifier !== null && !(x.must_change && (x.otp_expires ?? 0) <= nowS());
    const r = await verify(x?.must_change ? normalizeOtp(password) : password, usable ? x!.verifier : null, gate);
    if (r === null) return page("Sign in", `<p class="e">The site is busy. Try again in a moment.</p>`, 429);
    if (!r) {
      // (an unknown, malformed, disabled or locked account fails the same way, after the same work)
      if (!fail(db, email, addr)) return page("Sign in", `<p class="e">Too many attempts. Try again later.</p>`, 429);
      return LOGIN(WRONG, ret);
    }
    succeeded(db, x!.email_canon);
    // (x was read before scrypt: each issuance below re-reads the account in its own transaction and issues only if it
    // is still as verified, so a reset, disable or change that finished meanwhile issues nothing)
    const verified = { account_id: x!.account_id, credential_generation: x!.credential_generation };
    const changed = () => LOGIN("This account changed while you were signing in. Sign in again.", ret);
    if (x!.must_change) {
      // (no pending authority while a normal session is live in this browser: it signs out first, through core's
      // sign-out, which ends its sockets before its row goes)
      if (liveSession(db, jar.get(SESSION))) return page("Sign out first", `<p>This browser is signed in. Sign out, then sign in with your one-time password.</p><form method="post" action="/auth/logout"><button>Sign out</button></form>`, 409);
      const t = issuePending(db, verified);
      if (t === "stale") return changed();
      if (t === "full") return page("Sign in", `<p class="e">Too many sign-ins are waiting for a new password. Finish one, or try again in 15 minutes.</p>`, 429);
      return go(withReturn("/auth/change-password", ret), [cookie(PENDING, t, PENDING_S, true), cookie(SESSION, "", 0)]);
    }
    const s = issueSession(db, verified);
    if (s === "stale") return changed();
    if (s === "cap") return LOGIN("This account is signed in on too many devices. Sign out of one first.", ret);
    return go(ret ?? "/", [cookie(SESSION, s.token, SESSION_ABS_S)]);
  }

  if (p === "/auth/change-password" && m === "POST") {
    if (!pending) return go("/auth/login");
    const f = await form(req);
    const pw = f?.get("password") ?? "";
    const ret = safeReturn(f?.get("return"));
    if (!f || pw !== f.get("confirm")) return CHANGE("The two passwords differ.", ret);
    const why = passwordProblem(pw);
    if (why) return CHANGE(`The password needs ${why}.`, ret);
    const v = await makeVerifier(pw, gate);
    if (!v) return CHANGE("The site is busy. Try again in a moment.", ret);
    const s = commitForcedChange(db, pending.hash, pending.account, pending.generation, v);
    if (!s) return go("/auth/login", [cookie(PENDING, "", 0, true)]);
    return go(ret ?? "/", [cookie(PENDING, "", 0, true), cookie(SESSION, s.token, SESSION_ABS_S)]);
  }

  if (p === "/auth/password" && m === "GET") return liveSession(db, jar.get(SESSION)) ? PASSWORD() : go("/auth/login");
  if (p === "/auth/password" && m === "POST") {
    // (authenticated: this request is its holder's activity, as core's own routes count it)
    const who = touchSession(db, jar.get(SESSION));
    if (!who) return go("/auth/login");
    const f = await form(req);
    const x = byId(db, who.account);
    const cur = f?.get("current") ?? "", pw = f?.get("password") ?? "";
    if (!f || !x || pw !== f.get("confirm")) return PASSWORD("The two new passwords differ.", 400);
    const why = passwordProblem(pw);
    if (why) return PASSWORD(`The password needs ${why}.`, 400);
    // (wrong tries count with the sign-in's, under the same limits)
    const addr = deps.addr(req);
    if (Buffer.byteLength(cur) > PASSWORD_MAX_BYTES || blocked(db, x.email_canon, addr)) return PASSWORD("Too many attempts. Try again later.", 429);
    const ok = await verify(cur, x.verifier, gate);
    if (ok === null) return PASSWORD("The site is busy. Try again in a moment.", 429);
    if (!ok) return fail(db, x.email_canon, addr) ? PASSWORD("The current password is wrong.", 403) : PASSWORD("Too many attempts. Try again later.", 429);
    succeeded(db, x.email_canon);
    const v = await makeVerifier(pw, gate);
    if (!v) return PASSWORD("The site is busy. Try again in a moment.", 429);
    try {
      lock(db, who.account, "password", { kind: "self", account: who.account, session: who.hash }, v);
      await finish(db, who.account, deps.revoke, gate);
    } catch (e) {
      return page("Change password", `<p class="e">${esc(e instanceof OpRefused ? e.message : "It couldn't be finished; your old sessions are closed. Sign in again later.")}</p>`, 409);
    }
    // (every session of the account ended, this one too: sign in again with the new password)
    return go("/auth/login", [cookie(SESSION, "", 0)]);
  }
  return new Response("not found", { status: 404 });
}

/** The admin page's actions, and what each is called there */
const ACTIONS = [["create", "create (user)"], ["create-admin", "create (admin)"], ["reset", "reset password"], ["disable", "disable"], ["enable", "enable"], ["promote", "make admin"], ["demote", "make user"]];
/** The admin's page: an admin's live session; every change re-checked inside its transaction (machine.ts) */
async function admin(req: Request, url: URL, deps: AuthDeps): Promise<Response> {
  const db = deps.db;
  if (url.pathname !== "/site-admin/accounts") return new Response("not found", { status: 404 });
  const token = cookiesOf(req).get(SESSION);
  const who = liveSession(db, token);
  const me = who ? byId(db, who.account) : null;
  if (!who || !me || me.role !== "admin" || me.status !== "active") return go("/auth/login");
  if (req.method === "POST" && req.headers.get("origin") !== deps.origin) return new Response("cross-site request", { status: 403 });
  // (admitted: an active admin's live session, and a change from the site's own origin; only now is it activity)
  if (!touchSession(db, token)) return go("/auth/login");
  const actor: Actor & { kind: "web" } = { kind: "web", account: who.account, session: who.hash };
  let note = "", was = { email: "", action: "" };
  if (req.method === "POST") {
    const f = await form(req);
    if (!f) return new Response("that form couldn't be read", { status: 400 });
    try {
      // (the admin's own password: checked as a sign-in's is, and under the same limits)
      const pw = f.get("password") ?? "", addr = deps.addr(req);
      if (!pw) throw new OpRefused(CONFIRM);
      if (Buffer.byteLength(pw) > PASSWORD_MAX_BYTES || blocked(db, me.email_canon, addr)) throw new OpRefused("Nothing was changed. Too many attempts. Try again later.");
      const ok = await verify(pw, me.verifier, deps.gate);
      if (ok === null) throw new OpRefused("The site is busy. Try again in a moment.");
      if (!ok) throw new OpRefused(fail(db, me.email_canon, addr) ? "Nothing was changed. That isn't your password." : "Nothing was changed. Too many attempts. Try again later.");
      succeeded(db, me.email_canon);
      actor.password = true;
      note = await adminAction(db, deps, actor, f);
    } catch (e) {
      was = { email: f.get("email") ?? "", action: f.get("action") ?? "" };
      note = e instanceof OpRefused ? `<p class="e">${esc(e.message)}</p>` : "That couldn't be finished. If an account was locked, it stays locked until it can be: try again.";
    }
  }
  const rows = db.query("SELECT email_canon, role, status, must_change FROM selfhost_accounts ORDER BY email_canon").all() as { email_canon: string; role: string; status: string; must_change: number }[];
  const list = rows.map((r) => `<tr><td>${esc(r.email_canon)}</td><td>${r.role}</td><td>${r.status}${r.must_change ? " (password to set)" : ""}</td></tr>`).join("");
  return page("Accounts", `${note}<table><tr><th>Email</th><th>Role</th><th>Status</th></tr>${list}</table>
<form method="post"><label>Email<input name="email" required value="${esc(was.email)}"></label><label>Action<select name="action">${ACTIONS.map(([v, t]) => `<option value="${v}"${v === was.action ? " selected" : ""}>${t}</option>`).join("")}</select></label><label>Your own password<input name="password" type="password" autocomplete="current-password" required></label><button>Do it</button></form><p><a href="/auth/password">Change your own password</a></p>`);
}

/** One admin action; a create's or a reset's one-time password, shown once in the answer (never stored or listed) */
async function adminAction(db: Database, deps: AuthDeps, actor: Actor & { kind: "web" }, f: URLSearchParams): Promise<string> {
  const email = canonEmail(f.get("email") ?? "");
  if (!email) throw new OpRefused("That isn't an email address this site accepts (plain ASCII).");
  const act = f.get("action");
  const shown = (otp: string, what: string) => `<p>${esc(what)} One-time password for ${esc(email)}, shown only now:</p><p class="otp">${esc(otp)}</p>`;
  if (act === "create" || act === "create-admin") {
    // (the actor's authority, then the account, in one transaction: insertAccount's)
    const otp = makeOtp();
    const v = await makeVerifier(normalizeOtp(otp), deps.gate);
    if (!v) throw new OpRefused("The site is busy. Try again in a moment.");
    db.transaction(() => {
      // (after scrypt: the session still live, still an active admin's)
      mayChange(db, actor, "");
      insertAccount(db, { email, role: act === "create-admin" ? "admin" : "user", actor: actor.account, v });
    })();
    return shown(otp, "Created.");
  }
  const x = byEmail(db, email);
  if (!x) throw new OpRefused("No account has that email.");
  if (act === "enable") return enable(db, x.account_id, actor), "<p>Enabled.</p>";
  if (act === "promote") return promote(db, x.account_id, actor), "<p>Now an admin.</p>";
  if (act === "set-limit") return setLimit(db, x.account_id, Number(f.get("storage")), Number(f.get("max_file")), actor), "<p>Limits set.</p>";
  const op: OpKind | null = act === "reset" ? "reset" : act === "disable" ? "disable" : act === "demote" ? "demote" : null;
  if (!op) throw new OpRefused("Unknown action.");
  const otp = await change(db, x.account_id, op, actor, deps.revoke, deps.gate);
  return otp ? shown(otp, "Reset.") : `<p>Done: ${esc(act!)}.</p>`;
}
