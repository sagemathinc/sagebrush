// One connection from this browser to one of the person's hosts (P1): the Noise channel (host/src/link/channel.mjs on
// master's reviewed Noise core, the same file the host runs) over the relay or the host's loopback port, and JSON-RPC
// 2.0 on it, the host's verbs (host/src/verbs/device.ts: hello first, then device.*).
//
// - The host's static key is the one pinned from its pairing link (pair-url.ts): nothing in the path can stand in
//   for it. This browser's static key is its device key (device-key.ts, non-extractable WebCrypto X25519): the host
//   binds this browser's session to it, so there's no session secret anywhere in the page.
// - Through the relay, the socket's first message is the relay's connect, with the account's sign-in token when there
//   is one (the relay admits clients; host/src/relay/relay.ts), then the Noise handshake. On loopback, the handshake
//   at once.
// - A call resolves to {result} or {error}, or {closed}/{timeout}; it never throws. Messages from the host that aren't
//   replies (device.added, ...) go to onNotify.
// - A connection can freeze without closing: alive() asks the host whether it's there.
// The Noise modules are loaded when a connection first opens (a chunk of their own), never at a page's start.
import { relayUrl } from "../../../host/src/relay/address.ts";
import type { DeviceKey } from "./device-key";
import { linkEpoch, trackLink } from "./sign-out";
import { onThisDevice } from "./loopback";

export type Way = { relay: string } | { port: number };
export type HostAddress = { host: string; key: string; way: Way };
export type Reply = { result?: unknown; error?: { code: number; message: string; data?: unknown }; closed?: { code: number; reason: string }; timeout?: true };
export type ConnectOptions = {
  device: DeviceKey;
  /** the relay's admission: the account's sign-in token, if any (a self-hosted relay may admit without one) */
  token?: () => Promise<string | undefined>;
  WebSocketImpl?: typeof WebSocket;
  onNotify?: (method: string, params: unknown) => void;
  onClose?: (c: { code: number; reason: string }) => void;
  /** a call got no answer in its time: the connection may have frozen (alive()) */
  onTimeout?: () => void;
  /** how long the way in may take to open (the relay's sign-in, the socket and the handshake): then it fails, and the
   *  next way is tried; a relay that takes the socket but never answers can't hold anything up */
  handshakeMs?: number;
  /** how long a socket to this device may take to open: the browser may hold it while it asks the person (loopback.ts) */
  askMs?: number;
  /** stops it while the way in isn't open yet: its socket is closed, and none is made after */
  signal?: AbortSignal;
};
/** Why a way in failed. `unopened`: its socket never opened; `silent`: and the browser closed it without an event, as
 *  WebKit does with a socket to this device from an https: page (loopback.ts). */
export type Failed = { code: number; reason: string; unopened?: true; silent?: true };
export const HANDSHAKE_MS = 10_000;
export const ASK_MS = 60_000;
/** a host that has said nothing for so long after a ping isn't answering, for now */
export const SLOW_MS = 3000;
export type HostClient = {
  call(method: string, params?: unknown, ms?: number): Promise<Reply>;
  /** Whether the host still answers: asked with a ping, and given longer while something big is on its way. `slow`: told
   *  once if nothing at all has been heard SLOW_MS after (and that longer). */
  alive(ms?: number, slow?: () => void): Promise<boolean>;
  /** how long ago (ms) anything was heard from the host */
  silent(): number;
  close(code?: number, reason?: string): void;
  readonly closed: Promise<{ code: number; reason: string }>;
};

const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The socket's address for `a`: the relay's connect path for the host, joined onto the relay's base URL as the
 *  pairing link names it (path and all: wss://dev.sagebrush.space/relay/v1/connect), or the host's loopback port. */
export function socketUrl(a: HostAddress): string {
  if ("relay" in a.way) return relayUrl(a.way.relay, `/v1/connect?host=${encodeURIComponent(a.host)}`);
  return `ws://127.0.0.1:${a.way.port}/sagebrush`;
}

/** Open the channel to `a`: resolves once it's up, or with {failed} when the socket closes (or the handshake fails)
 *  first. */
export async function connectHost(a: HostAddress, o: ConnectOptions): Promise<{ client: HostClient } | { failed: Failed }> {
  // (a sign-out while this was getting ready (sign-out.ts): no socket is opened)
  const epoch = linkEpoch();
  const [{ makeNoise }, { nobleCrypto }, { initiate }] = await Promise.all([
    import("../fleet/channel/noise-core.mjs"), import("../fleet/channel/crypto-noble.mjs"), import("../../../host/src/link/channel.mjs"),
  ]);
  const rs = unb64u(a.key);
  if (rs.length !== 32) return { failed: { code: 4400, reason: "the host's key isn't 32 bytes" } };
  const s = await o.device.noiseKey([rs]);
  const noise = makeNoise(nobleCrypto);
  const hs = initiate(noise, { s, rs, hostId: a.host });
  const viaRelay = "relay" in a.way;
  const limit = o.handshakeMs ?? HANDSHAKE_MS;
  // (the relay's sign-in: a failed or slow one fails this way in only, so the caller tries the next (loopback))
  let token: string | undefined;
  if (viaRelay && o.token) {
    try {
      token = await Promise.race([o.token(), new Promise<never>((_, no) => setTimeout(() => no(new Error("it took too long")), limit))]);
    } catch (e) {
      return { failed: { code: 4401, reason: `the relay's sign-in failed: ${String((e as Error)?.message ?? e).slice(0, 200)}` } };
    }
  }
  if (linkEpoch() !== epoch) return { failed: { code: 1000, reason: "signed out" } };
  if (o.signal?.aborted) return { failed: { code: 4499, reason: "stopped", unopened: true } };
  const WS = o.WebSocketImpl ?? WebSocket;
  const ws = new WS(socketUrl(a));
  ws.binaryType = "arraybuffer";

  type Chan = { seal(text: string): Uint8Array[]; open(m: Uint8Array): string | null };
  let ch: Chan | null = null, n = 0, opened = false, silent = false, ended: { code: number; reason: string } | null = null;
  const waiting = new Map<number, (r: Reply) => void>();
  type Up = Awaited<ReturnType<typeof connectHost>>;
  let resolveUp!: (v: Up) => void;
  const up = new Promise<Up>((r) => { resolveUp = r; });
  let resolveClosed!: (c: { code: number; reason: string }) => void;
  const closed = new Promise<{ code: number; reason: string }>((r) => { resolveClosed = r; });
  let untrack = () => {};
  const end = (code: number, reason: string) => {
    if (ended) return;
    ended = { code, reason };
    untrack();
    for (const f of waiting.values()) f({ closed: ended });
    waiting.clear();
    resolveUp({ failed: opened ? ended : { ...ended, unopened: true, ...(silent ? { silent } : {}) } });
    resolveClosed(ended);
    try { o.onClose?.(ended); } catch {}
  };
  const kill = (code: number, reason: string) => { try { ws.close(code, reason); } catch {} end(code, reason); };
  // (open or opening, it's closed by a sign-out, in this tab or another)
  untrack = trackLink(() => kill(1000, "signed out"));
  // (the handshake has `limit` to finish: a socket that opens but never answers fails, and the next way is tried)
  const late = () => { if (!ch) kill(4408, "the host didn't answer in time"); };
  // (to this device, `limit` starts once the socket is open: until then the browser may be asking the person)
  const asks = onThisDevice(a.way);
  let shake = setTimeout(late, asks ? o.askMs ?? ASK_MS : limit);
  // (…or have closed the socket and sent no event, which only its state tells; seen twice, so an event had its turn)
  let shut = 0;
  const look = asks ? setInterval(() => { if (!opened && ws.readyState === 3 && ++shut > 1) { silent = true; end(1006, ""); } }, 50) : undefined;
  const stop = () => kill(4499, "stopped");
  o.signal?.addEventListener("abort", stop);
  void up.then(() => { clearTimeout(shake); clearInterval(look); o.signal?.removeEventListener("abort", stop); });

  // (the messages in, one at a time: message 2 needs one more WebCrypto step before the core may read it)
  let queue: Promise<void> = Promise.resolve();
  // (the messages heard, and the calls without an answer yet, with their size)
  let heard = 0, heardAt = performance.now();
  const out = new Map<number, number>();
  ws.onopen = () => {
    opened = true;
    if (asks) { clearTimeout(shake); shake = setTimeout(late, limit); }
    if (viaRelay) ws.send(JSON.stringify(token ? { t: "connect", token } : { t: "connect" }));
    ws.send(hs.message as Uint8Array<ArrayBuffer>);
  };
  ws.onmessage = (e: MessageEvent) => {
    heard++; heardAt = performance.now();
    queue = queue.then(async () => {
      if (ended) return;
      if (!(e.data instanceof ArrayBuffer)) { kill(4400, "not a channel message"); return; }
      const b = new Uint8Array(e.data);
      try {
        if (!ch) {
          await s.learn(b.subarray(0, 32));
          ch = hs.finish(b) as Chan;
          resolveUp({ client });
          return;
        }
        const text = ch.open(b);
        if (text === null) return;
        const m = JSON.parse(text);
        if (m && typeof m === "object" && m.id !== undefined && waiting.has(m.id)) { const f = waiting.get(m.id)!; waiting.delete(m.id); f(m); }
        else if (m && typeof m.method === "string" && m.id === undefined) { try { o.onNotify?.(m.method, m.params); } catch {} }
      } catch {
        // (anything that isn't this host's next message: the channel ends, for good)
        kill(4400, "a bad channel message");
      }
    });
  };
  ws.onerror = () => {};
  ws.onclose = (e: CloseEvent) => end(e.code, e.reason);

  const client: HostClient = {
    closed,
    call(method, params = {}, ms = 15_000) {
      if (ended) return Promise.resolve({ closed: ended });
      if (!ch) return Promise.resolve({ closed: { code: 4400, reason: "the channel isn't open" } });
      const id = ++n;
      return new Promise<Reply>((resolve) => {
        const t = setTimeout(() => { waiting.delete(id); out.delete(id); resolve({ timeout: true }); try { o.onTimeout?.(); } catch {} }, ms);
        waiting.set(id, (r) => { clearTimeout(t); out.delete(id); resolve(r); });
        try { const text = JSON.stringify({ jsonrpc: "2.0", id, method, params }); out.set(id, text.length); for (const m of ch!.seal(text)) ws.send(m as Uint8Array<ArrayBuffer>); }
        catch { waiting.delete(id); out.delete(id); clearTimeout(t); resolve({ error: { code: -32603, message: "the call is too large to send" } }); }
      });
    },
    silent: () => performance.now() - heardAt,
    async alive(ms = 10_000, slow) {
      // (what a big call left on the socket goes before the ping: a slow line gets the time for it, 50 KB a second. A host
      //  that doesn't know the ping says so, which will do)
      const at = heard, bytes = Math.max(ws.bufferedAmount || 0, [...out.values()].reduce((a, b) => a + b, 0));
      const late = slow && setTimeout(() => { if (heard === at && !ended) slow(); }, SLOW_MS + bytes / 50);
      const r = await client.call("ping", {}, ms + bytes / 50).finally(() => clearTimeout(late));
      return !!(r.result || r.error) || (!r.closed && heard !== at);
    },
    close(code = 1000, reason = "") { kill(code, reason); },
  };
  return up;
}

/** hello: the first call on a connection. With `code`, a new pairing; without, this browser's device key known. */
export function hello(c: HostClient, o: { code?: string; name?: string } = {}): Promise<Reply> {
  return c.call("hello", { protocol: { min: 1, max: 1 }, client: { kind: "browser", ...(o.name ? { name: o.name.slice(0, 80) } : {}) }, ...(o.code ? { code: o.code } : {}) });
}
