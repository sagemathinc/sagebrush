// How clients reach this host (P1): its keys (link/keys.ts), the relay link, the loopback way in and direct connections
// (link/direct.ts), all carrying the Noise channel (link/conn.ts), and on each connection JSON-RPC 2.0 to the verb table (verbs.ts):
//   - a connection's first call is hello (verbs/device.ts), and nothing else is read before it: at most helloBytes,
//     within helloMs; a refused hello closes the connection;
//   - after it, every call is checked against sessions.ts first: a device removed (or let go as idle) is refused at
//     its next call and its connection closed, and device.remove closes all of its connections at once;
//   - a connection that sends nothing for connIdleMs is closed; calls in flight per connection are bounded;
//   - a call may say until when it may be begun, in the host's time (`by`, beside its params; beat.ts): one that comes
//     later, held up in a connection that froze, is refused (ERR.LATE) and nothing of it done;
//   - another host of the person's (peers/peers.ts: the kind "host") is no device: it may call only the verbs that name it
//     (verbs.ts AND_HOSTS), so many a minute, is told only TOLD, and is asked about at every call as a device is;
//   - an agent outside (docs/outside.md: the kind "outside") is the same, with its own few verbs (verbs/outside.ts), and is
//     told only what those tell it;
//   - a new device is said on every other connected device (device.added) and in the host's log, by its fingerprint;
//   - JSON-RPC 2.0's errors: text that isn't JSON is -32700, a request that isn't one (no jsonrpc "2.0", a method
//     that isn't a string, params neither an object nor a list, an id that isn't a short string or an integer) is
//     -32600 and never run, and a reply too large for the channel is -32603 instead;
//   - the log never stops any of this (a logger that throws is ignored), and a start that fails leaves nothing
//     running: no relay registration, no loopback listener.
// The pairing code is made here, for the host's own terminal or panel (pairing()), never by a verb.
import { join } from "node:path";
import { Beats, type Clocks } from "./beat.ts";
import { MAX_TEXT } from "./link/channel.mjs";
import { noiseServer, type Conn, type ConnHandlers } from "./link/conn.ts";
import { loadKeys } from "./link/keys.ts";
import { startDirect, type DirectOptions } from "./link/direct.ts";
import { startLoopback } from "./link/loopback.ts";
import { pairingQuery } from "./link/pair-link.ts";
import { relayLink } from "./link/relaylink.ts";
import { DEFAULTS } from "./defaults.ts";
import { ERR } from "./protocol.ts";
import { budget, type Budget } from "./link/budget.ts";
import { b64u } from "./relay/wire.ts";
import { fingerprint, Sessions, type SessionEvent, type SessionsOptions } from "./sessions.ts";
import { registerDeviceVerbs } from "./verbs/device.ts";
import { registerLinkVerbs } from "./verbs/link.ts";
import { CLIENT_KINDS, type CallContext, type PeerKind, type VerbTable } from "./verbs.ts";

/** how long calls are taken in one go while others wait */
const SLICE_MS = 40;
/** The notifications that go to the person's other hosts too. */
const TOLD = new Set(["global.new"]);

export type TransportOptions = {
  stateDir: string;
  verbs: VerbTable;
  host: { name: string };
  relay?: { url: string; token?: string; /** asked again this often while it doesn't admit it (outside/join.ts) */ everyMs?: number };
  loopback?: { port: number; origins: string[] };
  /** direct connections with the paired browsers; none: not taken */
  direct?: Pick<DirectOptions, "mode" | "limits" | "nets" | "program">;
  log?: (s: string) => void;
  sessions?: Omit<SessionsOptions, "path" | "onChange">;
  connIdleMs?: number;
  helloMs?: number;
  maxInflight?: number;
  /** a device was removed, or signed out (`left`), and its connections are being ended: what else is kept for it ends */
  onDeviceRemoved?: (key: string, left: boolean) => void;
  /** the person's other hosts: whether a key is one's that works with this one now, one of them connected, and this host
   *  is connected to its relay */
  hosts?: { linked(key: string): boolean; came(key: string): void; relayUp?(): void };
  /** the person's agents outside: whether a key is one's that's let in now, and why it isn't */
  outside?: { let(key: string): boolean; whyNot(key: string): string };
  /** the clocks its time is told by (tests) */
  clocks?: Clocks;
};

type Live = { conn: Conn; paired: boolean; kind?: PeerKind; protocol: number; inflight: number; busy: boolean; aborts: Set<AbortController>; idle?: ReturnType<typeof setTimeout>; hello?: ReturnType<typeof setTimeout>; closed?: boolean; onClose?: (() => void)[]; id: string };

export function startTransport(o: TransportOptions) {
  const out = o.log ?? ((s: string) => console.log(`[transport] ${s}`));
  const log = (s: string) => { try { out(s); } catch {} };
  const keys = loadKeys(o.stateDir, log);
  const states = new Map<Conn, Live>();
  let connSeq = 0;
  const byKey = new Map<string, Set<Live>>(), budgets = new Map<string, Budget>();
  const connIdleMs = o.connIdleMs ?? DEFAULTS.connIdleMs, helloMs = o.helloMs ?? DEFAULTS.helloMs, maxInflight = o.maxInflight ?? DEFAULTS.maxInflight;

  /** One message to a connection: "sent", or why it couldn't go: "json" (it isn't JSON, e.g. a BigInt or a cycle), or
   *  "size" (too large for the channel, or the connection is gone). */
  const trySend = (l: Live, m: unknown): "sent" | "json" | "size" => {
    let text: string;
    try { text = JSON.stringify(m); } catch { return "json"; }
    // (the channel refuses a text over MAX_TEXT bytes by throwing, before any piece goes)
    try { l.conn.send(text); return "sent"; } catch { return "size"; }
  };
  const send = (l: Live, m: unknown): boolean => trySend(l, m) === "sent";
  /** Whose key it is, by what this host knows of it; one it doesn't know may become a device's. */
  const whose = (key: string) => { const linked = !!o.hosts?.linked(key), known = sessions.knows(key); return linked && known ? "both" as const : linked ? "host" as const : !known && o.outside?.let(key) ? "outside" as const : "device" as const; };
  const isHost = (l: Live) => whose(l.conn.key) === "host";
  /** What's no device's: another host's connection, or an agent's outside; and whether it still may be there. */
  const noDevice = (l: Live) => l.kind === "host" || l.kind === "outside", still = (l: Live) => whose(l.conn.key) === l.kind;
  const LEFT = { host: "that host doesn't work with this one any more", outside: "that agent isn't let in any more" };
  const notify = (method: string, params: unknown, except?: Live) => { for (const l of states.values()) if (l.paired && l !== except && (!noDevice(l) || (l.kind === "host" && TOLD.has(method) && isHost(l)))) send(l, { jsonrpc: "2.0", method, params }); };
  /** The person's browsers, each its own (null: nothing); never another host, nor an agent outside. */
  const each = (make: (conn: string) => { method: string; params: unknown } | null) => { for (const l of states.values()) if (l.paired && !noDevice(l)) { const m = make(l.id); if (m) send(l, { jsonrpc: "2.0", ...m }); } };
  const kill = (l: Live, code: number, reason: string) => { l.conn.close(code, reason); };
  /** One call of another host's, or an agent's outside, from its budget; false: it's used up. */
  function afford(key: string): boolean {
    const b = budgets.get(key) ?? budget(DEFAULTS.hostCallBurst, DEFAULTS.hostCallsPerMinute);
    budgets.set(key, b);
    return !b.spend(performance.now());
  }
  /** The others hear that a key is one of this host's no more. */
  const gone = (key: string, how: "removed" | "left" = "removed") => { for (const l of states.values()) if (l.paired && !noDevice(l) && l.conn.key !== key) send(l, { jsonrpc: "2.0", method: `device.${how}`, params: { fingerprint: fingerprint(key) } }); };

  function onChange(e: SessionEvent) {
    if (e.type === "added") {
      const fp = fingerprint(e.device.key);
      log(`a new device (${e.device.kind}, ${fp}) ${e.back ? "signed in again" : e.device.via === "pair" ? "paired with the one-time code" : e.device.identity ? `let in by a voucher from ${e.device.addedBy}` : `added and confirmed by ${e.device.addedBy}`}`);
      notify("device.added", { fingerprint: fp, kind: e.device.kind, name: e.device.name, via: e.device.via, added: e.device.added });
    } else if (e.type === "rekeyed") {
      log(`a device (${fingerprint(e.was)}) has a new key (${fingerprint(e.device.key)})`);
      for (const l of [...(byKey.get(e.was) ?? [])]) setTimeout(() => kill(l, 4409, "this browser has a new key here"), 0);
      // (the same browser, signed in again: what ends is what ends at a sign-out)
      try { o.onDeviceRemoved?.(e.was, true); } catch (err) { log(`a changed device's things didn't all end: ${(err as Error)?.message ?? err}`); }
      direct?.removed(e.was);
      gone(e.was);
    } else if (e.type !== "locked") {
      const set = byKey.get(e.key), removed = e.type === "removed";
      log(`a device (${fingerprint(e.key)}) ${removed ? "removed" : "signed out"}; ${set?.size ?? 0} connection(s) ended`);
      // (closed once what is already running has had its turn: a device removing itself still gets its reply)
      for (const l of [...(set ?? [])]) setTimeout(() => kill(l, 4403, removed ? "this device was removed" : "signed out"), 0);
      // (what it began under an earlier key, before it signed out and in again, is its own as well)
      for (const k of new Set([e.key, ...(e.type === "removed" ? e.was ?? [] : [])])) try { o.onDeviceRemoved?.(k, !removed); } catch (err) { log(`a removed device's things didn't all end: ${(err as Error)?.message ?? err}`); }
      direct?.removed(e.key);
      gone(e.key, e.type);
    } else log("pairing locked after too many wrong codes: make a new link on the host (its pair command) to unlock it");
  }
  const sessions = new Sessions({ ...o.sessions, path: join(o.stateDir, "sessions.json"), onChange, host: { id: keys.id, key: b64u(keys.noise.raw) } });
  const beats = new Beats(o.clocks);
  registerDeviceVerbs(o.verbs, { sessions, host: { id: keys.id, name: o.host.name }, beats, whose, whyNot: (key) => o.outside?.whyNot(key) ?? "unknown", loopback: () => loop, direct: o.direct?.mode });

  const touch = (l: Live) => { clearTimeout(l.idle); l.idle = setTimeout(() => kill(l, 4408, "idle"), connIdleMs); };

  async function call(l: Live, id: string | number, method: string, params: unknown) {
    const ac = new AbortController();
    l.aborts.add(ac); l.inflight++;
    const conn = l.conn;
    const ctx: CallContext = {
      peer: { kind: l.kind ?? (CLIENT_KINDS.includes((params as any)?.client?.kind) ? (params as any).client.kind : "browser"), id: conn.key },
      protocol: l.protocol,
      signal: ac.signal,
      conn: {
        key: conn.key, via: conn.via, id: l.id,
        get paired() { return l.paired; },
        pair: (kind, protocol) => {
          l.paired = true; l.kind = kind; l.protocol = protocol;
          clearTimeout(l.hello);
          conn.setLimit(noDevice(l) ? DEFAULTS.hostCallBytes : MAX_TEXT);
          const set = byKey.get(conn.key) ?? new Set();
          // (one connection for each other host: its newest)
          if (kind === "host") { for (const x of set) if (x.kind === "host") kill(x, 4409, "replaced by a newer connection"); setTimeout(() => o.hosts?.came(conn.key), 0); }
          set.add(l); byKey.set(conn.key, set);
        },
        notify: (method, params) => l.paired && !l.closed && states.get(conn) === l && send(l, { jsonrpc: "2.0", method, params }),
        onClose: (f) => {
          if (l.closed) { try { f(); } catch (e) { log(`a close hook failed: ${(e as Error)?.message ?? e}`); } return; }
          const all = (l.onClose ??= []);
          all.push(f);
          return () => { const i = all.indexOf(f); if (i >= 0) all.splice(i, 1); };
        },
      },
    };
    try {
      const r = await o.verbs.call(method, params, ctx);
      // (nor an answer to a host that doesn't work with this one any more, or an agent that isn't let in)
      if (states.get(conn) !== l || (l.paired && noDevice(l) && !still(l))) return;
      if ("error" in r) send(l, { jsonrpc: "2.0", id, error: r.error });
      else {
        const how = trySend(l, { jsonrpc: "2.0", id, result: r.result ?? null });
        if (how !== "sent") send(l, { jsonrpc: "2.0", id, error: { code: -32603, message: how === "json" ? `${method}'s reply isn't JSON` : `the reply is larger than the channel's ${MAX_TEXT} bytes` } });
      }
    } finally { l.aborts.delete(ac); l.inflight--; }
  }

  // Many calls that come together, as from a window that changes hundreds of chats, don't keep the others waiting: after
  // SLICE_MS of them the host does what else there is to do, and then one of each connection's in turn, each connection's
  // own in the order they came.
  const waiting = new Map<Live, string[]>();
  let sliceEnds = 0, pumping = false;
  const inSlice = () => { const now = performance.now(); if (!sliceEnds) { sliceEnds = now + SLICE_MS; setImmediate(() => { sliceEnds = 0; }); } return now < sliceEnds; };
  const pump = () => {
    pumping = false;
    while (waiting.size && inSlice()) for (const [l, texts] of [...waiting]) {
      const t = texts.shift();
      if (!texts.length) waiting.delete(l);
      if (t !== undefined) heard(l.conn, t);
      if (!inSlice()) break;
      // (its turn again after the others')
      if (waiting.has(l)) { waiting.delete(l); waiting.set(l, texts); }
    }
    later();
  };
  const later = () => { if (waiting.size && !pumping) { pumping = true; setImmediate(pump); } };

  const handlers: ConnHandlers = {
    open(conn) {
      const l: Live = { conn, paired: false, protocol: 0, inflight: 0, busy: false, aborts: new Set(), id: `c${++connSeq}` };
      states.set(conn, l);
      conn.setLimit(DEFAULTS.helloBytes);
      l.hello = setTimeout(() => { if (!l.paired) kill(l, 4408, "hello first"); }, helloMs);
      touch(l);
    },
    text(conn, text) {
      const l = states.get(conn);
      if (!l) return;
      const behind = waiting.get(l);
      if (behind) behind.push(text);
      else if (!waiting.size && inSlice()) heard(conn, text);
      else { waiting.set(l, [text]); later(); }
    },
    close(conn) {
      const l = states.get(conn);
      if (!l) return;
      // (what came before it closed is done, as a message sent just before a page went)
      const behind = waiting.get(l);
      waiting.delete(l);
      for (const t of behind ?? []) heard(conn, t);
      closed(conn);
    },
  };
  function heard(conn: Conn, text: string) {
      const l = states.get(conn);
      if (!l) return;
      touch(l);
      let m: any = null, parsed = true;
      try { m = JSON.parse(text); } catch { parsed = false; }
      const id = m?.id;
      const okId = (typeof id === "string" && id.length <= 64) || (Number.isSafeInteger(id));
      const request = parsed && !!m && typeof m === "object" && !Array.isArray(m) && m.jsonrpc === "2.0" && typeof m.method === "string"
        && (m.params === undefined || (typeof m.params === "object" && m.params !== null)) && (id === undefined || okId);
      if (!request) {
        if (!l.paired) { kill(l, 4400, "hello first"); return; }
        if (!parsed) send(l, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } });
        else send(l, { jsonrpc: "2.0", id: okId ? id : null, error: { code: -32600, message: "a JSON-RPC 2.0 request: {jsonrpc: \"2.0\", id, method, params}" } });
        return;
      }
      if (!l.paired) {
        // (one hello, and nothing before or beside it)
        if (m.method !== "hello" || !okId || l.busy) { kill(l, 4400, "hello first"); return; }
        l.busy = true;
        void call(l, id, "hello", m.params).then(() => { l.busy = false; if (!l.paired) kill(l, 4401, "not paired"); });
        return;
      }
      // (another host: does it still work with this one? an agent outside: is it still let in? and not too much of it)
      if (noDevice(l)) {
        if (!still(l)) { kill(l, 4403, LEFT[l.kind as keyof typeof LEFT]); return; }
        if (!afford(conn.key)) { kill(l, 4430, "too many calls: try again later"); return; }
      }
      // (every call: is this device still one of the host's? removed or idle: refused, and the connection closed)
      else if (!sessions.allowed(conn.key) || whose(conn.key) !== "device") {
        if (okId) send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: "this device isn't one of this host's any more", data: { reason: "removed" } } });
        kill(l, 4403, "this device was removed");
        return;
      }
      if (id === undefined) return; // (no notifications from clients in protocol 1)
      if (m.by !== undefined && beats.late(m.by)) { send(l, { jsonrpc: "2.0", id, error: { code: ERR.LATE, message: "it came too late, so it wasn't done", data: { reason: "late", beat: beats.now() } } }); return; }
      if (l.inflight >= maxInflight) { send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: `at most ${maxInflight} calls at once on a connection` } }); return; }
      void call(l, id, m.method, m.params);
  }
  function closed(conn: Conn) {
      const l = states.get(conn);
      if (!l) return;
      states.delete(conn);
      clearTimeout(l.idle); clearTimeout(l.hello);
      for (const ac of l.aborts) ac.abort();
      // (what verbs keep per connection (folder watches) ends with it; a failing hook never stops the others)
      l.closed = true;
      for (const f of l.onClose?.splice(0) ?? []) { try { f(); } catch (e) { log(`a close hook failed: ${(e as Error)?.message ?? e}`); } }
      const set = byKey.get(conn.key);
      set?.delete(l);
      if (set && !set.size) byKey.delete(conn.key);
  }

  // (loopback first: if its port is taken, the start fails before the host registers anywhere; and if the relay
  // link can't start, the listener is stopped again)
  const loop = o.loopback ? startLoopback({ keys, port: o.loopback.port, origins: o.loopback.origins, handlers, log }) : null;
  // (it starts nothing until a paired browser offers one)
  const direct = o.direct ? startDirect({ ...o.direct, keys, handlers, log }) : null;
  if (direct) registerLinkVerbs(o.verbs, direct);
  let link: ReturnType<typeof relayLink> | null = null;
  try { link = o.relay ? relayLink({ relay: o.relay.url, token: o.relay.token, everyMs: o.relay.everyMs, keys, log, onUp: () => o.hosts?.relayUp?.(), accept: (raw) => noiseServer(keys, "relay", raw, handlers, log) }) : null; }
  catch (e) { loop?.stop(); throw e; }

  return {
    keys, sessions, link, direct,
    loopbackPort: loop?.port,
    /** A new pairing code, and the link's parameters, for the host's own terminal or panel only. */
    pairing() {
      const { code, expires } = sessions.newCode();
      const query = pairingQuery({ code, host: keys.id, key: b64u(keys.noise.raw), relay: o.relay?.url, port: loop?.port });
      return { code, expires, query };
    },
    notify, each,
    /** who works with this host, or is let in, has changed: the connections of those that don't, or aren't, any more end */
    hostsChanged() { for (const l of [...states.values()]) if (l.paired && (noDevice(l) ? !still(l) : whose(l.conn.key) !== "device")) kill(l, 4403, noDevice(l) ? LEFT[l.kind as keyof typeof LEFT] : "its key is another host's too"); },
    /** connections open now, paired or not */
    connections: () => states.size,
    // (each is told that it stops before its line goes, so its person reads that and not that the connection was lost)
    stop() { for (const l of [...states.values()]) kill(l, 4410, "the host is stopping"); link?.stop(); loop?.stop(); direct?.stop(); },
  };
}
export type Transport = ReturnType<typeof startTransport>;
