// The per-project entry's server (plan "Sagebrush inside a cocalc.ai project", v3.24 sections 0 and 2; O14):
// https://p-<k>.sagebrushusercontent.com/ (staging and the dev site: .dev) serves the cocalc entry build (web/dist-cocalc, written by
// web/cocalc-entry.mts) and the page's session routes, and nothing else. <k> = base32(sha256(project_id))[:26], lower
// case: one origin per project, so one project's page can never read another's drafts (plan section S, "One origin per
// project").
//
// The files and their headers are the assets binding's: Workers static assets apply the build's _headers (the single
// source of COOP, COEP, CSP, Referrer-Policy and frame-ancestors) and answer 404 for a path not in the build
// (not_found_handling "none": a left-out page such as /agents/ never falls back to index.html). For the files this
// script adds nothing to a response; it only refuses a host that isn't a project origin, a method that isn't GET or
// HEAD, and a service worker's script fetch, and takes the Cookie header off, before the assets see it.
// The content root, not sagebrush.space (ruled Dec 7 2026): no Sagebrush UI session is same-site with a project page.
// p-<26 base32> names are reserved on the root; postMessage checks origins exactly.
// The root's other hosts (files, run, render) are not this Worker's: each that serves has an exact route, which wins
// over this one's wildcard; any name but p-<k> that reaches this Worker is a 404.
//
// Page sessions (CoCalc's design "B v4.7: Sagebrush page sessions" §2, §5.3, §6, §7/§8, §9, §11; sha256
// 9582b17cc21bcf499ba37395dc542c74dd5002d965521cc29084707ee93c490c, 46342 bytes, superseding v4.6 (sha256
// 9f7d86b051f0505eeed2a72f5f4f44815f7cc87c540303089c1c9d87e14417d0); with its delta D1r, sha256
// 0d658ebbc5f51ff8af14b1b756eb742711076be692d5a744d7e8703718a4bd7e, for §6.6, amended by D1r-a, sha256
// 98258fa0ce3c3ff57b4a499b982c134e31a461e45bf6c80376195de1307d5b85): the only state-changing endpoints on a p- host,
// POST /__sb/exchange, /__sb/renew and /__sb/signout. Each is relayed to the bay at SB_BAY_URL (one public base URL
// per environment: prod's the reviewed constant in wrangler.jsonc, dev's the repository variable SB_DEV_BAY_URL that
// the deploy passes as a var; that bay routes internally by the bay id inside the code or cookie), at
// /api/sagebrush/<op>, server to server, carrying ONLY: the JSON body ({code, verifier} for exchange; {cookie} for renew
// and sign-out, the value of the one __Host-sbr cookie, never in a header or URL), the request's own checked origin as
// X-Sagebrush-Origin, X-Sagebrush-Proxy (the Worker secret SB_PROXY_SECRET) and the content type. No client header
// reaches the bay: not Cookie, Authorization, X-Forwarded-For, nor any X-Sagebrush-* the client sent
// (X-Sagebrush: 1 included). Renew and sign-out read no body.
// The renewal cookie is the Worker's alone: __Host-sbr, HttpOnly, SameSite=Strict, set from the bay's exchange answer,
// cleared by a renew answer saying revoked: true and by a sign-out's terminal 200 (never by an exchange), and never
// shown to the page (each body the page receives is built from an allowlist of keys, and nothing in it holds a cookie
// key or value).
// Nothing here logs: no code, verifier, cookie value, token or secret is ever printed (there is no console call).
// SB_PROXY_SECRET (§5.3): one per environment (the dev Worker never holds prod's), only ever a Worker secret
// (`wrangler secret put SB_PROXY_SECRET`, and with --env=dev for dev), never a var, never in wrangler.jsonc, the repo,
// the assets or a log. Rotation: on the bays, previous = the old value and current = the new, previous expiring within
// 24 h; then put the new value on this Worker (each environment its own); then the bays clear previous. The Worker
// holds only the current one. Unset: every session route answers 503.
// Residual (D1r-a): the app page's script-src lists the hash of KaTeX's script (web/dist's output-shell-math.js,
// byte-identical to the pinned katex 0.19.0's dist/katex.min.js), because a math output frame's srcdoc inherits the
// page's policy. So the hash also admits those exact bytes as an inline script on the app page itself. That is
// acceptable: KaTeX core only defines a library (self.katex) and runs nothing on load.
// Rate limits (§6.1): per IP and per cookie hash, through the Rate Limiting binding SB_RATE (wrangler.jsonc
// "ratelimits", each environment its own); the Worker keeps no storage of its own. Without the binding the routes
// answer 503 (fail closed): the limit is one of the design's stated controls, and a deploy that lost it should be
// seen at once rather than relay unlimited guesses to the bay.

export const HOST_RE = /^p-[a-z2-7]{26}\.sagebrushusercontent\.(com|dev)$/;
export const SB_OPS = { "/__sb/exchange": "exchange", "/__sb/renew": "renew", "/__sb/signout": "signout" };
export const COOKIE = "__Host-sbr";
const ATTRS = "Secure; HttpOnly; SameSite=Strict; Path=/";
export const SET_COOKIE = (value) => `${COOKIE}=${value}; ${ATTRS}; Max-Age=604800`;
export const CLEAR_COOKIE = `${COOKIE}=; ${ATTRS}; Max-Age=0`;
// (§2's formats: a code, a cookie value, and the page's verifier (256 random bits, b64url). A cookie value of this form
// holds no character that could add an attribute to the Set-Cookie line)
export const CODE_RE = /^sbc1\.[a-z0-9-]{1,40}\.[A-Za-z0-9_-]{43}$/;
export const COOKIE_RE = /^sbr1\.[a-z0-9-]{1,40}\.[A-Za-z0-9_-]{43}$/;
export const VERIFIER_RE = /^[A-Za-z0-9_-]{43}$/;
const is = (re, v) => typeof v === "string" && re.test(v);
// (what the page may receive, by key: every other key of the bay's answer is dropped)
const PASS = {
  exchange: ["token", "exp", "caps", "sid", "project_id", "project", "account", "host", "path"],
  renew: ["token", "exp", "caps", "sid", "project_id"],
  signout: ["reason"],
  failure: ["error", "code", "reason", "retry_after_ms"],
};
// (§8: the reasons a bay's revoked answer may give; any other is no definite answer)
const REASONS = new Set(["ended", "weekly", "idle", "cocalc_session", "unshared", "moved", "evicted", "code_invalid", "unknown_bay"]);
const MAX_BODY = 1024, MAX_ANSWER = 65536, BAY_TIMEOUT_MS = 10000;

const refuse = (status, text) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

// A session route's answer: JSON, never cached, no CORS; with one Set-Cookie line or none
function answer(status, body, setCookie) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  if (setCookie) headers.append("set-cookie", setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}
const fail = (status, error, code) => answer(status, { error, code });
const out = (status, body, cookie) => ({ status, body, cookie });
// (every 401, the Worker's own and the bay's relayed, says revoked in one shape; its reason the bay's (§8) or the
// Worker's no_cookie or malformed_cookie (§6.2))
const revoked = (error, reason) => ({ error, code: "REVOKED", reason, revoked: true });
const unavailable = (error = "sessions are unavailable") => out(503, { error, code: "UNAVAILABLE" });

// A value the page may see: any key naming a cookie, and any key or string holding a code or a cookie value (or the
// proxy secret), dropped at every depth (the bay is trusted for its keys, not for what they might carry). session()
// then checks the whole answer once more (leaks)
const secretish = (t, secret) => /sb[rc]1\./.test(t) || (!!secret && t.includes(secret));
function clean(v, secret) {
  if (typeof v === "string") return secretish(v, secret) ? undefined : v;
  if (Array.isArray(v)) return v.map((x) => clean(x, secret)).filter((x) => x !== undefined);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const c = /cookie/i.test(k) || secretish(k, secret) ? undefined : clean(x, secret);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  return v;
}
// (the backstop: a body that would still show a code, a cookie value or the secret is never sent)
export const leaks = (body, secret) => secretish(JSON.stringify(body), secret);
const pick = (body, keys, secret) => clean(Object.fromEntries(keys.filter((f) => Object.hasOwn(body, f)).map((f) => [f, body[f]])), secret);

// The request's __Host-sbr values, each one sent
const sbrCookies = (request) => (request.headers.get("cookie") ?? "").split(";").map((p) => p.trim()).filter((p) => p.startsWith(COOKIE + "=")).map((p) => p.slice(COOKIE.length + 1));
async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// The rate limit's key for an address: an IPv4 one whole (an IPv4-mapped IPv6 one, ::ffff:a.b.c.d, as its IPv4), an
// IPv6 one by its /64 (one host's or site's block); null for none (the caller refuses it)
export function ipKey(ip) {
  if (typeof ip !== "string" || !ip.trim()) return null;
  ip = ip.trim().toLowerCase();
  const mapped = /^(?:0{0,4}:){0,5}:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip) ?? /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":") + "::/64";
}
// A bay's base URL, exactly https://<lower-case ASCII host>: no trailing dot, port, userinfo, path, query, upper case,
// IDN (an xn-- label) or whitespace. The one rule, shared: web/cloud/deploy/entry-config.mjs's deploy check imports it
export const BAY_URL_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
export const bayUrlOk = (v) => typeof v === "string" && BAY_URL_RE.test(v) && !/(^|\.)xn--/.test(v.slice(8));
// (SB_BAY_URL of that form, else null and the routes 503)
const bayBase = (env) => (bayUrlOk(env.SB_BAY_URL) ? env.SB_BAY_URL : null);

async function session(request, url, op, env) {
  const origin = `https://${url.hostname}`;
  if (request.method !== "POST") return fail(405, "method not allowed", "METHOD");
  if (request.headers.get("origin") !== origin) return fail(403, "forbidden", "ORIGIN");
  if (request.headers.get("x-sagebrush") !== "1") return fail(403, "forbidden", "HEADER");
  const sent = sbrCookies(request);
  let { status, body, cookie } = await relay(request, origin, op, env, sent);
  // (the backstop of SEC (1): any answer that still holds a code, a cookie value or the secret becomes a 503, without
  // revoked, the cookie neither set nor cleared)
  if (leaks(body, typeof env.SB_PROXY_SECRET === "string" ? env.SB_PROXY_SECRET : "")) ({ status, body, cookie } = { ...unavailable(), cookie: undefined });
  // The cookie changes only here (§6.4, MUST A): exchange sets it on success and NEVER clears or changes it otherwise
  // (a failed or retried exchange can't wipe a live session); renew clears it on an answer saying revoked: true when
  // one was sent (not on no_cookie: nothing to clear); sign-out clears it only on a terminal 200 (the bay's, or the
  // Worker's own for a malformed one), when one was sent (§6.2: "cleared if present"). A sign-out that didn't end (a
  // 503, a 403, any other refusal, no answer from the bay) keeps the cookie, so the page can retry it and never claims
  // success.
  const line = op === "exchange" ? (cookie ? SET_COOKIE(cookie) : null)
    : op === "signout" ? (status === 200 && sent.length ? CLEAR_COOKIE : null)
    : body.revoked === true && sent.length ? CLEAR_COOKIE : null;
  return answer(status, body, line);
}

// What the bay answers the page, as {status, body, cookie (exchange's new value)}
async function relay(request, origin, op, env, sent) {
  const secret = env.SB_PROXY_SECRET, base = bayBase(env);
  if (typeof secret !== "string" || !secret || !base || typeof env.SB_RATE?.limit !== "function") return unavailable("sessions are not configured");
  // (per IP, an IPv6 one by its /64, and per cookie hash; a limiter that throws is the Worker's 503, never Cloudflare's
  // own error page. retry_after_ms: the binding's period, SB_RATE_PERIOD (wrangler.jsonc, the same as ratelimits'
  // simple.period, entry-config.mjs checks), in ms, at most 60000)
  // (a request without CF-Connecting-IP, which Cloudflare sets on every request it proxies, is refused (400, nothing
  // forwarded) rather than counted: every such request would share one bucket, so one client could use up all the
  // others' limit, and there is nothing narrower to key it by)
  const ip = ipKey(request.headers.get("cf-connecting-ip"));
  if (ip === null) return out(400, { error: "bad request", code: "BAD_REQUEST" });
  const limited = async (key) => (await env.SB_RATE.limit({ key })).success !== true;
  try {
    if ((await limited(`ip:${ip}`)) || (sent.length === 1 && (await limited(`cookie:${await sha256(sent[0])}`)))) {
      const period = Number(env.SB_RATE_PERIOD);
      return out(429, { error: "too many requests", code: "RATE_LIMITED", retry_after_ms: Number.isFinite(period) && period > 0 ? Math.min(60000, period * 1000) : 60000 });
    }
  } catch { return unavailable(); }

  // (§6.2: the forwarded body from an allowlist, and nothing forwarded otherwise. Exchange: only {code, verifier}, of
  // their forms, from a JSON object of at most 1 KB, any other key ignored; else 400. Renew and sign-out: no body read
  // at all, only the one __Host-sbr's value. Renew: none, 401 no_cookie; malformed or two, 401 malformed_cookie.
  // Sign-out: none, malformed or two, 200: there is no session here to end)
  let fields;
  if (op === "exchange") {
    let body = null;
    // (1 KB in bytes, as sent: a declared length over it is refused unread)
    try {
      if (Number(request.headers.get("content-length") ?? 0) <= MAX_BODY) {
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.length <= MAX_BODY) body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      }
    } catch {}
    if (sent.length > 1 || !body || typeof body !== "object" || Array.isArray(body) || !is(CODE_RE, body.code) || !is(VERIFIER_RE, body.verifier)) return out(400, { error: "bad request", code: "BAD_REQUEST" });
    fields = { code: body.code, verifier: body.verifier };
  } else {
    const ok = sent.length === 1 && is(COOKIE_RE, sent[0]);
    if (op === "signout" && !ok) return out(200, { signed_out: true });
    if (!ok) return out(401, revoked("no session", sent.length ? "malformed_cookie" : "no_cookie"));
    fields = { cookie: sent[0] };
  }

  // (no redirect followed: the secret goes to SB_BAY_URL's origin and nowhere else)
  let res = null, body = null;
  try {
    res = await fetch(`${base}/api/sagebrush/${op}`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(BAY_TIMEOUT_MS), body: JSON.stringify(fields),
      headers: { "content-type": "application/json", "x-sagebrush-origin": origin, "x-sagebrush-proxy": secret },
    });
    const text = await res.text();
    if (text.length <= MAX_ANSWER) body = JSON.parse(text);
  } catch {}
  const definite = !!body && typeof body === "object" && !Array.isArray(body);
  if (!definite) body = {};
  // (the page sees the bay's 2xx as 200 and its 4xx as they are. Every authority or transport failure (its 5xx, a
  // redirect, no answer) is 503 without revoked. Only a DEFINITE answer ends a session (§1 MUST C): a 401 (or an
  // exchange's or a renew's 2xx) whose JSON says revoked: true with one of §8's reasons is relayed as revoked (a 401, no
  // token); any other 401, from the bay or anything in front of it (a load balancer's, a WAF's), is indefinite: 503,
  // no revoked, the cookie kept. No other status carries revoked. A sign-out's 2xx is its end (§9: an unknown or ended
  // cookie too), whatever else it says)
  const s = res?.status ?? 0;
  if (s === 401 || (op !== "signout" && s >= 200 && s < 300 && body.revoked === true)) {
    if (!definite || body.revoked !== true || !REASONS.has(body.reason)) return unavailable();
    const b = pick(body, ["error"], secret);
    return out(401, revoked(typeof b.error === "string" ? b.error : "revoked", body.reason));
  }
  if ((s >= 400 && s < 500) || s === 503) {
    const b = pick(body, PASS.failure, secret);
    return out(s, Object.keys(b).length ? b : { error: "refused", code: s === 503 ? "UNAVAILABLE" : "REFUSED" });
  }
  if (s < 200 || s >= 300) return unavailable();
  if (op === "exchange") {
    // (a success carries a renewal cookie of §2's form; it becomes the cookie, never part of the body)
    return is(COOKIE_RE, body.cookie) ? out(200, pick(body, PASS.exchange, secret), body.cookie) : unavailable();
  }
  // (sign-out's 2xx is terminal, §9: {signed_out: true}, an unknown or ended cookie's too, with the ingress's reason
  // when it gives one, unknown_bay)
  return out(200, op === "renew" ? pick(body, PASS.renew, secret) : { signed_out: true, ...pick(body, PASS.signout, secret) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" || !HOST_RE.test(url.hostname) || url.port !== "") return refuse(404, "not found");
    // (no persistence on a project origin: no service worker's script is ever served, so register() fails here; and no
    // answer of this Worker's names Service-Worker-Allowed)
    if (request.headers.get("service-worker") === "script") return refuse(403, "no service worker on a project origin");
    const op = SB_OPS[url.pathname];
    if (op) return session(request, url, op, env);
    if (request.method !== "GET" && request.method !== "HEAD") return refuse(405, "method not allowed");
    // (the files need no cookie: the Cookie header goes nowhere past this Worker. Their headers, the app page's policy
    // among them, are the build's alone: never chosen here at run time (B v4.7 delta D1r §1 D1.2 (5)))
    let asset = request;
    if (request.headers.has("cookie")) {
      const headers = new Headers(request.headers);
      headers.delete("cookie");
      asset = new Request(request, { headers });
    }
    return env.ASSETS.fetch(asset);
  },
};
