// A test client of the host: a device key, the Noise channel as the initiator (host/src/link/channel.mjs on master's
// Noise core), and JSON-RPC calls, over the relay or loopback. What a browser, the terminal client or the app does.
import { makeNoise } from "../../web/workspace/fleet/channel/noise-core.mjs";
import { nobleCrypto, x25519GenerateNoble } from "../../web/workspace/fleet/channel/crypto-noble.mjs";
import { initiate } from "../src/link/channel.mjs";
import { b64u } from "../src/relay/wire.ts";

const noise = makeNoise(nobleCrypto);
export const newDevice = () => x25519GenerateNoble();
export const keyOf = (dev) => b64u(dev.raw);

/** Connect `device` to the host (`hostId`, its Noise key `hostKey`) at `url` (with `token`, the relay's connect): resolves once the channel is up, or with
 *  {failed: close} when the socket closes first. (`socket`: one that opens by itself, in place of `url`.) */
export function connectClient({ url, socket, hostId, hostKey, device, token }) {
  const ws = socket ?? new WebSocket(url);
  ws.binaryType = "arraybuffer";
  let ch = null, n = 0, closeInfo = null;
  const hs = initiate(noise, { s: device, rs: hostKey, hostId });
  const waiting = new Map(), notes = [];
  let resolveUp;
  const up = new Promise((r) => { resolveUp = r; });
  const closed = new Promise((resolve) => {
    ws.onclose = (e) => { closeInfo = { code: e.code, reason: e.reason }; resolve(closeInfo); resolveUp({ failed: closeInfo }); for (const f of waiting.values()) f({ closed: closeInfo }); waiting.clear(); };
  });
  ws.onerror = () => {};
  // (through the relay: its connect, with a sign-in token, first; loopback has none)
  ws.onopen = () => { if (token !== undefined) ws.send(JSON.stringify({ t: "connect", token })); ws.send(hs.message); };
  ws.onmessage = (e) => {
    const b = new Uint8Array(e.data);
    if (!ch) { ch = hs.finish(b); resolveUp({ client }); return; }
    const text = ch.open(b);
    if (text === null) return;
    const m = JSON.parse(text);
    if (m.id !== undefined && waiting.has(m.id)) { const f = waiting.get(m.id); waiting.delete(m.id); f(m); }
    else notes.push(m);
  };
  const client = {
    ws, notes,
    closed,
    get closeInfo() { return closeInfo; },
    /** One call: resolves to the reply ({result} or {error}), or {closed} when the connection closes first. */
    call(method, params, ms = 5000) { return this.raw({ method, params }, ms); },
    /** The same, with whatever else is said beside the params (`by`). */
    raw(m, ms = 5000) {
      const id = ++n;
      return new Promise((resolve) => {
        if (closeInfo) { resolve({ closed: closeInfo }); return; }
        const t = setTimeout(() => { waiting.delete(id); resolve({ timeout: true }); }, ms);
        waiting.set(id, (r) => { clearTimeout(t); resolve(r); });
        this.sendText(JSON.stringify({ jsonrpc: "2.0", id, ...m }));
      });
    },
    sendText(text) { for (const m of ch.seal(text)) ws.send(m); },
    hello(o = {}) { return this.call("hello", { protocol: { min: 1, max: 1 }, client: { kind: o.kind ?? "browser", ...(o.name ? { name: o.name } : {}) }, ...(o.code !== undefined ? { code: o.code } : {}), ...(o.identity !== undefined ? { identity: o.identity } : {}) }); },
    close: (code = 1000) => { try { ws.close(code); } catch {} },
  };
  return up;
}

/** The person says that this device is theirs, on the host itself: `T` is the host, its transport or its sessions. */
export const yes = (T, device) => ((T.transport ?? T).sessions ?? T).answerHere(typeof device === "string" ? device : keyOf(device));

/** Connect and say hello: {client, reply}. (`yes`: the host on which the person then says yes to it, if it waits for that:
 *  a second browser let in by the code does, sessions.ts.) */
export async function pairedClient({ yes: on, ...o }, hello = {}) {
  const r = await connectClient(o);
  if (!r.client) return { failed: r.failed };
  const reply = await r.client.hello(hello);
  if (on && reply.result?.answered === false) yes(on, o.device);
  return { client: r.client, reply };
}
