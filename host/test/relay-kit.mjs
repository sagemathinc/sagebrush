// Helpers for the relay and transport suites: a WebSocket as a queue of messages, and a raw host registration.
import { ed25519 } from "@noble/curves/ed25519.js";
import { acceptText, b64u, idOf, registerText, signer } from "../src/relay/wire.ts";

/** A WebSocket whose messages queue up: next() takes one (or null after `ms`), closed resolves to {code, reason}. */
export function sock(url, protocols, closeMs = 10_000) {
  const ws = new WebSocket(url, protocols);
  ws.binaryType = "arraybuffer";
  const q = [], waiters = [];
  let closeInfo = null;
  // (bounded: a close that never comes is a failed row with code "timeout", never a suite that hangs)
  const closed = new Promise((resolve) => {
    const t = setTimeout(() => resolve({ code: "timeout" }), closeMs);
    ws.onclose = (e) => { clearTimeout(t); closeInfo = { code: e.code, reason: e.reason }; resolve(closeInfo); for (const w of waiters.splice(0)) w(null); };
  });
  ws.onerror = () => {};
  ws.onmessage = (e) => { const m = typeof e.data === "string" ? e.data : new Uint8Array(e.data); const w = waiters.shift(); if (w) w(m); else q.push(m); };
  const opened = new Promise((resolve) => { ws.onopen = () => resolve(true); closed.then(() => resolve(false)); });
  return {
    ws, opened, closed,
    get closeInfo() { return closeInfo; },
    send: (m) => ws.send(m),
    next(ms = 3000) {
      if (q.length) return Promise.resolve(q.shift());
      if (closeInfo) return Promise.resolve(null);
      return new Promise((resolve) => { const t = setTimeout(() => { const i = waiters.indexOf(f); if (i >= 0) waiters.splice(i, 1); resolve(null); }, ms); const f = (m) => { clearTimeout(t); resolve(m); }; waiters.push(f); });
    },
    async json(ms) { const m = await this.next(ms); try { return typeof m === "string" ? JSON.parse(m) : null; } catch { return null; } },
    close: (code = 1000) => { try { ws.close(code); } catch {} },
  };
}

/** A fresh Ed25519 signer, as a host has. */
export const newSigner = () => signer(ed25519.utils.randomSecretKey());

/** A host's control socket registered at `relay` (signed for `origin`, by default the relay's own). Its token: a
 *  default one unless `token` is given; given as undefined, the register has no token field at all. `want`: the id
 *  named in the URL (?host=), true for the key's own id, a string for another; none by default. */
export async function registerRaw(relayUrl, s, opts = {}) {
  const { origin, mangle, want } = opts;
  const token = "token" in opts ? opts.token : "t".repeat(32);
  const c = sock(`${relayUrl}/v1/host${want ? `?host=${want === true ? idOf(s.pub) : want}` : ""}`);
  const ch = await c.json();
  let msg = { t: "register", pub: b64u(s.pub), sig: s.sign(registerText(origin ?? ch?.origin, ch?.nonce)), ...(token === undefined ? {} : { token }) };
  if (mangle) msg = mangle(msg, ch);
  c.send(JSON.stringify(msg));
  const ok = await c.json();
  return { c, ch, msg, ok };
}

/** A client's side of a pipe to host `id`: it says connect with its sign-in token as soon as it's open (a default one
 *  when no token argument is passed; an explicit undefined: no token field), and after it anything more to say. */
export function connectRaw(relayUrl, id, ...rest) {
  const token = rest.length ? rest[0] : "c".repeat(32);
  const c = sock(`${relayUrl}/v1/connect?host=${id}`);
  c.opened.then((up) => { if (up) c.send(JSON.stringify({ t: "connect", ...(token === undefined ? {} : { token }), ...(rest[1] ?? {}) })); });
  return c;
}

/** Take a pipe the relay opened on a control socket, as the host would. */
export async function acceptRaw(relayUrl, s, id, pipe, origin, want, more = {}) {
  const a = sock(`${relayUrl}/v1/accept?pipe=${pipe}${want ? `&host=${want}` : ""}`);
  await a.opened;
  a.send(JSON.stringify({ t: "accept", id, sig: s.sign(acceptText(origin, pipe)), ...more }));
  return a;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A suite that runs past `ms` fails, saying where, rather than hanging CI. */
export function watchdog(ok, ms = 90_000) {
  let last = "(none)";
  const t = setTimeout(() => { ok(false, `the suite finished within ${ms / 1000} s (it stopped after: ${last})`); process.exit(1); }, ms);
  t.unref?.();
  return (cond, what, detail) => { last = what; return ok(cond, what, detail); };
}
