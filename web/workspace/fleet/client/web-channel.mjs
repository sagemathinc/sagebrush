// A browser's side of the host's channel (the listener's browser path, Noise IK over a WebSocket, the record an
// sb.browser-session.v1 signed by the person's device), as client/channel.mjs's handshake and openStreams are for the
// command line, but with nothing from node: (channel-8a API §5): Noise from noise-core.mjs over the @noble adapter,
// the prologue from prologue.mjs, streams.mjs as the client. The page's channel origin is the Origin a browser sends;
// the caller names the full ws(s) URL (the listener's browser path on one of the host's ways in).
//
// - The record: a fresh app X25519 key per open, browser_gen = now, valid an hour, resume_n 0 (no resume: a dropped
//   transport ends the session), and the suite named twice, in the open's query and in the signed record (absent there
//   means chachapoly; a mismatch is bad_form at the host). A streams record says its mode and scope: scope "host"
//   (kernels, terminals) names no agent and carries agent = "@host" in the prologue; scope "agent" names one.
// - The signing key is the caller's (the device's, a core signing key): this module signs one record per open with it
//   and holds nothing after. Its X25519 key here is @noble's, in JS memory (crypto-noble.mjs's stated degraded
//   extractability); the WebCrypto adapter replaces it on the same seam.
// - Every refusal before message 2 is the socket closing, the same from outside whatever the reason.

import { b64, isId, newId, seal } from "../core/index.mjs";
import { HOST_SCOPE_KEY } from "../core/verify.mjs";
import { makeNoise } from "../channel/noise-core.mjs";
import { nobleCrypto, x25519GenerateNoble } from "../channel/crypto-noble.mjs";
import { prologueBytes } from "../channel/prologue.mjs";
import { message2Outcome } from "../channel/message2.mjs";
import { CAPS, streams } from "../channel/streams.mjs";

const { initiator } = makeNoise(nobleCrypto);
export const RECORD_MS = 3_600_000;
/** The whole open, from the socket's creation to message 2, is bounded (the host's own handshake bound is 10 s). */
export const HANDSHAKE_MS = 15_000;
const HIGH_WATER = 1 << 20;
const fail = (message, code) => { throw Object.assign(new Error(message), { code }); };

/**
 * A link sink (link.mjs) over a browser-style WebSocket. A browser's send() has no callback, so a write is done when
 * its bytes have left the socket's buffer: the bytes handed over so far, less bufferedAmount, is how far the socket has
 * flushed, and each write's cb runs once that passes its end (checked at each write and every 20 ms while any wait).
 * So link.mjs's queued-bytes accounting, and its pause past the cap, see a stalled transport as stalled. When the
 * socket closes, the writes still waiting are failed.
 */
export function socketSink(ws) {
  let handed = 0, timer = null;
  const waiting = []; // { end, cb }: a write and the byte count at its end
  const settle = () => {
    if (ws.readyState > 1) {
      while (waiting.length) waiting.shift().cb?.(new Error("the socket closed"));
    } else {
      const flushed = handed - ws.bufferedAmount;
      while (waiting.length && waiting[0].end <= flushed) waiting.shift().cb?.(null);
    }
    if (!waiting.length && timer !== null) { clearInterval(timer); timer = null; }
  };
  return {
    write(ct, cb) {
      ws.send(ct);
      handed += ct.byteLength;
      waiting.push({ end: handed, cb });
      if (timer === null) timer = setInterval(settle, 20);
      queueMicrotask(settle);
      return ws.bufferedAmount < HIGH_WATER;
    },
    once(event, fn) {
      if (event !== "drain") return;
      const t = setInterval(() => { if (ws.bufferedAmount === 0 || ws.readyState !== 1) { clearInterval(t); fn(); } }, 20);
    },
    end() { try { ws.close(1000); } catch { /* (closed) */ } },
    destroy() { try { ws.close(); } catch { /* (gone) */ } },
  };
}

/** The prologue and the signed record of one open. o: as openWebChannel's. */
export async function sessionRecord(o, appRaw, t) {
  const key = o.scope === "host" ? HOST_SCOPE_KEY : o.agent;
  const prologue = { fleet: o.fleet, aud: o.aud, session: newId(), host: o.host, agent: key, browser_gen: t, host_gen: o.host_gen, resume_n: 0 };
  const record = await seal("sb.browser-session.v1", { kind: "device", id: o.device.id, alg: "ed25519", key: o.device.key.key }, {
    fleet: o.fleet, aud: o.aud, at_ms: t, not_before_ms: t - 60_000, not_after_ms: t + RECORD_MS, session: prologue.session, host: o.host,
    ...(o.scope === "agent" ? { agent: o.agent } : {}), mode: "streams", scope: o.scope,
    ...(o.suite === "aesgcm" ? { suite: "aesgcm" } : {}),
    browser_gen: t, host_gen: o.host_gen, chain_seq: o.chain_seq ?? 0, app_session_pub: b64(appRaw),
    // (the all-zero digests are the dev fixtures' default, as the command-line client's: a production caller passes
    //  the real account-origins manifest and exceptions digests)
    account_origins_manifest_sha256: o.manifest ?? b64(new Uint8Array(32)), exceptions_sha256: o.exceptions ?? b64(new Uint8Array(32)),
  }, o.device.key);
  return { prologue, record };
}

/**
 * Open a streams-mode session on a host. o: { url (ws:// or wss://, the listener's browser path), connect(url) -> a
 * WebSocket (default: new WebSocket(url)), aud, fleet, host, hostKey (the host's X25519 key, 32 bytes: the enc_key of
 * the host's certificate, verified against the person's pinned fleet chain; never from a way-in candidate, a URL or
 * anything the transport supplies, since it is what authenticates the host), host_gen,
 * chain_seq, device: { id, key (a core signing key) }, scope ("host" or "agent"), agent (an agent-scope session's),
 * suite ("aesgcm", the default, or "chachapoly"), manifest, exceptions (base64url sha256s), now, handshakeMs }.
 * Resolves { session (streams.mjs's: open(type, meta)), said (message 2's payload, parsed), close() }; rejects with
 * code "unreachable" (no socket), "refused" (closed before message 2, or message 2 says refused), "timeout" (no
 * message 2 within handshakeMs, default HANDSHAKE_MS: the socket is closed) or "bad_form".
 */
export async function openWebChannel(o) {
  const scope = o.scope ?? "host", suite = o.suite ?? "aesgcm";
  if (scope !== "host" && scope !== "agent") fail("scope is host or agent", "bad_form");
  if (scope === "agent" && !isId(o.agent)) fail("an agent-scope session names its agent", "bad_form");
  if (!(o.hostKey instanceof Uint8Array) || o.hostKey.length !== 32) fail("the host's X25519 key is 32 bytes", "bad_form");
  let u;
  try { u = new URL(o.url); } catch { u = null; }
  // (the raw string too: an empty "?" or "#" parses to nothing but would still ride into the socket's URL; and the
  //  socket's URL is built from the parsed parts only)
  if (!u || (u.protocol !== "ws:" && u.protocol !== "wss:") || !u.hostname || u.search || u.hash || u.username || u.password || /[?#@]/.test(o.url)) fail("the url is ws:// or wss://, a host and a path, nothing else", "bad_form");
  const app = x25519GenerateNoble();
  const t = (o.now ?? Date.now)();
  const { prologue, record } = await sessionRecord({ ...o, scope, suite }, app.raw, t);
  const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(prologue).map(([k, v]) => [k, String(v)])), suite });
  let ws;
  try { ws = (o.connect ?? ((url) => new WebSocket(url)))(`${u.protocol}//${u.host}${u.pathname}?${q}`); }
  catch (e) { fail(`can't open ${o.url}: ${e?.message ?? e}`, "unreachable"); }
  ws.binaryType = "arraybuffer";
  // (one deadline over the open and message 2: a host that accepts and then says nothing can't hold the page)
  let timedOut = null;
  const deadline = new Promise((_, reject) => {
    timedOut = setTimeout(() => {
      try { ws.close(1000); } catch { /* (closed) */ }
      reject(Object.assign(new Error(`no answer from ${o.url} within ${Math.round((o.handshakeMs ?? HANDSHAKE_MS) / 1000)} s`), { code: "timeout" }));
    }, o.handshakeMs ?? HANDSHAKE_MS);
  });
  deadline.catch(() => {}); // (raced below; never an unhandled rejection after the handshake settles)
  try {
    return await handshakeAndAttach(o, ws, app, prologue, record, suite, deadline);
  } catch (e) {
    try { ws.close(1000); } catch { /* (closed) */ } // (any failure before the session is up leaves no socket behind)
    throw e;
  } finally { clearTimeout(timedOut); }
}

async function handshakeAndAttach(o, ws, app, prologue, record, suite, deadline) {
  // (one handler from the start: message 2, then everything after it queued until the link takes it)
  const early = [];
  let handler = null, m2wait = null, closedWith = null;
  ws.addEventListener("message", (ev) => {
    const u = new Uint8Array(ev.data);
    if (m2wait) { const w = m2wait; m2wait = null; w(u); } else if (handler) handler(u); else early.push(u);
  });
  ws.addEventListener("close", (ev) => { closedWith = ev.code; if (m2wait) { const w = m2wait; m2wait = null; w({ closed: ev.code }); } });
  await Promise.race([deadline, new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(Object.assign(new Error(`can't open ${o.url}`), { code: "unreachable" })), { once: true });
  })]);
  const I = initiator({ s: app, rs: o.hostKey, prologue: prologueBytes(prologue), suite });
  const m2 = await Promise.race([deadline, new Promise((resolve) => { if (closedWith !== null) resolve({ closed: closedWith }); else { m2wait = resolve; ws.send(I.writeMessage1(record)); } })]);
  if (m2.closed !== undefined) fail(`the host refused the session (close ${m2.closed}): the grant (the browser right, host_engine for scope host), a stale host_gen, the device not in the host's chain, or the Origin`, "refused");
  const i2 = I.readMessage2(m2);
  // (message 2's payload is the host's committed values, each this attempt's own, or a resume_n refusal; anything else,
  //  another host_gen included, ends the open: message2.mjs, the same check the app's sidecar makes)
  let outcome;
  try { outcome = message2Outcome(i2.payload, { host_gen: prologue.host_gen, browser_gen: prologue.browser_gen, resume_n: prologue.resume_n }); }
  catch { fail("message 2 isn't this open's (another generation or counter, or another shape)", "bad_form"); }
  // (this client never resumes: resume_n is 0, so a refusal means the session id is somehow already live there)
  if (outcome.refused) fail("the host refused the session: resume_n", "refused");
  const said = JSON.parse(new TextDecoder().decode(i2.payload));
  const session = streams({ role: "client", ...(o.streamsOpts ?? {}) });
  const l = session.attach({ cipher: { send: i2.send, receive: i2.receive }, sink: socketSink(ws) });
  handler = (ct) => l.deliver(ct);
  for (const u of early.splice(0)) handler(u);
  ws.addEventListener("close", () => session.close("closed"));
  if (ws.readyState !== 1) session.close("closed");
  return {
    session, said,
    close() { session.close("closed"); try { ws.close(1000); } catch { /* (gone) */ } },
  };
}

/**
 * A WebSocket-shaped object over one streams.mjs stream (a kernel stream), for the page's tunnel (sagebrush
 * web/notebook/stream-tunnel.js, pair-tunnel.js's Tunnel): each stream message is one UTF-8 text message both ways.
 * - send(text): handed to the stream in the caller's turn (the tunnel's dispatch rule). A message over the stream
 *   type's cap (streams.mjs CAPS) is refused there and then; a send the stream refuses later (its queue or WAITING
 *   bounds) ends the socket. Either way the socket ends: no later send can follow a lost one, so the host never sees
 *   a silent gap.
 * - onmessage({data}): each message, decoded strictly. Bytes that aren't UTF-8, or an onmessage that throws, end
 *   the socket too.
 * - Ending on a fault: the stream is closed "error", onerror fires once, readyState goes to 2, and onclose follows.
 * - onclose({code, reason}): once, when the stream ends: 1000 for "done", 1006 for any other end; reason is
 *   "<code> <the stream's end reason>", at most 120 bytes.
 * - close(code): ends the stream, "done" for 1000 and "cancel" otherwise. readyState: 1 open, 2 closing, 3 closed.
 */
export function streamSocket(st) {
  const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
  const cap = CAPS[st.type] ?? 0;
  const fail = () => {
    if (sock.readyState !== 1) return;
    sock.readyState = 2;
    try { sock.onerror?.({}); } catch { /* (the handler's own fault: the stream ends all the same) */ }
    try { st.close("error"); } catch { /* (already ended) */ }
  };
  const sock = {
    readyState: 1, onmessage: null, onclose: null, onerror: null,
    send(text) {
      if (sock.readyState !== 1) throw new Error("the stream has ended");
      if (typeof text !== "string") throw new Error("text messages only");
      const bytes = enc.encode(text);
      if (bytes.length > cap) { fail(); throw new Error(`a message over the ${st.type} stream's ${cap} bytes`); }
      let sent;
      try { sent = st.send(bytes); } catch { fail(); throw new Error("the stream refused the message"); }
      Promise.resolve(sent).catch(fail);
    },
    close(code = 1000) {
      if (sock.readyState !== 1) return;
      sock.readyState = 2;
      try { st.close(code === 1000 ? "done" : "cancel"); } catch { /* (already ended) */ }
    },
  };
  (async () => {
    try {
      for await (const m of st) {
        if (sock.readyState !== 1) return;
        let text;
        try { text = dec.decode(m); } catch { return fail(); }
        try { sock.onmessage?.({ data: text }); } catch { return fail(); }
      }
    } catch { /* (the end is reported by closed) */ }
  })();
  st.closed.then(({ reason }) => {
    sock.readyState = 3;
    const code = reason === "done" ? 1000 : 1006;
    // (the reason the tunnel shows the person: "<code> <the stream's end reason>", at most 120 bytes)
    sock.onclose?.({ code, reason: closeReason(code, reason) });
  });
  return sock;
}

/** "<code> <reason>", cut to at most 120 bytes of UTF-8 without splitting a character. */
export function closeReason(code, reason) {
  const bytes = new TextEncoder().encode(`${code} ${reason}`);
  if (bytes.length <= 120) return `${code} ${reason}`;
  let end = 120;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--; // (back to the start of the character cut through)
  return new TextDecoder().decode(bytes.subarray(0, end));
}
