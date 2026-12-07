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
//   const r = await openSession({ hub, location, history, storage, fetch, channel, connect, openWindow, ... })
//   r.handedOff: a re-auth landing that passed its code to the waiting tab (the caller closes the window);
//   else { files, session } as in the fake, plus session.reauth() (call it inside a click: it opens a window).

import { contractError } from "./errors.js";

export const RENEW_LEAD_MS = 60_000; // (renew at exp - 60 s, 2.4)
export const CALL_TIMEOUT_MS = 30_000; // (one timeout per call: OFFLINE past it)
export const RENEW_RETRY_MS = [1000, 5000, 15_000, 60_000]; // (a renew that got no answer, then every minute)
const STORE_KEY = "sb-cocalc-session";

const fault = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The landing fragment's fields ({code, project, path, reauth}), or null when there is no code. */
export function readFragment(hash) {
  const p = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
  const code = p.get("code");
  if (!code || code.length > 512) return null;
  return { code, project: p.get("project") ?? "", path: p.get("path") ?? "", reauth: p.get("reauth") === "1" };
}

/** A fresh re-auth verifier and its challenge, base64url(sha256(verifier)) (2.5 step 1). */
export async function makeVerifier(c = globalThis.crypto) {
  const v = b64u(c.getRandomValues(new Uint8Array(32)));
  const cc = b64u(new Uint8Array(await c.subtle.digest("SHA-256", new TextEncoder().encode(v))));
  return { verifier: v, challenge: cc };
}

/**
 * Lands the page and opens its session. o: { hub (cocalc.ai's origin), location, history, storage (sessionStorage),
 * fetch, channel (name -> a BroadcastChannel), connect ({host, token: () => string, projectId}) -> {call, close},
 * openWindow (url -> a window or null), now (ms), setTimer/clearTimer, crypto }.
 */
export async function openSession(o) {
  const now = o.now ?? (() => Date.now());
  const setTimer = o.setTimer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t));
  const hub = o.hub ?? "https://cocalc.ai";
  // (the token goes to whatever host the hub names, so only an https host under the hub's own domain is accepted)
  const hubHost = new URL(hub).hostname;
  const hostOk = (h) => {
    try { const u = new URL(h?.connect_url); return u.protocol === "https:" && (u.hostname === hubHost || u.hostname.endsWith(`.${hubHost}`)); }
    catch { return false; }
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

  const post = async (path, body, bearer) => {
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
  };

  // (what one exchange or renew gives; the token itself only in `cur` and sessionStorage)
  let cur = null; // {token, exp_ms, sid, project, account, host, path}
  const adopt = (r, first) => {
    if (!r || typeof r.token !== "string" || !Number.isFinite(r.exp)) throw fault("OFFLINE", "malformed answer");
    if (r.host !== undefined && !hostOk(r.host)) throw fault("OFFLINE", "a host outside the hub's domain", { reason: "HOST_REFUSED" });
    // (exp is ms since the epoch; a renew answers only token, exp and host, so the rest carries over)
    const next = { token: r.token, exp_ms: r.exp, sid: r.sid ?? cur?.sid, project: r.project ?? cur?.project,
      account: r.account ?? cur?.account, host: r.host ?? cur?.host, path: first ? r.path ?? frag?.path ?? "" : cur?.path };
    const hostMoved = cur && next.host?.id !== cur.host?.id;
    cur = next;
    o.storage.setItem(STORE_KEY, JSON.stringify(cur));
    return hostMoved;
  };

  let startLapsed = false, startReason = null;
  // (a first-open code, or a reload of this tab: the stored token renews even when expired, while its sid lives)
  if (frag) adopt(await post("/api/sagebrush/exchange", { code: frag.code }), true);
  else {
    let saved = null;
    try { saved = JSON.parse(o.storage.getItem(STORE_KEY) ?? "null"); } catch { /* (unreadable: none) */ }
    if (!saved?.token) throw fault("AUTH_LAPSED", "no code and no session in this tab");
    cur = saved;
    // (a dead sid: the session opens lapsed, so the page can offer Reconnect; anything else is thrown)
    try { adopt(await post("/api/sagebrush/renew", {}, cur.token), false); } catch (e) {
      if (e.code !== "AUTH_LAPSED" && e.code !== "ARCHIVED") throw e;
      startLapsed = true; startReason = e.reason ?? null;
    }
  }
  const projectId = cur.project.id;

  const listeners = { authLapse: new Set(), reconnected: new Set(), placementChanged: new Set() };
  const emit = (ev, ...a) => { for (const cb of [...listeners[ev]]) { try { cb(...a); } catch { /* (a listener's own error) */ } } };
  let lapsed = startLapsed, signedOut = false, timer = null, retry = 0;
  let conn = null;
  let lapseReason = startLapsed ? startReason : null;
  const connectNow = () => { conn?.close(); conn = o.connect({ host: cur.host, token: () => cur?.token, projectId }); };

  // (the person must act: a dead sid, no longer a collaborator, exam mode, archived; `reason` says which)
  const lapse = (reason) => {
    if (lapsed || signedOut) return;
    lapsed = true; lapseReason = reason ?? null;
    if (timer) clearTimer(timer), (timer = null);
    emit("authLapse", { reason: lapseReason });
  };
  const needsPerson = (e) => e.code === "AUTH_LAPSED" || e.code === "ARCHIVED";
  const schedule = () => {
    if (timer) clearTimer(timer);
    timer = setTimer(renewNow, Math.max(0, cur.exp_ms - RENEW_LEAD_MS - now()));
  };
  // (one renew; `reconnect` also when the host didn't change: a stale placement on the same host)
  let renewing = null;
  const refresh = (reconnect) => (renewing ??= (async () => {
    try {
      const moved = adopt(await post("/api/sagebrush/renew", {}, cur.token), false);
      retry = 0;
      if (moved || reconnect) connectNow();
      if (moved) emit("placementChanged", cur.host.id);
      schedule();
    } finally { renewing = null; }
  })());
  async function renewNow() {
    timer = null;
    if (signedOut || lapsed) return;
    try { await refresh(false); } catch (e) {
      if (needsPerson(e)) return lapse(e.reason);
      // (no answer, rate-limited or moving: try again, sooner than the token's end while there is time)
      const wait = e.retryMs ?? RENEW_RETRY_MS[Math.min(retry++, RENEW_RETRY_MS.length - 1)];
      timer = setTimer(renewNow, wait);
    }
  }
  if (!lapsed) { connectNow(); schedule(); }

  // (one attempt: one timeout, the refusal mapped)
  const attempt = async (name, args) => {
    let t;
    const timeout = new Promise((_, rej) => { t = setTimer(() => rej(fault("OFFLINE", "timed out")), CALL_TIMEOUT_MS); });
    try { return await Promise.race([conn[name](...args), timeout]); }
    catch (e) { throw e?.code === "OFFLINE" && e.message === "timed out" ? e : contractError(e); }
    finally { clearTimer(t); }
  };
  // (each call: an expired token or a stale placement renews (re-resolving the host), reconnects and retries once; the
  //  call was refused before it ran, so even writeIfUnchanged is safe to send again, and its compare-and-set holds)
  const call = async (name, args) => {
    if (signedOut || lapsed) throw fault("AUTH_LAPSED", undefined, { reason: lapseReason });
    try { return await attempt(name, args); } catch (e) {
      if (e.reason !== "TOKEN_EXPIRED" && e.reason !== "PLACEMENT_STALE") throw e;
      try { await refresh(true); } catch (r) { if (needsPerson(r)) lapse(r.reason); throw r; }
      return attempt(name, args);
    }
  };
  const conflict = (r) => { if (r?.ok === false) throw fault("CONFLICT", undefined, { version: r.conflict?.version ?? null }); return r; };
  const files = {
    read: (path) => call("read", [path]),
    versions: (paths) => call("versions", [paths]),
    async writeIfUnchanged(path, bytes, baseSha) { const r = conflict(await call("writeIfUnchanged", [path, bytes, baseSha])); return { version: r.version, sha256: r.sha256 }; },
    create: (path, bytes) => call("create", [path, bytes]),
    async list(dir) { const r = await call("list", [dir]); return r.entries ?? r; },
    async rename(from, to, opts) { conflict(await call("rename", [from, to, opts ?? {}])); },
    async trash(path, opts) { const r = conflict(await call("trash", [path, opts ?? {}])); return { trashedAs: r.trashed_as }; },
    async mkdir(path) { await call("mkdir", [path]); },
    async unlink(path) { await call("unlink", [path]); },
  };

  // (re-auth in place, 2.5: the verifier is made ahead, so reauth() can open its window inside the click)
  let pendingV = await makeVerifier(o.crypto);
  let waiting = null; // {resolve, reject, ch, win, poll}
  const reauth = () => {
    if (signedOut) return Promise.reject(fault("AUTH_LAPSED", "signed out"));
    if (waiting) return waiting.promise;
    const v = pendingV;
    const url = `${hub}/sagebrush/open?project=${encodeURIComponent(projectId)}&path=${encodeURIComponent(cur.path ?? "")}&reauth=1&cc=${v.challenge}`;
    const win = o.openWindow(url);
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    if (!win) return Promise.reject(fault("AUTH_LAPSED", "the window was blocked"));
    const ch = o.channel(`sb-cocalc:${projectId}`);
    const done = (err) => {
      ch.close(); if (waiting?.poll) clearTimer(waiting.poll);
      waiting = null;
      makeVerifier(o.crypto).then((n) => { pendingV = n; });
      if (err) reject(err); else resolve();
    };
    waiting = { promise, poll: null, done };
    ch.onmessage = async (m) => {
      const d = m?.data;
      // (only while this re-auth is pending, and only a code for this project, 2.5)
      if (!waiting || waiting.claimed || d?.kind !== "reauth-code" || d.project !== projectId || typeof d.code !== "string") return;
      waiting.claimed = true; // (before the exchange's await: a second quick code isn't exchanged too)
      try {
        const r = await post("/api/sagebrush/exchange", { code: d.code, verifier: v.verifier });
        // (the same project and the same account, by id: wire contract v1.1 returns account.account_id; an answer
        //  without it is refused, 2.5)
        const id = r?.account?.account_id;
        if (r?.project?.id !== projectId || typeof id !== "string" || id !== cur.account?.account_id)
          return done(fault("AUTH_LAPSED", "another project or account"));
        const moved = adopt(r, false);
        lapsed = false; lapseReason = null;
        if (moved) emit("placementChanged", cur.host.id);
        connectNow(); schedule();
        done();
        emit("reconnected");
      } catch (e) { done(fault("AUTH_LAPSED", e.message, { reason: e.reason ?? null })); }
    };
    // (the window closed without a code: the re-auth failed, and the bar stays)
    const check = () => { if (!waiting) return; if (win.closed) return setTimer(() => waiting && done(fault("AUTH_LAPSED", "the window was closed")), 2000); waiting.poll = setTimer(check, 500); };
    waiting.poll = setTimer(check, 500);
    return promise;
  };

  const session = {
    projectId,
    project: { id: projectId, title: cur.project.title },
    account: cur.account,
    caps: { write: cur.caps?.write ?? true },
    placementRevision: () => cur?.host?.id ?? null,
    on(event, cb) {
      if (!listeners[event]) throw fault("BAD_PATH", `no event ${event}`);
      listeners[event].add(cb);
      return () => listeners[event].delete(cb);
    },
    cocalcUrl: (path = "") => `${hub}/projects/${projectId}/files/${path.split("/").map(encodeURIComponent).join("/")}`,
    reauth,
    async signOut() {
      signedOut = true;
      if (timer) clearTimer(timer), (timer = null);
      conn?.close(); conn = null;
      cur = null;
      o.storage.removeItem(STORE_KEY);
      if (waiting) waiting.done(fault("AUTH_LAPSED", "signed out"));
    },
    get path() { return cur?.path ?? ""; },
    get lapsed() { return lapsed || signedOut; },
    get lapseReason() { return lapseReason; },
  };
  return { files, session };
}
