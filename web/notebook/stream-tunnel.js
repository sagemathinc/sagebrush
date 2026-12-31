// Only the older fleet page (/agents/fleet/) still uses this; it goes with that page once the new hosts are on in production, so build nothing on it.
// The kernel tunnel to one of your hosts over its agent channel (fleet reachability r2, step 8): pair-tunnel.js's
// Tunnel (RemoteClient's gateway requests as frames, its closed route table, ids and bounds, all unchanged), on one
// `kernel` stream that the host forwards message for message to `sagebrush --gateway-fd` (src/gateway-fd.ts).
//
//   const t = await streamTunnel({ socket, jwk: client.jwk, jkt: client.jkt });
//   const client = await RemoteClient.create({ base: SYNTHETIC_BASE, token: t.tokenSource, fetch: t.fetch, keys });
//
// `socket` is the stream, shaped as a WebSocket (send, close, readyState, onopen/onmessage/onclose/onerror): one text
// message per stream message.  What carries it (the Noise channel, its credit, resume and close) is not this file's;
// the host channel has already authenticated the person, so:
// - The hello is {protocol 1, purpose "kernel", jwk, jkt}: no pairing code, no session and no `via` (the gateway
//   answers with its own).  Its answer must say via "fd", with the token, the nonce and the frame limit; it carries
//   no version, incarnation or channel list.
// - There are no relay controls on this leg (no pings, receipts or acks).  The stream's end is its close: 1000 when the gateway is done (or unpaired), any other code an error.
//
// Nothing here is a fallback to anything else: no fetch, no other socket, nothing replayed.

import { Tunnel, PairError, SYNTHETIC_BASE } from "./pair-tunnel.js";

export { SYNTHETIC_BASE };
export const STREAM_TUNNEL = {
  helloMs: 30_000,
  answerMax: 64 * 1024, // the hello's answer, before it is parsed
};

const B64URL43 = /^[A-Za-z0-9_-]{43}$/;

/** Why `m` isn't a JSON-RPC 2.0 response to hello "h1" (exactly one of result and error), or null. */
export function helloEnvelopeProblem(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return "not a JSON-RPC response";
  if (m.jsonrpc !== "2.0") return "not JSON-RPC 2.0";
  if (m.id !== "h1") return "not the hello's answer";
  if (("result" in m) === ("error" in m)) return "not exactly one of a result and an error";
  return null;
}

/** Why `m` isn't the gateway's answer to hello "h1" over a stream, or null. */
export function streamAnswerProblem(m) {
  if (helloEnvelopeProblem(m) !== null || !("result" in m)) return "not the hello's answer";
  const r = m.result;
  if (!r || typeof r !== "object") return "not the hello's answer";
  if (r.protocol !== 1 || r.purpose !== "kernel" || r.via !== "fd") return "not a kernel answer over a stream";
  if (typeof r.token !== "string" || !B64URL43.test(r.token)) return "no token";
  if (typeof r.nonce !== "string" || r.nonce.length === 0 || r.nonce.length > 256) return "no nonce";
  if (!Number.isInteger(r.limits?.frame) || r.limits.frame <= 0) return "no frame limit";
  return null;
}

/**
 * Pair on an open (or opening) kernel stream: resolves to a Tunnel, or rejects with PairError ("refused" with the
 * gateway's own message, "protocol", "closed" or "timeout").  On a failure the stream is closed.
 */
export function streamTunnel({ socket, jwk, jkt, onClose, timeoutMs = STREAM_TUNNEL.helloMs, timers = globalThis }) {
  if (!socket || typeof socket.send !== "function") return Promise.reject(new PairError("no kernel stream to pair on", { kind: "config", sent: false }));
  if (!jwk || typeof jwk !== "object" || typeof jkt !== "string") return Promise.reject(new PairError("no key to pair with", { kind: "config", sent: false }));
  const params = { protocol: 1, purpose: "kernel", jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, jkt };
  return new Promise((resolve, reject) => {
    let done = false;
    let sent = false; // (set as the hello is handed to the stream)
    const finish = (err, tunnel) => {
      if (done) return;
      done = true;
      timers.clearTimeout(timer);
      if (err) {
        // (paired, the Tunnel has taken the handlers over: they are only cleared on a failure)
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        try { socket.close(1000); } catch {}
        reject(err);
      } else resolve(tunnel);
    };
    const timer = timers.setTimeout(() => finish(new PairError("your computer didn't answer on its kernel stream", { kind: "timeout", sent })), timeoutMs);
    const hello = () => {
      sent = true;
      try {
        socket.send(JSON.stringify({ jsonrpc: "2.0", id: "h1", method: "hello", params }));
      } catch (e) {
        finish(new PairError(`couldn't write to the kernel stream: ${String(e?.message ?? e).slice(0, 80)}`, { kind: "closed", sent }));
      }
    };
    socket.onerror = () => {};
    socket.onclose = (e) => finish(new PairError(`Sagebrush on your computer closed the kernel stream (${e?.code ?? "?"}${e?.reason ? `: ${String(e.reason).slice(0, 120)}` : ""})`, { kind: "closed", sent }));
    socket.onmessage = (e) => {
      let m;
      try {
        if (typeof e.data !== "string" || e.data.length > STREAM_TUNNEL.answerMax) throw new Error();
        m = JSON.parse(e.data);
      } catch {
        return finish(new PairError("your computer's answer wasn't a pairing answer", { kind: "protocol", sent }));
      }
      // (the envelope first: JSON-RPC 2.0, the hello's id, exactly one of result and error, before either is read)
      if (helloEnvelopeProblem(m) !== null) return finish(new PairError("your computer's answer wasn't a pairing answer", { kind: "protocol", sent }));
      if ("error" in m) {
        if (!m.error || typeof m.error !== "object" || typeof m.error.message !== "string") return finish(new PairError("your computer's answer wasn't a pairing answer", { kind: "protocol", sent }));
        return finish(new PairError(m.error.message.slice(0, 200), { kind: m.error.data?.code === "protocol" ? "protocol" : "refused", sent }));
      }
      if (streamAnswerProblem(m) !== null) return finish(new PairError("your computer's answer wasn't a pairing answer", { kind: "protocol", sent }));
      finish(null, new Tunnel(socket, m.result, { onClose }));
    };
    if (socket.readyState === 1) hello();
    else if (socket.readyState === 0) socket.onopen = hello;
    else finish(new PairError("the kernel stream is already closed", { kind: "closed", sent: false }));
  });
}
