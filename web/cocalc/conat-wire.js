// conat-wire: a small, standalone client for CoCalc's conat request/reply wire, enough for a page (or a native app) to
// call a project's file service. It follows web/cocalc/conat-wire-spec-v1.md (cocalc-ai @ 88f576c170, spec sha256
// prefix 528ad0ca12f6bbbb), section by section (§n below). Sagebrush owns it; CoCalc's own conformance test runs a
// reference client to the same spec against a real host, so either side catches drift.
//
// Environment-neutral by design: the core touches no window, document, location, crypto.subtle or Buffer. The
// transport is injected (a socket.io-client `io` factory, or an already-built socket-like object), and so are timers
// and randomness (defaults from globalThis). Messages are MessagePack (./msgpack-lite.js, dependency-free).
//
// API
//   const wire = connectWire({connectUrl, token, io | socket, onStatus?, timers?, random?, now?})
//   await wire.ready()                                  -> the server's info (resolves once signed in and subscribed)
//   await wire.request(subject, method, args, {timeoutMs?, signal?})   -> the decoded reply value
//   wire.close()
//   const fs = fsCalls(wire, projectId)                 -> the §5 file calls on `fs.project-<projectId>`
// Errors are WireError {code, message, sent, retry_after_ms?, ...error_attrs}:
//   - OFFLINE, sent false: the request never left (not connected in time, closed before sending, a refused publish);
//   - UNKNOWN_OUTCOME, sent true: the whole request was published and no answer came (timeout, disconnect, close,
//     abort); it may or may not have run, so re-check before retrying anything that isn't a compare-and-swap;
//   - the service's own codes (ENOENT, EEXIST, ETAG_MISMATCH, EACCES, EDQUOT, ...) with sent true;
//   - a sign-in refusal (TOKEN_EXPIRED, PLACEMENT_STALE, EXAM_MODE, 429) from §1, sent false.

import { decode, encode } from "./msgpack-lite.js";

export const SPEC_VERSION = "conat-wire-spec-v1";
export const DEFAULT_TIMEOUT_MS = 5 * 60_000; // (fsClient's own, §3)
export const PARTIAL_MAX_MS = 120_000; // (a partial reply older than this is dropped, §4)
export const WAIT_FOR_INTEREST_MS = 90_000; // (§3: at most this long)
const RID = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // (names.ts:25-39)
const ADMISSION_RETRIES = 3;

/**
 * @typedef {object} SocketLike  what conat-wire needs of a socket (socket.io-client's Socket has all of it)
 * @property {(event: string, cb: (...a: any[]) => void) => any} on
 * @property {(event: string, cb?: (...a: any[]) => void) => any} off
 * @property {(event: string, ...a: any[]) => Promise<any>} emitWithAck
 * @property {() => any} disconnect
 * @property {boolean} [connected]
 */

/**
 * @typedef {object} WireOptions
 * @property {string} connectUrl  the host's connect_url (from the hub's exchange/renew)
 * @property {string | (() => string)} token  the page token, or a getter (read at each (re)connect)
 * @property {(origin: string, options: object) => SocketLike} [io]  a socket.io-client `io` factory
 * @property {SocketLike} [socket]  an already-built socket (then `io` is not used)
 * @property {(s: "connecting" | "connected" | "disconnected") => void} [onStatus]
 * @property {{setTimeout: Function, clearTimeout: Function}} [timers]
 * @property {() => number} [random]  in [0, 1)
 * @property {() => number} [now]  ms
 */

/** A refusal or failure, with the spec's code and whether the request was sent. */
export class WireError extends Error {
  /** @param {string | number} code @param {string} [message] @param {object} [extra] */
  constructor(code, message, extra = {}) {
    super(message || String(code));
    /** @type {string | number} */ this.code = code;
    /** @type {boolean} */ this.sent = false;
    Object.assign(this, extra);
  }
}

/**
 * The socket.io origin and path for a connect_url (§1: the URL's origin; its path without a trailing "/", plus "/conat").
 * @param {string} connectUrl
 * @returns {{origin: string, path: string}}
 */
export function socketTarget(connectUrl) {
  const u = new URL(connectUrl);
  return { origin: u.origin, path: `${u.pathname.replace(/\/+$/, "")}/conat` };
}

/**
 * Connect to a host's conat server.
 * @param {WireOptions} o
 */
export function connectWire(o) {
  const timers = o.timers ?? { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) };
  const random = o.random ?? Math.random;
  const now = o.now ?? Date.now;
  const tokenOf = typeof o.token === "function" ? o.token : () => o.token;
  const rid = () => { let s = ""; for (let i = 0; i < 10; i++) s += RID[Math.floor(random() * RID.length)]; return s; };
  const status = (s) => { try { o.onStatus?.(s); } catch { /* (the caller's own error) */ } };

  let socket = o.socket;
  if (!socket) {
    if (typeof o.io !== "function") throw new TypeError("connectWire: an io factory or a socket is required");
    const { origin, path } = socketTarget(o.connectUrl);
    // (§1: websocket only; the bearer in the handshake's auth, read again at each reconnect; no cookies)
    socket = o.io(origin, { path, transports: ["websocket"], withCredentials: false, auth: (cb) => cb({ bearer: tokenOf() }) });
  }
  status("connecting");

  let closed = false, info = null, inbox = null, inboxPrefix = null, gen = 0;
  // (signed in: this connection's inbox subscription was acked; nothing is published before that, §2)
  let signedIn = false, everSignedIn = false;
  // (a sign-in refusal (§1 user.error) is sticky: every later ready() and request gets it, until a new sign-in;
  //  marked `signIn`, so the session makes a new connection for its next call, #22263)
  let refusal = null;
  /** waiters for sign-in (ready() calls and requests not yet sending): {ok, fail}; removed when they settle */
  const waiters = new Set();
  /** pending requests by reply subject */
  const pending = new Map();
  /** partial replies by message id: {chunks, last, at} */
  const incoming = new Map();
  /** admission backoffs in progress: {cancel} (abort and close end them at once) */
  const backoffs = new Set();
  let sweepTimer = null;

  const wake = () => { for (const w of [...waiters]) w.ok(info); };
  const failWaiters = (e) => { for (const w of [...waiters]) w.fail(e); };

  // §1 "info": ack first, then read it; a refusal carries user.error and user.code (the server then disconnects)
  const onInfo = async (data, ack) => {
    try { if (typeof ack === "function") ack(); } catch { /* (an ack that throws changes nothing here) */ }
    if (closed) return;
    const g = ++gen;
    signedIn = false;
    const user = data?.user;
    if (user?.error) {
      refusal = new WireError(user.code ?? "AUTH", String(user.error), { sent: false, signIn: true });
      failWaiters(refusal);
      status("disconnected");
      return;
    }
    const prefix = user?.page_reply_prefix;
    if (typeof prefix !== "string" || !prefix) {
      refusal = new WireError("PROTOCOL", "the host gave no reply prefix for this page", { sent: false, signIn: true });
      failWaiters(refusal);
      return;
    }
    // (§2: the prefix is stable for the session (the host derives it from the token's sid), so the SAME inbox is
    //  re-subscribed after a reconnect, and a request in flight still gets its reply. A different prefix is a new
    //  session: the old inbox is dropped, and what was pending on it fails as an unknown outcome.)
    if (inbox && inboxPrefix !== prefix) {
      socket.off(`${inbox}.*`, onDelivery);
      for (const req of [...pending.values()]) req.lost("a new session: the reply can't come", true);
      inbox = null;
    }
    if (!inbox) { inbox = `${prefix}.${rid()}`; inboxPrefix = prefix; }
    socket.off(`${inbox}.*`, onDelivery);
    socket.on(`${inbox}.*`, onDelivery);
    let ackSub;
    try { ackSub = await socket.emitWithAck("subscribe", { subject: `${inbox}.*`, queue: rid() }); } catch (err) { ackSub = { error: String(err?.message ?? err), code: "OFFLINE" }; }
    if (g !== gen || closed) return;
    if (ackSub?.error || (ackSub?.status !== "added" && ackSub?.status !== "already-added")) {
      refusal = new WireError(ackSub?.code ?? "SUBSCRIBE", String(ackSub?.error ?? "the inbox subscription was refused"), { sent: false, signIn: true });
      failWaiters(refusal);
      return;
    }
    info = data; refusal = null; signedIn = true; everSignedIn = true;
    status("connected");
    wake();
  };
  const onDisconnect = (reason) => {
    if (closed) return;
    gen++;
    signedIn = false;
    // (packets socket.io buffered while disconnected would go out on the next connection before its inbox is
    //  subscribed: dropped, so nothing is ever published before the subscription is acked, §2)
    if (Array.isArray(socket.sendBuffer)) socket.sendBuffer.length = 0;
    status("disconnected");
    // (the caller may close() from its own onStatus: then close() has ended everything, and nothing reconnects)
    if (closed) return;
    // (a request whose whole message wasn't published can't have run: it fails now, OFFLINE. One fully published
    //  keeps waiting: the responder retries its reply once we're back, so only its own deadline ends it.)
    for (const req of [...pending.values()]) if (!req.sentWhole()) req.lost("disconnected before the request was sent");
    // (the lease: the host disconnects when the page token expires; socket.io doesn't reconnect after a server
    //  disconnect, so reconnect here, and the handshake reads the renewed token from the getter. Never after a
    //  sign-in refusal: that stays until the caller makes a new connection.)
    if (reason === "io server disconnect" && everSignedIn && !refusal && typeof socket.connect === "function") {
      try { socket.connect(); } catch { /* (the next attempt is the caller's) */ }
    }
  };

  // §4: reassemble per message id; deliver the first complete message for its reply subject
  const sweep = () => {
    const t = now();
    for (const [k, p] of incoming) if (t - p.at > PARTIAL_MAX_MS) incoming.delete(k);
    if (sweepTimer != null) { timers.clearTimeout(sweepTimer); sweepTimer = null; }
    // (a partial message is freed at 120 s even if nothing else arrives)
    if (incoming.size && !closed) {
      const oldest = Math.min(...[...incoming.values()].map((p) => p.at));
      sweepTimer = timers.setTimeout(sweep, Math.max(0, oldest + PARTIAL_MAX_MS + 1 - t));
    }
  };
  const onDelivery = (msg) => {
    const subject = msg?.subject, data = msg?.data;
    if (!Array.isArray(data)) return;
    const [id, seq, done, encoding, buffer, headers] = data;
    const t = now();
    for (const [k, p] of incoming) if (t - p.at > PARTIAL_MAX_MS) incoming.delete(k);
    let p = incoming.get(id);
    if (!p) {
      if (seq !== 0) return; // (the first chunk is missing: dropped)
      p = { chunks: [], last: -1, at: t };
      incoming.set(id, p);
    }
    if (seq !== p.last + 1) { incoming.delete(id); sweep(); return; } // (out of order: the whole message is dropped)
    p.last = seq;
    p.chunks.push(buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer);
    if (!done) { sweep(); return; }
    incoming.delete(id);
    sweep();
    const req = pending.get(subject);
    if (!req) return;
    req.answer({ encoding, raw: concat(p.chunks), headers });
  };

  socket.on("info", onInfo);
  socket.on("disconnect", onDisconnect);

  /** Wait until signed in, or until `until` (ms) / abort / close; resolves true, or rejects with the reason. */
  function signedInBy(until, signal) {
    if (closed) return Promise.reject(new WireError("OFFLINE", "closed", { sent: false }));
    if (refusal) return Promise.reject(refusal);
    if (signedIn) return Promise.resolve(true);
    return new Promise((resolve, reject) => {
      let timer = null;
      const w = {
        ok: () => { done(); resolve(true); },
        fail: (e) => { done(); reject(e); },
      };
      const onAbort = () => w.fail(new WireError("OFFLINE", "aborted", { sent: false }));
      // (settled any way: removed, so nothing keeps the request's payload alive)
      const done = () => { waiters.delete(w); if (timer != null) timers.clearTimeout(timer); signal?.removeEventListener?.("abort", onAbort); };
      waiters.add(w);
      if (until != null) timer = timers.setTimeout(() => w.fail(new WireError("OFFLINE", "not signed in in time", { sent: false })), Math.max(0, until - now()));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener?.("abort", onAbort, { once: true });
    });
  }

  /** An admission backoff that abort and close end at once (the service refused admission: nothing ran). */
  function backoff(ms, signal) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const b = {
        cancel: (why) => { finish(); reject(new WireError("OFFLINE", why, { sent: false })); },
      };
      const onAbort = () => b.cancel("aborted");
      const finish = () => { backoffs.delete(b); if (timer != null) timers.clearTimeout(timer); signal?.removeEventListener?.("abort", onAbort); };
      if (signal?.aborted) return b.cancel("aborted");
      backoffs.add(b);
      signal?.addEventListener?.("abort", onAbort, { once: true });
      timer = timers.setTimeout(() => { finish(); resolve(); }, ms);
    });
  }

  /**
   * One request: the message published in chunks, the reply awaited on this connection's inbox.
   * @param {string} subject
   * @param {string} method
   * @param {any[]} args
   * @param {{timeoutMs?: number, signal?: AbortSignal, wanted?: () => boolean}} [opts]
   * @returns {Promise<any>}
   */
  async function request(subject, method, args, opts = {}) {
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const deadline = now() + timeoutMs;
    // (§3: trailing undefined arguments are left out, so they aren't sent as nil)
    const a = [...args];
    while (a.length && a[a.length - 1] === undefined) a.pop();
    const raw = encode([method, a]);
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(subject, raw, deadline, opts.signal);
      } catch (e) {
        // (§4 busy: an admission refusal ran nothing, so it is retried, at most 3 times, never past the deadline;
        //  an abort or close during the wait ends it at once, OFFLINE)
        const retryMs = Number(e?.retry_after_ms);
        if ((e?.code === 429 || e?.code === "429") && e?.admission && attempt < ADMISSION_RETRIES && Number.isFinite(retryMs)) {
          const wait = Math.min(5000, retryMs * (attempt + 1)) + Math.floor(random() * 250);
          if (now() + wait >= deadline) throw e;
          if (closed) throw new WireError("OFFLINE", "closed", { sent: false });
          await backoff(wait, opts.signal);
          if (opts.wanted && !opts.wanted()) throw e; // (a write its caller dropped meanwhile isn't sent again, #22267)
          continue;
        }
        throw e;
      }
    }
  }

  function once(subject, raw, deadline, signal) {
    return new Promise((resolve, reject) => {
      let finished = false, sentWhole = false, timer = null, reply = null;
      const finish = (fn, v) => {
        if (finished) return;
        finished = true;
        if (timer != null) timers.clearTimeout(timer);
        signal?.removeEventListener?.("abort", onAbort);
        if (reply) pending.delete(reply);
        fn(v);
      };
      // (no answer: once the whole message has gone out it may have run; before that, it didn't)
      const lost = (why, unknown = false) => finish(reject, sentWhole || unknown
        ? new WireError("UNKNOWN_OUTCOME", why, { sent: true, unknownOutcome: true })
        : new WireError("OFFLINE", why, { sent: false }));
      const onAbort = () => lost("aborted");
      if (signal?.aborted) return lost("aborted");
      if (now() >= deadline) return lost("past the deadline");
      signal?.addEventListener?.("abort", onAbort, { once: true });
      timer = timers.setTimeout(() => lost("no answer in time"), Math.max(0, deadline - now()));
      const answer = ({ encoding, raw: body, headers }) => {
        if (headers?.error) return finish(reject, errorOf(headers));
        if (encoding !== 0) return finish(reject, new WireError("PROTOCOL", `unsupported encoding ${encoding}`, { sent: true }));
        // (an empty body isn't a value: a nil reply is the one byte c0)
        if (!body?.length) return finish(reject, new WireError("PROTOCOL", "an empty reply", { sent: true }));
        try { finish(resolve, decode(body)); } catch (err) { finish(reject, new WireError("PROTOCOL", String(err?.message ?? err), { sent: true })); }
      };
      // (may this request publish now? signed in on this very connection, not finished, not past the deadline)
      const mayPublish = (g) => !finished && !closed && signedIn && g === gen && socket.connected !== false && now() < deadline;
      (async () => {
        try { await signedInBy(deadline, signal); } catch (e) { return finish(reject, e instanceof WireError ? e : new WireError("OFFLINE", String(e?.message ?? e), { sent: false })); }
        if (finished) return;
        const g = gen;
        if (!mayPublish(g)) return lost("not signed in on this connection, or past the deadline");
        reply = `${inbox}.${rid()}`;
        pending.set(reply, { answer, lost, sentWhole: () => sentWhole });
        // §3: chunks in order, one acked publish each; the reply header only on the last chunk. Each publish() is the
        // WHOLE message under a NEW id: a retry never reuses an id, so an earlier partial attempt (refused, e.g. a
        // publish-ack 429, surfaced with its retryMs and not retried here) never combines with it at the receiver.
        const size = Math.max(1000, (info?.max_payload ?? 1_000_000) - 100_000);
        const publish = async () => {
          const id = rid();
          for (let i = 0, seq = 0; i < raw.length; i += size, seq++) {
            if (finished) return { stop: true };
            if (!mayPublish(g)) { sentWhole = false; return { error: new WireError("OFFLINE", now() >= deadline ? "past the deadline" : "the connection changed before the request was sent", { sent: false }) }; }
            const done = i + size >= raw.length ? 1 : 0;
            const v = [subject, id, seq, done, 0, raw.slice(i, i + size)];
            if (done) { v.push({ "CN-Reply": reply }); sentWhole = true; }
            let ack;
            try { ack = await socket.emitWithAck("publish", v); } catch (err) { return { error: new WireError(done ? "UNKNOWN_OUTCOME" : "OFFLINE", String(err?.message ?? err), { sent: !!done, unknownOutcome: !!done }) }; }
            if (ack?.error) {
              // (a refused chunk: the message never completes, so nothing ran; the receiver drops the partial)
              sentWhole = false;
              return { error: new WireError(ack.code ?? "PUBLISH", String(ack.error), { sent: false, ...(Number.isFinite(ack.retryMs) ? { retry_after_ms: ack.retryMs } : {}) }) };
            }
            // (§3: count 0 on ANY chunk: nobody is serving the subject; this attempt stops here)
            if (ack?.count === 0) { sentWhole = false; return { count: 0 }; }
            if (done) return { count: ack?.count };
          }
          return { count: 0 };
        };
        let r = await publish();
        if (r.stop || finished) return;
        if (r.error) return finish(reject, r.error);
        if (r.count === 0) {
          // (§3: nobody serves the subject yet: wait for interest once, then publish the whole message again, under a
          //  new id; else 503)
          let w;
          try { w = await socket.emitWithAck("wait-for-interest", { subject, timeout: Math.min(WAIT_FOR_INTEREST_MS, Math.max(0, deadline - now())) }); } catch { w = false; }
          if (finished) return;
          if (!w || w?.error) return finish(reject, new WireError(503, "no service for this subject", { sent: false }));
          r = await publish();
          if (r.stop || finished) return;
          if (r.error) return finish(reject, r.error);
          if (r.count === 0) return finish(reject, new WireError(503, "no service for this subject", { sent: false }));
        }
      })().catch((err) => lost(String(err?.message ?? err)));
    });
  }

  return {
    /** @returns {Promise<object>} the server's info, once signed in and subscribed (a sign-in refusal rejects, sticky) */
    ready: () => signedInBy(null).then(() => info),
    request,
    /** @returns {object | null} */
    info: () => info,
    /** For tests: what the client is holding (pending requests, sign-in waiters, partial replies, backoffs). */
    _held: () => ({ pending: pending.size, waiters: waiters.size, incoming: incoming.size, backoffs: backoffs.size }),
    /** Close: every call in flight ends now (sent whole: UNKNOWN_OUTCOME; not yet: OFFLINE). */
    close() {
      if (closed) return;
      closed = true;
      for (const req of [...pending.values()]) req.lost("closed");
      pending.clear();
      incoming.clear();
      if (sweepTimer != null) { timers.clearTimeout(sweepTimer); sweepTimer = null; }
      failWaiters(new WireError("OFFLINE", "closed", { sent: false }));
      for (const b of [...backoffs]) b.cancel("closed");
      socket.off("info", onInfo);
      socket.off("disconnect", onDisconnect);
      if (inbox) socket.off(`${inbox}.*`, onDelivery);
      try { socket.disconnect(); } catch { /* (already gone) */ }
      status("disconnected");
    },
  };
}

/** §4: the error a reply's headers carry (conat's headerToError: message, every error_attrs key, then headers.code). */
export function errorOf(headers) {
  const msg = typeof headers.error === "string" ? headers.error.trim() : String(headers.error ?? "");
  const e = new WireError(undefined, msg || "error", { sent: true });
  e.code = undefined;
  const attrs = headers.error_attrs;
  if (attrs && typeof attrs === "object") for (const k of Object.keys(attrs)) if (k !== "sent" && k !== "__proto__") e[k] = attrs[k];
  if (e.code === undefined && headers.code != null) e.code = headers.code;
  // (an admission refusal: 429 with retry_after_ms; the call didn't run)
  if ((e.code === 429 || e.code === "429") && e.retry_after_ms != null) e.admission = true;
  return e;
}

function concat(chunks) {
  if (chunks.length === 1) return chunks[0];
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// ---- §5: the file calls a page may make

const S_IFMT = 0o170000, S_IFDIR = 0o040000, S_IFREG = 0o100000, S_IFLNK = 0o120000;
const DIRENT = { 1: "file", 2: "dir", 3: "symlink" }; // (libuv's dirent types, fs.ts:823-833)

/** @param {number} mode @returns {"file" | "dir" | "symlink" | "other"} */
export function typeOfMode(mode) {
  const t = Number(mode) & S_IFMT;
  return t === S_IFREG ? "file" : t === S_IFDIR ? "dir" : t === S_IFLNK ? "symlink" : "other";
}

/**
 * @typedef {object} FileStat
 * @property {"file" | "dir" | "symlink" | "other"} type
 * @property {number} size
 * @property {number} mtimeMs  sub-millisecond float
 * @property {number | bigint} ino
 * @property {number} mode
 */

/**
 * The §5 file calls on `fs.project-<projectId>`. Each returns the call's value or throws a WireError.
 * @param {{request: Function}} wire
 * @param {string} projectId
 * @param {{timeoutMs?: number}} [opts]
 */
export function fsCalls(wire, projectId, opts = {}) {
  const subject = `fs.project-${projectId}`;
  const call = (method, args, o) => wire.request(subject, method, args, { timeoutMs: opts.timeoutMs, ...o });
  const statOf = (s) => ({ ...s, type: typeOfMode(s?.mode) });
  return {
    subject,
    /** @param {string} path @returns {Promise<Uint8Array>} */
    readFile: (path, o) => call("readFile", [path], o),
    /** @param {string} path @returns {Promise<FileStat>} */
    stat: async (path, o) => statOf(await call("stat", [path], o)),
    /** @param {string} path @returns {Promise<FileStat>} */
    lstat: async (path, o) => statOf(await call("lstat", [path], o)),
    /** @param {string} path @returns {Promise<{name: string, type: "file" | "dir" | "symlink" | "other"}[]>} */
    readdir: async (path, o) => (await call("readdir", [path, { withFileTypes: true }], o)).map((d) => ({ name: d.name, type: DIRENT[d.type] ?? "other" })),
    /** @param {string} path @returns {Promise<boolean>} */
    exists: (path, o) => call("exists", [path], o),
    /** Compare-and-swap write: refused ETAG_MISMATCH if the file isn't at `baseSha256` (or is missing). */
    writeIfUnchanged: (path, data, baseSha256, o) => call("writeFile", [path, { data, sha256: baseSha256 }], o),
    /** Exclusive create: refused EEXIST if the path exists. */
    create: (path, data, o) => call("writeFile", [path, { data, create: true }], o),
    /** Rename or trash: refused EEXIST if `to` exists. */
    move: (from, to, o) => call("move", [from, to, { overwrite: false }], o),
    mkdir: (path, o) => call("mkdir", [path, { recursive: true }], o),
    /** Only under .local/share/sagebrush/trash/ (the host refuses others EACCES). */
    unlink: (path, o) => call("unlink", [path], o),
    /** Recursive removal of a trashed folder: only under .local/share/sagebrush/trash/ (the host enforces that). */
    rmTrash: (path, o) => call("rm", [path, { recursive: true }], o),
  };
}
