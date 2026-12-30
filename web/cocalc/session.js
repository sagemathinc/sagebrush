// The S2 session (plan "Sagebrush inside a cocalc.ai project", v3.24 section 2): the real client behind the contract
// web/cocalc/fake-session.js describes. It lands the page (2.2), exchanges the one-time code for a page token, keeps
// the token renewed (2.4), re-authenticates in place (2.5), and gives the lanes `files` and `session` exactly as the
// fake does, every refusal mapped through errors.js.
//
// The token lives in this module's memory and in sessionStorage only (2.4): never IndexedDB, a Worker, the URL or a log.
// The conat connection to the project's host is a seam (`connect`): it is handed the host and a token getter and
// gives the files.project-<id> service's methods (CoCalc's connectProjectFiles, wire contract v1 of Dec 7 2026), each
// answering the service's reply or throwing its refusal; this module never sees the socket. The wire's shapes become
// the contract's here: a compare-and-set conflict, a return value on the wire, is thrown as CONFLICT {version}.
//
// Every answer that arrives late is weighed against the session's generation (`gen`): sign-out and a completed re-auth
// each start a new one, and a renew or exchange begun under an older generation changes nothing when it lands.
//
//   const r = await openSession({ hub, location, history, storage, fetch, channel, connect, openWindow, ... })
//   r.handedOff: a re-auth landing that passed its code to the waiting tab (the caller closes the window);
//   else { files, session } as in the fake, plus session.reauth() (call it inside a click: it opens a window).

import { contractError, DEFAULT_RETRY_MS, KILL_SWITCH_RETRY_MS } from "./errors.js";

export const RENEW_LEAD_MS = 60_000; // (renew at exp - 60 s, 2.4)
export const RENEW_MIN_MS = 30_000; // (at least this long from an answered renew to the timer's next, whatever this clock says)
export const CALL_TIMEOUT_MS = 30_000; // (one deadline per call, retries and renews included: OFFLINE past it)
export const RENEW_RETRY_MS = [1000, 5000, 15_000, 60_000]; // (a renew that got no answer, then every minute)
export const REAUTH_QUEUE_MAX = 8; // (codes waiting in one attempt; more are dropped, so a flood can't grow it)
export const REAUTH_WAIT_MS = 10 * 60_000; // (a re-auth with no code by then is given up; Reconnect starts a new one)
const STORE_KEY = "sb-cocalc-session";
// (this origin's record of an account's last sign-out of the project, in its shared storage (localStorage): a tab of that
//  account that was asleep when the sign-out was broadcast finds it when it wakes, and a session of it that began before
//  it is signed out too, #6318.  Per account: on a shared browser, one account's sign-out never ends another's session
//  (a Codex review).  The project-wide key an earlier version wrote is still read, for every account.)
const OUT_KEY = (projectId, accountId) => `sb-cocalc-signed-out:${projectId}:${encodeURIComponent(accountId ?? "unknown")}`;
const LEGACY_OUT_KEY = (projectId) => `sb-cocalc-signed-out:${projectId}`;
// (any account's last sign-out of the project: read only by a session with no account id, which no account's sign-out
//  may leave signed in (it can't be told apart from the account that signed out): a SEC review)
const ANY_OUT_KEY = (projectId) => `sb-cocalc-signed-out-any:${projectId}`;
// (the last sign-out of every tab of the project (a sign-out storage couldn't record per account): read by every tab,
//  written only by such a sign-out, so no later sign-out of another account hides it (#12902))
const ALL_OUT_KEY = (projectId) => `sb-cocalc-signed-out-all:${projectId}`;

// (the reason a lapse is shown with: the wire's reason, or ARCHIVED for an archived project, whose refusal is the code
//  ARCHIVED with no reason of its own, so the trust bar offers its own way out, not Reconnect)
const lapseReasonOf = (e) => e?.reason ?? (e?.code === "ARCHIVED" ? "ARCHIVED" : null);
const fault = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
// (shown to the person as it is, as in the Save as copy dialog)
const RENEWED = "the connection was renewed meanwhile: try again";
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The landing fragment's fields ({code, project, path, reauth}), or null when there is no code. */
export function readFragment(hash) {
  const p = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
  const code = p.get("code");
  if (!code || code.length > 512) return null;
  return { code, project: p.get("project") ?? "", path: p.get("path") ?? "", reauth: p.get("reauth") === "1" };
}

// (SHA-256 (FIPS 180-4), synchronous, so a click can make its challenge and open its window in the same task: the
//  browser's digest is asynchronous, and a popup opened after an await is blocked)
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
  0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
  0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function sha256(bytes) {
  const n = bytes.length, total = Math.ceil((n + 9) / 64) * 64, m = new Uint8Array(total);
  m.set(bytes); m[n] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, Math.floor((n * 8) / 2 ** 32)); dv.setUint32(total - 4, (n * 8) >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64), r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + 4 * i);
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(4 * i, h[i]);
  return out;
}

/** A fresh re-auth verifier and its challenge, base64url(sha256(verifier)) (2.5 step 1), made synchronously. */
export function makeVerifier(c = globalThis.crypto) {
  const v = b64u(c.getRandomValues(new Uint8Array(32)));
  return { verifier: v, challenge: b64u(sha256(new TextEncoder().encode(v))) };
}

/**
 * Lands the page and opens its session. o: { hub (cocalc.ai's origin), location, history, storage (sessionStorage),
 * fetch, channel (name -> a BroadcastChannel), connect ({host, token: () => string, projectId}) -> the service's
 * methods and close(), openWindow (url -> a window or null), now (ms), elapsed (a monotonic ms clock for the calls'
 * deadlines, which a wall-clock step must not move; default: now when given, else performance.now), setTimer/clearTimer, crypto, shared (this
 * origin's storage shared by its tabs, localStorage: where a sign-out is recorded for tabs that missed it; optional) }.
 */
export async function openSession(o) {
  const now = o.now ?? (() => Date.now());
  const elapsed = o.elapsed ?? o.now ?? (() => globalThis.performance?.now?.() ?? Date.now());
  const setTimer = o.setTimer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t));
  const hub = o.hub ?? "https://cocalc.ai";
  // (when the project was last signed out of in this origin, ms; 0: never, or no shared storage)
  const outAt = (projectId, accountId) => {
    const at = (k) => { try { return Number(o.shared?.getItem(k)) || 0; } catch { return 0; } };
    // (the project-wide record: this version writes it too, with the same time as the any-account record, so an earlier
    //  version's tab that missed the broadcast ends as before; read here only when an earlier version wrote it (its time
    //  isn't the any-account record's), since this version's own sign-out is in the per-account record)
    const legacy = at(LEGACY_OUT_KEY(projectId)), any = at(ANY_OUT_KEY(projectId));
    return Math.max(legacy !== any ? legacy : 0, at(OUT_KEY(projectId, accountId)), at(ALL_OUT_KEY(projectId)), accountId == null ? any : 0);
  };
  // (the token goes to whatever host the hub names, so only an https host under the hub's own domain is accepted)
  const hubHost = new URL(hub).hostname;
  const hostOk = (h) => {
    try { const u = new URL(h?.connect_url); return u.protocol === "https:" && (u.hostname === hubHost || u.hostname.endsWith(`.${hubHost}`)); }
    catch { return false; }
  };
  // (a promise bounded by ms: OFFLINE past it, the timer cleared either way)
  const bounded = (p, ms, what) => {
    let t;
    const timeout = new Promise((_, rej) => { t = setTimer(() => rej(fault("OFFLINE", `${what} timed out`, { timedOut: true })), Math.max(0, ms)); });
    return Promise.race([p, timeout]).finally(() => clearTimer(t));
  };

  // (2.2 step 1: the fragment is read and removed before any request)
  const frag = readFragment(o.location.hash);
  if (o.location.hash) o.history.replaceState(null, "", o.location.pathname + o.location.search);

  // (a re-auth landing hands its code to the waiting tab and does nothing else, 2.5 step 3)
  if (frag?.reauth) {
    const ch = o.channel(`sb-cocalc:${frag.project}`);
    ch.postMessage({ kind: "reauth-code", code: frag.code, project: frag.project });
    ch.close();
    return { handedOff: true };
  }

  // (one hub request, bounded like a call (the headers and the body both), so a request that never answers, or whose
  //  body stalls, is retried, not waited on forever)
  const post = (path, body, bearer) => bounded((async () => {
    let res;
    try {
      res = await o.fetch(`${hub}${path}`, { method: "POST", credentials: "omit", cache: "no-store",
        headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify(body ?? {}) });
    } catch { throw fault("OFFLINE"); }
    let json = null;
    try { json = await res.json(); } catch { /* (no body) */ }
    if (!res.ok) throw contractError({ code: json?.code ?? res.status, message: json?.message, retry_after_ms: json?.retry_after_ms });
    return json;
  })(), CALL_TIMEOUT_MS, path);

  // (what one exchange or renew gives; the token itself only in `cur` and sessionStorage)
  let cur = null; // {token, exp_ms, sid, project, account, host, path, caps}
  // (the host the last adopt that stored reported: when storing threw (a quota error) after `cur` had changed, the
  //  next adopt that stores reports the move, and its caller reconnects and emits placementChanged; a move there and
  //  back before then is none: a Codex review of #10113 (a store waits for that event before a read confirms a recovery
  //  copy))
  let reported = null, hasReported = false;
  // (exchanged: the answer is an exchange's (the first, or a re-auth's), a new session whose caps are its own)
  const adopt = (r, first, exchanged = first) => {
    if (!r || typeof r.token !== "string" || !Number.isFinite(r.exp)) throw fault("OFFLINE", "malformed answer");
    if (r.host !== undefined && !hostOk(r.host)) throw fault("OFFLINE", "a host outside the hub's domain", { reason: "HOST_REFUSED" });
    // (exp is ms since the epoch; a renew answers only token, exp and host, so the rest carries over)
    const next = { token: r.token, exp_ms: r.exp, sid: r.sid ?? cur?.sid, project: r.project ?? cur?.project,
      account: r.account ?? cur?.account, host: r.host ?? cur?.host, path: first ? r.path ?? frag?.path ?? "" : cur?.path,
      // (the exchange's capabilities, {write}: kept, so a renew (which doesn't answer them) and a reload keep them too;
      //  an exchange naming none starts afresh, never inheriting the previous session's)
      caps: r.caps && typeof r.caps === "object" ? { write: r.caps.write } : exchanged ? undefined : cur?.caps,
      // (when this session began: a sign-out recorded after it ends it, in whichever tab)
      since: first ? now() : cur?.since ?? 0 };
    const hostMoved = !!cur && next.host?.id !== (hasReported ? reported : cur.host?.id);
    cur = next;
    o.storage.setItem(STORE_KEY, JSON.stringify(cur));
    reported = cur.host?.id; hasReported = true;
    return hostMoved;
  };

  let startLapsed = false, startReason = null;
  // (a first-open code, or a reload of this tab: the stored token renews even when expired, while its sid lives)
  if (frag) adopt(await post("/api/sagebrush/exchange", { code: frag.code }), true);
  else {
    let saved = null;
    try { saved = JSON.parse(o.storage.getItem(STORE_KEY) ?? "null"); } catch { /* (unreadable: none) */ }
    if (!saved?.token) throw fault("AUTH_LAPSED", "no code and no session in this tab");
    // (signed out in another tab since this session began, while this one slept or was closed: gone here too)
    const out = outAt(saved.project?.id, saved.account?.account_id);
    if (out > 0 && (saved.since ?? 0) <= out) {
      o.storage.removeItem(STORE_KEY);
      throw fault("AUTH_LAPSED", "signed out of Sagebrush in another tab", { reason: "SIGNED_OUT" });
    }
    cur = saved;
    // (a dead sid: the session opens lapsed, so the page can offer Reconnect; anything else is thrown)
    try { adopt(await post("/api/sagebrush/renew", {}, cur.token), false); } catch (e) {
      if (e.code !== "AUTH_LAPSED" && e.code !== "ARCHIVED") throw e;
      startLapsed = true; startReason = lapseReasonOf(e);
    }
  }
  const projectId = cur.project.id;
  const accountId = cur.account?.account_id;

  const listeners = { authLapse: new Set(), reconnected: new Set(), placementChanged: new Set(), signedOut: new Set() };
  const emit = (ev, ...a) => { for (const cb of [...listeners[ev]]) { try { cb(...a); } catch { /* (a listener's own error) */ } } };
  let lapsed = startLapsed, signedOut = false, timer = null, retry = 0, gen = 0, pausedUntil = 0;
  let lapseReason = startLapsed ? startReason : null;
  let conn = null, connN = 0; // (connN: one more for each connection made)
  let refusedN = 0; // (the connection whose own sign-in was refused: it answers every call with that refusal)
  let renewN = 0; // (renews answered so far, whenever each was sent: attempt() compares it, #17691)
  const connectNow = () => { conn?.close(); conn = o.connect({ host: cur.host, token: () => cur?.token, projectId }); connN++; };
  const live = (g) => g === gen && !signedOut;
  // (signed out here: the session, its token and its connection gone; `elsewhere`: by another tab of the project,
  //  said to the page ("signedOut"), which then takes the project's notebook away as its own sign-out does)
  const endHere = (elsewhere) => {
    if (signedOut) return;
    signedOut = true; gen++;
    if (timer) clearTimer(timer), (timer = null);
    conn?.close(); conn = null;
    cur = { ...cur, token: null }; // (the token gone from memory too; the rest names the project for the page)
    o.storage.removeItem(STORE_KEY);
    if (attemptNow) endAttempt(attemptNow, fault("AUTH_LAPSED", "signed out"));
    try { peers.close(); } catch {}
    if (elsewhere) emit("signedOut", { elsewhere: true });
  };
  // (a sign-out recorded by another tab since this session began, found on the way to the hub or the host)
  const outElsewhere = () => { const out = outAt(projectId, accountId); return !signedOut && out >= (cur?.since ?? 0) && out > 0 && (endHere(true), true); };
  // (the project's other tabs of the same account: a sign-out in one signs every one out, #6318; another account's
  //  sign-out leaves this session as it is; a message naming no account (an earlier version's) signs out every tab, and a
  //  session with no account id ends on any sign-out (a SEC review); nothing else is taken from the channel)
  const peers = o.channel(`sb-cocalc:${projectId}`);
  peers.onmessage = (m) => {
    const d = m?.data;
    if (d?.kind === "signed-out" && d.project === projectId && (accountId == null || !("account" in d) || d.account === accountId)) endHere(true);
  };

  // (the person must act: a dead sid, no longer a collaborator, exam mode, archived; `reason` says which)
  const lapse = (reason) => {
    if (lapsed || signedOut) return;
    lapsed = true; lapseReason = reason ?? null;
    if (timer) clearTimer(timer), (timer = null);
    emit("authLapse", { reason: lapseReason });
  };
  const needsPerson = (e) => (e.code === "AUTH_LAPSED" && e.reason !== "TOKEN_EXPIRED") || e.code === "ARCHIVED";
  // (`min`: RENEW_MIN_MS after an answered renew, so a clock ahead of the hub's, by which every new token is already near
  //  its end, never renews without pause; 0 for a session just opened or re-authenticated. A call's TOKEN_EXPIRED renews
  //  at once whatever the timer says)
  const schedule = (min = 0) => {
    if (timer) clearTimer(timer);
    timer = setTimer(renewNow, Math.max(min, cur.exp_ms - RENEW_LEAD_MS - now()));
  };

  // (one renew at a time, shared by the timer and the calls; the kill switch pauses both for 5 minutes; an answer that
  //  lands after a sign-out or a re-auth is dropped)
  let renewing = null;
  const refresh = () => (renewing ??= (async () => {
    const g = gen; // (the generation it was queued under, taken before the await below)
    await null; // (so the finally below runs after `renewing` is assigned, even when the first check throws)
    try {
      // (a sign-out or re-auth between this renew's queueing and its request: nothing sent (after a sign-out it would go
      //  without a bearer), superseded)
      if (!live(g)) throw fault("AUTH_LAPSED", "superseded", { superseded: true });
      if (now() < pausedUntil) throw fault("OFFLINE", "the kill switch is on", { reason: "SAGEBRUSH_OFF", retryMs: pausedUntil - now() });
      let r;
      try { r = await post("/api/sagebrush/renew", {}, cur.token); } catch (e) {
        // (the kill switch is the service's, not a session's: it pauses renewing whichever token heard it)
        if (e.reason === "SAGEBRUSH_OFF") { pausedUntil = now() + KILL_SWITCH_RETRY_MS; throw e; }
        // (so is a rate limit: its retry delay holds whichever token was refused, so it isn't superseded)
        if (e.code === "RATE_LIMITED") throw e;
        // (any other refusal for an older generation's token says nothing about the current session: superseded, never
        //  a lapse)
        if (!live(g)) throw fault("AUTH_LAPSED", "superseded", { superseded: true });
        throw e;
      }
      if (!live(g)) throw fault("AUTH_LAPSED", "superseded", { superseded: true });
      const moved = adopt(r, false);
      retry = 0; renewN++;
      if (moved) { connectNow(); emit("placementChanged", cur.host.id); }
      schedule(RENEW_MIN_MS);
    } finally { renewing = null; }
  })());
  async function renewNow() {
    timer = null;
    if (signedOut || lapsed || outElsewhere()) return;
    const g = gen;
    try { await refresh(); } catch (e) {
      if (!live(g) || lapsed) return;
      // (the timer's renew joined one begun under an older generation: renew again at once, for the current session)
      if (e.superseded) { if (timer) clearTimer(timer); timer = setTimer(renewNow, 0); return; } // (one schedule, not two)
      if (needsPerson(e)) return lapse(lapseReasonOf(e));
      // (no answer, rate-limited, moving or switched off: try again later)
      const wait = e.retryMs ?? RENEW_RETRY_MS[Math.min(retry++, RENEW_RETRY_MS.length - 1)];
      timer = setTimer(renewNow, wait);
    }
  }
  if (!lapsed) { connectNow(); schedule(); }

  // (one attempt on the current connection, the refusal mapped)
  //  (stale: a refusal that needs the person, when a renew was answered after the attempt began (the renew itself may
  //  have been sent before it) and session.caps.write is true (a renew naming no caps leaves it as it was): it may
  //  predate that answer, so it doesn't lapse the session (#17691). It isn't known to be wrong: a later attempt decides,
  //  its refusal lapsing the session unless yet another renew is answered during it. A read-only session lapses at once,
  //  as ever. Counted per attempt, so the retry after a call's own renew starts afresh)
  const attempt = async (name, args) => {
    if (signedOut || lapsed || outElsewhere()) throw fault("AUTH_LAPSED", undefined, { reason: lapseReason });
    if (refusedN === connN) connectNow(); // (a new sign-in, with the current token, #22263)
    const g = gen, n = renewN, c = connN;
    try { return await conn[name](...args); } catch (e) {
      if (e?.signIn && c === connN) refusedN = c;
      const err = Object.assign(contractError(e), { conn: c }); // (conn: the connection that refused it)
      if (needsPerson(err) && live(g) && !lapsed && renewN !== n && session.caps.write) throw fault("OFFLINE", RENEWED, { stale: true });
      throw err;
    }
  };
  // (each call: one 30 s deadline over everything it does; an expired token or a stale placement renews (re-resolving
  //  the host), reconnects and retries once (the call was refused before it ran, so even writeIfUnchanged is safe to
  //  send again, and its compare-and-set holds); a refusal that needs the person lapses the session)
  //  (a stale refusal (attempt()) of a read is asked once more here, so the first open, which nothing retries, opens the
  //  file or lapses with the reason. Never a write: its edit may have been discarded meanwhile (Reload), which only the
  //  caller knows)
  const RETRIED = new Set(["TOKEN_EXPIRED", "PLACEMENT_STALE"]);
  const ASKED_AGAIN = new Set(["read", "versions"]);
  //  (`wanted`, a caller's own check of a write: asked before it is sent again, since the caller may have dropped it
  //  meanwhile (Reload discarded the edit) with the file back at the version it was based on, #22267)
  const call = (name, args, { wanted } = {}) => {
    // (past the deadline nothing more is sent: a retry after it could still act, an unlink after the caller saw OFFLINE)
    // (the clock decides, not only the timeout's callback: a refusal or a renew landing after the deadline but before
    //  that callback has run sends nothing more either, #6209; a monotonic clock, so a wall-clock step doesn't cut it short)
    let over = false;
    // (and the old renew's own timeout firing at the deadline, before the call's, mustn't let a renew or retry out after it)
    const end = elapsed() + CALL_TIMEOUT_MS, past = () => over || elapsed() >= end;
    return bounded((async () => {
    const g = gen;
    let again = ASKED_AGAIN.has(name);
    const ask = async () => {
      try { return await attempt(name, args); } catch (e) {
        if (!e.stale || !again || !live(g) || past()) throw e;
        again = false;
        return attempt(name, args);
      }
    };
    try {
      try { return await ask(); } catch (e) {
        if (!RETRIED.has(e.reason)) throw e;
        if (!live(g)) throw fault("AUTH_LAPSED", "signed out"); // (no renew after a sign-out)
        if (past()) throw fault("OFFLINE", "past the call's deadline"); // (nor after the caller saw OFFLINE, #6209)
        // (a renew begun before a re-auth and joined here is superseded: renew again, for the current session, once;
        //  not when the session has lapsed or been signed out meanwhile, here or in another tab (refused as attempt()
        //  refuses), and not past the deadline)
        try { await refresh(); } catch (r) {
          if (!r.superseded || !live(g)) throw r;
          if (signedOut || lapsed || outElsewhere()) throw fault("AUTH_LAPSED", undefined, { reason: lapseReason });
          if (past()) throw fault("OFFLINE", "past the call's deadline");
          await refresh();
        }
        if (!live(g)) throw fault("AUTH_LAPSED", "signed out");
        if (past()) throw fault("OFFLINE", "past the call's deadline");
        if (connN === e.conn) connectNow(); // (the renew kept the host: a fresh connection all the same)
        if (wanted && !wanted()) throw fault("OFFLINE", "no longer wanted");
        try { return await ask(); } catch (e2) {
          if (!RETRIED.has(e2.reason)) throw e2;
          throw fault("PROJECT_MOVING", e2.message, { reason: e2.reason, retryMs: e2.retryMs ?? DEFAULT_RETRY_MS });
        }
      }
    } catch (e) {
      if (live(g) && needsPerson(e) && !e.superseded) lapse(lapseReasonOf(e));
      // (a renew dropped because a re-auth or sign-out came first: signed out, AUTH_LAPSED; re-authenticated, the caller
      //  may simply call again)
      if (e.superseded) throw signedOut ? fault("AUTH_LAPSED", "signed out") : fault("OFFLINE", RENEWED);
      throw e;
    }
    })(), CALL_TIMEOUT_MS, name).catch((e) => { if (e?.timedOut) over = true; throw e; });
  };
  const conflict = (r) => { if (r?.ok === false) throw fault("CONFLICT", undefined, { version: r.conflict?.version ?? null }); return r; };
  const files = {
    projectId,
    read: (path) => call("read", [path]),
    versions: (paths) => call("versions", [paths]),
    // (opts.wanted: see call(); the connection gets it too, for a wire that sends a refused request again itself)
    async writeIfUnchanged(path, bytes, baseSha, opts) { const r = conflict(await call("writeIfUnchanged", opts ? [path, bytes, baseSha, opts] : [path, bytes, baseSha], opts)); return { version: r.version, sha256: r.sha256 }; },
    create: (path, bytes, opts) => call("create", opts ? [path, bytes, opts] : [path, bytes], opts),
    async list(dir) { const r = await call("list", [dir]); return r.entries ?? r; },
    async rename(from, to, opts) { conflict(await call("rename", [from, to, opts ?? {}])); },
    async trash(path, opts) { const r = conflict(await call("trash", [path, opts ?? {}])); return { trashedAs: r.trashed_as }; },
    async mkdir(path) { await call("mkdir", [path]); },
    async unlink(path) { await call("unlink", [path]); },
  };

  // (re-auth in place, 2.5. Each attempt, a blocked one included, makes a verifier of its own, synchronously, so reauth()
  //  opens its window inside the click. A popup's `closed` can't be trusted under
  //  COOP same-origin, so an attempt ends only on an exchange's answer, on sign-out, on REAUTH_WAIT_MS, or when a new
  //  click replaces it before any code arrived. Codes are taken one at a time, in order: a code another tab's re-auth
  //  asked for fails its verifier (CODE_INVALID) and this tab goes on waiting for its own.)
  let attemptNow = null; // {promise, resolve, reject, ch, queue, busy, timer, v}
  const endAttempt = (a, err) => {
    if (attemptNow !== a) return;
    attemptNow = null;
    a.ch.close(); clearTimer(a.timer);
    if (err) a.reject(err); else a.resolve();
  };
  const pump = async (a) => {
    if (a.busy || attemptNow !== a) return;
    const code = a.queue.shift();
    if (code === undefined) return;
    a.busy = true;
    const g = gen;
    try {
      const r = await post("/api/sagebrush/exchange", { code, verifier: a.v.verifier });
      if (attemptNow !== a || !live(g)) return;
      // (the same project and the same account, by id: wire contract v1.1 returns account.account_id; an answer
      //  without it is refused, 2.5)
      const id = r?.account?.account_id;
      if (r?.project?.id !== projectId || typeof id !== "string" || id !== accountId)
        return endAttempt(a, fault("AUTH_LAPSED", "another project or account"));
      const moved = adopt(r, false, true);
      gen++; // (a renew begun before this answer is dropped when it lands)
      lapsed = false; lapseReason = null; retry = 0;
      connectNow(); schedule(); // (connected before anyone hears of the move)
      endAttempt(a);
      if (moved) emit("placementChanged", cur.host.id);
      emit("reconnected");
    } catch (e) {
      if (attemptNow !== a) return;
      if (e.reason === "CODE_INVALID") return; // (another tab's code, or a stale one: keep waiting)
      endAttempt(a, fault("AUTH_LAPSED", e.message, { reason: e.reason ?? null }));
    } finally {
      a.busy = false;
      if (attemptNow === a && a.expired && !a.queue.length) endAttempt(a, fault("AUTH_LAPSED", "no code arrived"));
      else if (attemptNow === a) pump(a);
    }
  };
  const reauth = () => {
    if (signedOut) return Promise.reject(fault("AUTH_LAPSED", "signed out"));
    // (a code already in hand: that attempt's answer decides; otherwise a click starts afresh)
    if (attemptNow && (attemptNow.busy || attemptNow.queue.length)) return attemptNow.promise;
    if (attemptNow) endAttempt(attemptNow, fault("AUTH_LAPSED", "replaced by a new attempt"));
    const v = makeVerifier(o.crypto);
    const win = o.openWindow(`${hub}/sagebrush/open?project=${encodeURIComponent(projectId)}&path=${encodeURIComponent(cur.path ?? "")}&reauth=1&cc=${v.challenge}`);
    if (!win) return Promise.reject(fault("AUTH_LAPSED", "the window was blocked"));
    let resolve, reject;
    const promise = new Promise((y, n) => { resolve = y; reject = n; });
    const a = { promise, resolve, reject, v, queue: [], busy: false, ch: o.channel(`sb-cocalc:${projectId}`), timer: null };
    // (past REAUTH_WAIT_MS the attempt ends as soon as no code is in hand: at once, or when the exchange in flight fails)
    a.timer = setTimer(() => { a.expired = true; if (!a.busy && !a.queue.length) endAttempt(a, fault("AUTH_LAPSED", "no code arrived")); }, REAUTH_WAIT_MS);
    a.ch.onmessage = (m) => {
      const d = m?.data;
      // (only while this attempt is pending, and only a code for this project, 2.5)
      if (attemptNow !== a || d?.kind !== "reauth-code" || d.project !== projectId || typeof d.code !== "string" || d.code.length > 512) return;
      if (a.queue.length >= REAUTH_QUEUE_MAX) return;
      a.queue.push(d.code);
      pump(a);
    };
    attemptNow = a;
    return promise;
  };

  const session = {
    projectId,
    project: { id: projectId, title: cur.project.title },
    account: cur.account,
    // (as the last exchange answered: a re-auth may change them; a session whose exchange named none is writable, as
    //  in the fake)
    get caps() { return { write: cur?.caps?.write !== false }; },
    placementRevision: () => cur?.host?.id ?? null,
    on(event, cb) {
      if (!listeners[event]) throw fault("BAD_PATH", `no event ${event}`);
      listeners[event].add(cb);
      return () => listeners[event].delete(cb);
    },
    cocalcUrl: (path = "") => `${hub}/projects/${projectId}/files/${path.split("/").map(encodeURIComponent).join("/")}`,
    reauth,
    async signOut() {
      // (recorded for tabs that miss the broadcast (asleep, discarded, closed and restored), then broadcast to the
      //  project's other tabs, then gone here: every tab of the project is signed out, #6318)
      if (!signedOut) {
        const t = String(now());
        // (a record written: false when storage refuses it (a full quota) or throws)
        const put = (k, v = t) => { try { return o.shared?.setItem(k, v) !== false; } catch { return false; } };
        const drop = (k) => { try { o.shared?.removeItem?.(k); } catch {} };
        const read = (k) => { try { return Number(o.shared?.getItem(k)) || 0; } catch { return 0; } };
        // (an every-tab sign-out the project-wide record still holds (its time isn't the any-account record's: an
        //  earlier quota fallback whose every-tab record didn't fit, or an earlier version's sign-out) is carried into
        //  the every-tab record before anything is overwritten, so this sign-out never hides it (#12902, a Codex
        //  review); refused, this sign-out falls back to every tab too, which keeps it in the project-wide record)
        const pending = read(LEGACY_OUT_KEY(projectId));
        const carried = !(pending > 0 && pending !== read(ANY_OUT_KEY(projectId)) && pending > read(ALL_OUT_KEY(projectId))) || put(ALL_OUT_KEY(projectId), String(pending));
        // (first the project-wide record an earlier version reads (an overwrite of a small key, so the likeliest to fit),
        //  then this account's and the any-account record; a sign-out is never lost to a full storage (a coordinator
        //  check): if any of them is refused, it's a sign-out of every tab of the project: the per-account and
        //  any-account records go (room freed, and every tab then honors the project-wide record, its time no longer
        //  the any-account one's), the project-wide record is written again (first: it reaches tabs of either version),
        //  then the every-tab record (so a later sign-out of another account, which makes the project-wide and
        //  any-account times equal again, never hides this one: #12902), and the broadcast names no account)
        const everywhere = !(carried && put(LEGACY_OUT_KEY(projectId)) && put(OUT_KEY(projectId, accountId)) && put(ANY_OUT_KEY(projectId)));
        if (everywhere) {
          drop(ANY_OUT_KEY(projectId)); drop(OUT_KEY(projectId, accountId));
          put(LEGACY_OUT_KEY(projectId));
          put(ALL_OUT_KEY(projectId));
        }
        try { peers.postMessage(everywhere ? { kind: "signed-out", project: projectId } : { kind: "signed-out", project: projectId, account: accountId ?? "unknown" }); } catch {}
      }
      endHere(false);
    },
    get path() { return cur?.path ?? ""; },
    /** When this session began (ms): drafts are kept only for a session begun after the last sign-out. */
    get since() { return cur?.since ?? 0; },
    get lapsed() { return lapsed || signedOut; },
    get lapseReason() { return lapseReason; },
  };
  return { files, session };
}
