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
// - A connection can freeze with a call in it, and deliver it long after this has stopped waiting. So each call says
//   until when the host may begin it: the moment this stops waiting, in the host's own time (host/src/beat.ts: given
//   with hello and each ping, and with a refusal). One that comes later is refused, and nothing of it done. Whatever
//   isn't sure is taken so that the time is too early, never too late: then the call is refused though still waited
//   for, and goes once more by the time the refusal gave. A host from before this gives no time, and runs what comes.
//   After {timeout} or {closed} a call may have been done or not; with `unsent`, or after an error, it wasn't.
// The Noise modules are loaded when a connection first opens (a chunk of their own), never at a page's start.
import { relayUrl } from "../../../host/src/relay/address.ts";
import { mayUse } from "../../../host/src/link/direct-offer.ts";
import { paced, READS } from "../../../host/src/relay/paced.ts";
import type { DeviceKey } from "./device-key";
import type { DirectSocket } from "./direct";
import { linkEpoch, trackLink } from "./sign-out";
import type { Identity } from "../../../host/src/link/vouch.ts";
import { onThisDevice } from "./loopback";

export type Way = { relay: string } | { port: number } | { direct: DirectSocket };
export type HostAddress = { host: string; key: string; way: Way };
export type Reply = { result?: unknown; error?: { code: number; message: string; data?: unknown }; closed?: { code: number; reason: string }; timeout?: true; /** it never left this browser */ unsent?: true };
export type ConnectOptions = {
  device: DeviceKey;
  /** the relay's admission: the account's sign-in token, if any (a self-hosted relay may admit without one) */
  token?: () => Promise<string | undefined>;
  WebSocketImpl?: typeof WebSocket;
  onNotify?: (method: string, params: unknown) => void;
  onClose?: (c: { code: number; reason: string }) => void;
  /** a call got no answer in its time: the connection may have frozen (alive()) */
  onTimeout?: () => void;
  /** a direct connection (direct.ts): something was sent, and nothing at all came back for a moment */
  onSilent?: () => void;
  /** how long the way in may take to open (the relay's sign-in, the socket and the handshake): then it fails, and the
   *  next way is tried; a relay that takes the socket but never answers can't hold anything up */
  handshakeMs?: number;
  /** how long a socket to this device may take to open: the browser may hold it while it asks the person (loopback.ts) */
  askMs?: number;
  /** called just before the socket is made (hosts.ts dial: from then on the browser may ask the person) */
  onDial?: () => void;
  /** stops it while the way in isn't open yet: its socket is closed, and none is made after */
  signal?: AbortSignal;
};
/** Why a way in failed. `unopened`: its socket never opened; `silent`: and the browser closed it without an event, as
 *  WebKit does with a socket to this device from an https: page (loopback.ts); `unanswered`: the person closed the
 *  browser's question about this device (hosts.ts dial). */
export type Failed = { code: number; reason: string; unopened?: true; silent?: true; unanswered?: true };
export const HANDSHAKE_MS = 10_000;
export const ASK_MS = 60_000;
/** the host's code for a call that came too late (host/src/protocol.ts ERR.LATE), and what its clocks may miss (beat.ts
 *  MARGIN_MS), with what this device's and the host's drift apart in OLD_MS (100 ms: 160 parts in a million) */
export const LATE = -32005;
const MARGIN_MS = 1100;
/** a host's time older than this isn't counted on from: the host is asked first (a page in the background asks nothing for
 *  hours, and by then the clocks have drifted) */
export const OLD_MS = 600_000;
/** the slowest line a call is still waited for on, in bytes a millisecond (0.1 Mbit/s is a little more): what is on its way
 *  before it, and itself, get the time that takes */
const RATE = 10;
const utf8 = new TextEncoder(), bytesOf = (s: string) => utf8.encode(s).length;
/** a host that has said nothing for so long after a ping isn't answering, for now */
export const SLOW_MS = 3000;
/** This browser's clocks: a steady one, which may stand still while the device sleeps, and the wall clock, which may be
 *  set. (Tests put others in.) */
export const clocks = { steady: () => performance.now(), wall: () => Date.now() };
type Moment = { steady: number; wall: number };
const moment = (): Moment => ({ steady: clocks.steady(), wall: clocks.wall() });
/** How long ago a moment was, at the least and at the most, by the two clocks. */
const since = (m: Moment) => { const a = clocks.steady() - m.steady, b = clocks.wall() - m.wall; return { least: Math.max(0, Math.min(a, b)), most: Math.max(0, a, b) }; };
export type HostClient = {
  /** the calls it still waits for an answer to */
  readonly waiting: number;
  /** the round trip to the host in ms, as its quick answers have shown it lately, and when the last of them came
   *  (performance.now()); undefined before the first */
  readonly trip: { ms: number; at: number } | undefined;
  /** whether the host refuses a call that comes after this has stopped waiting for it */
  readonly dated: boolean;
  /** `ms`: how long it's waited for, and longer by what its bytes, and those on their way before it, may take (takes).
   *  still: asked each time it is sent, which may be a while after this (the host's time asked first; a second try): no, and
   *  it isn't */
  call(method: string, params?: unknown, ms?: number, still?: () => boolean): Promise<Reply>;
  /** how long (ms) so many more bytes may take to go out, on a slow line, after what is on its way */
  takes(bytes: number): number;
  /** how many bytes are still to leave this browser */
  left(): number;
  /** Whether the host still answers: asked with a ping, and given longer while something big is on its way. `slow`: told
   *  once if nothing at all has been heard SLOW_MS after (and that longer). */
  alive(ms?: number, slow?: () => void): Promise<boolean>;
  /** how long ago (ms) anything was heard from the host */
  silent(): number;
  close(code?: number, reason?: string): void;
  readonly closed: Promise<{ code: number; reason: string }>;
  /** …and that it is, as soon as it is */
  readonly ended: { code: number; reason: string } | null;
};

/** Calls a host answers at once, so the time to the answer is the way there and back. (A host that doesn't know one says so
 *  as quickly.) */
const QUICK = new Set(["ping", "term.input", "term.resize"]);
/** …and how many of the last ones count: the middle one of them, so that a single slow one changes nothing. */
const TRIPS = 7;

const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The socket's address for `a`: the relay's connect path for the host, joined onto the relay's base URL as the
 *  pairing link names it (path and all: wss://dev.sagebrush.space/relay/v1/connect), or the host's loopback port. */
export function socketUrl(a: HostAddress): string {
  if ("relay" in a.way) return relayUrl(a.way.relay, `/v1/connect?host=${encodeURIComponent(a.host)}`);
  return `ws://127.0.0.1:${(a.way as { port: number }).port}/sagebrush`;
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
  if (rs.length !== 32) return { failed: { code: 4400, reason: "that computer's key isn't 32 bytes" } };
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
  try { o.onDial?.(); } catch {}
  // (a direct connection's is open already: direct.ts)
  const ws = "direct" in a.way ? (a.way.direct as unknown as WebSocket) : new WS(socketUrl(a));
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
  const kill = (code: number, reason: string) => { line?.stop(); try { ws.close(code, reason); } catch {} end(code, reason); };
  const put = (m: Uint8Array | string) => ws.send(m as Uint8Array<ArrayBuffer>);
  // (through the relay: what this browser sends waits here while the host is behind, not at the relay)
  const line = viaRelay ? paced(put, () => kill(4413, "too much waiting for that computer")) : null;
  // (open or opening, it's closed by a sign-out, in this tab or another, and the host is told: this browser's key is gone)
  untrack = trackLink(() => { if (ch && !ended) try { for (const m of ch.seal(JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "device.leave", params: {} }))) (line?.send ?? put)(m); } catch {} kill(1000, "signed out"); });
  // (the handshake has `limit` to finish: a socket that opens but never answers fails, and the next way is tried)
  const late = () => { if (!ch) kill(4408, "that computer didn't answer in time"); };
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
  // (the messages heard; and the calls that may still be on their way out, with their size)
  let heard = 0, heardAt = performance.now();
  const out = new Map<number, number>();
  const takes = (more: number) => { let n = more; for (const b of out.values()) n += b; return n / RATE; };
  ws.onopen = () => {
    opened = true;
    if (asks) { clearTimeout(shake); shake = setTimeout(late, limit); }
    if (viaRelay) ws.send(JSON.stringify({ t: "connect", ...(token ? { token } : {}), ...READS }));
    (line?.send ?? put)(hs.message);
  };
  ws.onmessage = (e: MessageEvent) => {
    // (the relay's own: the host is heard from only when it has read more)
    const own = typeof e.data === "string" && line?.heard(e.data);
    if (own === true) return;
    heard++; heardAt = performance.now();
    if (own) return;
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
        // (what goes out arrives in order: with an answer to one, all sent before it have, also those no longer waited for)
        if (typeof m?.id === "number") for (const id of [...out.keys()]) if (id <= m.id) out.delete(id);
        if (m && typeof m === "object" && m.id !== undefined && waiting.has(m.id)) { const f = waiting.get(m.id)!; waiting.delete(m.id); f(m); }
        else if (m && typeof m.method === "string" && m.id === undefined) { try { o.onNotify?.(m.method, m.params); } catch {} }
      } catch {
        // (anything that isn't this host's next message: the channel ends, for good)
        kill(4400, "a bad channel message");
      }
    });
  };
  ws.onerror = () => {};
  ws.onclose = (e: CloseEvent) => { line?.stop(); untrack(); end(e.code, e.reason); };
  if ("direct" in a.way) a.way.direct.begin();

  const trips: number[] = [];
  let tripAt = 0;
  // (the host's time, as last given, and when it came here: it was that late there, or later)
  let beat: { e: string; t: number; came: Moment } | null = null;
  const learn = (v: unknown) => { const b = v as { e?: unknown; t?: unknown } | null | undefined; if (typeof b?.e === "string" && Number.isSafeInteger(b.t)) beat = { e: b.e, t: b.t as number, came: moment() }; };
  // (its time again, asked once for all the calls that wait for it)
  let asking: Promise<Reply> | null = null;
  const anew = (ms: number) => (asking ??= client.call("ping", {}, ms).finally(() => { asking = null; }));
  const client: HostClient = {
    closed,
    get ended() { return ended; },
    get waiting() { return waiting.size; },
    get trip() { return trips.length ? { ms: [...trips].sort((a, b) => a - b)[trips.length >> 1], at: tripAt } : undefined; },
    get dated() { return !!beat; },
    call(method, params = {}, ms = 15_000, still) {
      if (ended) return Promise.resolve({ closed: ended, unsent: true });
      if (!ch) return Promise.resolve({ closed: { code: 4400, reason: "the channel isn't open" }, unsent: true });
      let body: string;
      try { body = JSON.stringify(params) ?? "{}"; } catch { return Promise.resolve({ error: { code: -32603, message: "the call is too large to send" } }); }
      const size = bytesOf(body);
      ms += takes(size);
      return new Promise<Reply>((resolve) => {
        let id = 0, again = false, over = false;
        const began = moment();
        const t = setTimeout(() => { over = true; waiting.delete(id); resolve({ timeout: true, ...(id ? {} : { unsent: true }) }); try { o.onTimeout?.(); } catch {} }, ms);
        const done = (r: Reply) => { clearTimeout(t); resolve(r); };
        const go = () => {
          if (still && !still()) { over = true; done({ closed: { code: 4400, reason: "it's no longer to be sent" }, unsent: true }); return; }
          id = ++n;
          // (until this stops waiting, in the host's time: what's left of `ms`, from now)
          const by = beat && { e: beat.e, t: Math.floor(beat.t + since(beat.came).least + ms - since(began).most - MARGIN_MS) };
          const sent = performance.now();
          waiting.set(id, (r) => {
            const e = r.error;
            if (!r.closed && QUICK.has(method)) { tripAt = performance.now(); trips.push(tripAt - sent); if (trips.length > TRIPS) trips.shift(); }
            if (e?.code !== LATE) { if (method === "hello" || method === "ping") learn((r.result as { beat?: unknown } | undefined)?.beat); done(r); return; }
            learn((e.data as { beat?: unknown } | undefined)?.beat);
            // (refused, so not done: once more, while it's still waited for)
            if (again || ended || since(began).most > ms - 2 * MARGIN_MS) { done(r); return; }
            again = true;
            go();
          });
          try { const text = `{"jsonrpc":"2.0","id":${id},"method":${JSON.stringify(method)},"params":${body}${by ? `,"by":${JSON.stringify(by)}` : ""}}`; out.set(id, size + text.length - body.length); for (const m of ch!.seal(text)) (line?.send ?? put)(m); }
          catch { waiting.delete(id); out.delete(id); done({ error: { code: -32603, message: "the call is too large to send" } }); }
        };
        const ready = () => {
          if (over) return;
          if (ended) { done({ closed: ended, unsent: true }); return; }
          if (method === "ping" || method === "hello" || !beat || (!asking && since(beat.came).most <= OLD_MS)) { go(); return; }
          // (an answer without a time: nothing better comes of asking again. Not only what's left of `ms`: a clock that
          //  jumped would leave nothing, and one ping would follow another)
          void anew(ms).then((r) => (r.result || r.error ? !over && go() : ready()));
        };
        ready();
      });
    },
    takes,
    left: () => (ws.bufferedAmount || 0) + (line?.waits ?? 0),
    silent: () => performance.now() - heardAt,
    async alive(ms = 10_000, slow) {
      // (a big call goes before the ping on the same socket: a slow line gets the time for it)
      const at = heard;
      const late = slow && setTimeout(() => { if (heard === at && !ended) slow(); }, SLOW_MS + takes(0));
      const r = await client.call("ping", {}, ms).finally(() => clearTimeout(late));
      return !!(r.result || r.error) || (!r.closed && heard !== at);
    },
    close(code = 1000, reason = "") {
      // (given up, or nothing waits here)
      if (code === 4408 || !line?.waits) { kill(code, reason); return; }
      if (ended) return; // (closing already)
      // (what was sent before goes first, as from the socket itself; unless a sign-out comes meanwhile)
      end(code, reason);
      const shut = (c: number, why: string) => { line.stop(); untrack(); try { ws.close(c, why); } catch {} };
      untrack = trackLink(() => shut(1000, "signed out"));
      line.finish(() => shut(code, reason));
    },
  };
  return up;
}

/** hello: the first call on a connection. With `code`, a new pairing; without, this browser's device key known. */
export function hello(c: HostClient, o: { code?: string; name?: string; /** who this browser is in the person's account (host/src/link/vouch.ts) */ identity?: Identity } = {}): Promise<Reply> {
  return c.call("hello", { protocol: { min: 1, max: 1 }, client: { kind: "browser", ...(o.name ? { name: o.name.slice(0, 80) } : {}) }, ...(o.code ? { code: o.code } : {}), ...(o.identity ? { identity: o.identity } : {}), ...(typeof location !== "undefined" && /^https?:$/.test(location.protocol) ? { page: location.origin } : {}) });
}

/** What a host's hello says of its own port (host/src/verbs/device.ts): where it listens on its own device, and, false, that
 *  it doesn't take this page there. (A well-known port is never one: null.) */
export function portOf(r: Reply): { port: number; refused: boolean } | null {
  const l = (r.result as { loopback?: { port?: unknown; page?: unknown } } | undefined)?.loopback;
  return l && Number.isInteger(l.port) && mayUse(l.port as number) && (l.port as number) < 65536 ? { port: l.port as number, refused: l.page === false } : null;
}
