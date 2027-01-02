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
//   - a new device is said on every other connected device (device.added) and in the host's log, by its fingerprint;
//   - while everything here is stopped (link/stop.ts), and after it for a browser that still owes its sign-in, only host.resume
//     is for it, and it's told nothing but how that is; other hosts, nothing while it's stopped;
//   - JSON-RPC 2.0's errors: text that isn't JSON is -32700, a request that isn't one (no jsonrpc "2.0", a method
//     that isn't a string, params neither an object nor a list, an id that isn't a short string or an integer) is
//     -32600 and never run, and a reply too large for the channel is -32603 instead;
//   - the log never stops any of this (a logger that throws is ignored), and a start that fails leaves nothing
//     running: no relay registration, no loopback listener.
// The pairing code is made here, for the host's own terminal or panel (pairing()), never by a verb.
import { existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Beats, type Clocks } from "./beat.ts";
import type { From } from "./drive/away-asks.ts";
import { AccountChain, askSite, type Answer, chainUrl, CHAIN_MS } from "./link/account-chain.ts";
import { AccountLists } from "./link/account-lists.ts";
import { MAX_TEXT } from "./link/channel.mjs";
import { noiseServer, type Conn, type ConnHandlers } from "./link/conn.ts";
import { loadKeys } from "./link/keys.ts";
import { startDirect, type DirectOptions } from "./link/direct.ts";
import { startLoopback } from "./link/loopback.ts";
import { pairingQuery } from "./link/pair-link.ts";
import { relayLink } from "./link/relaylink.ts";
import { relayBase } from "./relay/address.ts";
import { DEFAULTS } from "./defaults.ts";
import { ERR } from "./protocol.ts";
import { budget, type Budget } from "./link/budget.ts";
import { b64u } from "./relay/wire.ts";
import { chainEnds, fingerprint, Sessions, type SessionEvent, type SessionsOptions } from "./sessions.ts";
import { registerDeviceVerbs } from "./verbs/device.ts";
import { registerLinkVerbs } from "./verbs/link.ts";
import { registerStopVerbs } from "./verbs/stop.ts";
import { Stopping } from "./link/stopping.ts";
import { CLIENT_KINDS, type CallContext, type PeerKind, type VerbTable } from "./verbs.ts";

/** How long calls are taken as they come; those that come after wait their turn. */
const SLICE_MS = 40;
/** The notifications that go to the person's other hosts too. */
const TOLD = new Set(["global.new"]);
/** What a device may call that nobody has answered for yet; and device.remove, for itself alone (ownEnd). */
const UNANSWERED = new Set(["ping", "device.identify", "device.ask", "device.leave"]);
/** What one may call that a stop shut out. */
const SHUT_OUT = new Set(["ping", "host.resume", "host.stopState"]);
const ownEnd = (l: { conn: { key: string } }, method: unknown, params: unknown) => method === "device.remove" && (params as { key?: unknown } | null | undefined)?.key === l.conn.key;

export type TransportOptions = {
  stateDir: string;
  verbs: VerbTable;
  host: { name: string };
  relay?: { url: string; token?: string; /** the account's key chain, as a test has it answered */ chain?: { ask(head: string | undefined): Promise<Answer>; /** the token's hash */ token?: string; now?: () => number; waitMs?: number } };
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
  /** how long the site's answer to a question is waited for (tests) */
  stopAnswerMs?: number;
  /** the clocks its time is told by (tests) */
  clocks?: Clocks;
};

type Live = { conn: Conn; paired: boolean; kind?: PeerKind; protocol: number; inflight: number; busy: boolean; aborts: Set<AbortController>; idle?: ReturnType<typeof setTimeout>; hello?: ReturnType<typeof setTimeout>; closed?: boolean; /** this host ended it: what it said that wasn't read yet isn't read any more */ killed?: boolean; /** it closed, and calls of it that came before wait still */ leaving?: boolean; onClose?: (() => void)[]; id: string };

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
  const whose = (key: string) => { const linked = !!o.hosts?.linked(key), known = sessions.knows(key); return linked && known ? "both" as const : linked ? "host" as const : "device" as const; };
  const isHost = (l: Live) => whose(l.conn.key) === "host";
  /** Whether nobody has answered for this one yet (sessions.ts): it's told nothing. */
  const unanswered = (l: Live) => l.kind !== "host" && !sessions.allowed(l.conn.key);
  /** …or a stop shut it out. */
  const shut = (l: Live) => (l.kind === "host" ? stopping.paused : !stopping.stops.mayCall(l.conn.key));
  const deaf = (l: Live) => unanswered(l) || shut(l);
  const notify = (method: string, params: unknown, except?: Live) => { for (const l of states.values()) if (l.paired && l !== except && !deaf(l) && (l.kind !== "host" || (TOLD.has(method) && isHost(l)))) send(l, { jsonrpc: "2.0", method, params }); };
  /** To each of the person's own windows and programs what is meant for it (null: nothing), by its connection's id; never to
   *  another host. */
  const each = (make: (id: string, page: boolean) => { method: string; params: unknown } | null) => { for (const l of states.values()) if (l.paired && l.kind !== "host" && !deaf(l)) { const m = make(l.id, l.kind === "browser" || l.kind === "app"); if (m) send(l, { jsonrpc: "2.0", ...m }); } };
  const kill = (l: Live, code: number, reason: string) => { l.killed = true; waiting.delete(l); l.conn.close(code, reason); if (l.leaving) closed(l); };
  /** One call of another host's, from its budget; false: it's used up. */
  function afford(key: string): boolean {
    const b = budgets.get(key) ?? budget(DEFAULTS.hostCallBurst, DEFAULTS.hostCallsPerMinute);
    budgets.set(key, b);
    return !b.spend(performance.now());
  }
  /** The others hear that a key is one of this host's no more. */
  const gone = (key: string, how: "removed" | "left" = "removed") => { for (const l of states.values()) if (l.paired && l.kind !== "host" && l.conn.key !== key && !deaf(l)) send(l, { jsonrpc: "2.0", method: `device.${how}`, params: { fingerprint: fingerprint(key) } }); };

  /** What a change of the devices is to a stop. (By a code, or compared by the person: theirs; by a voucher: it owes) */
  function toStop(e: SessionEvent) {
    const s = stopping.stops;
    if (e.type === "removed") { s.removed(e.key); for (const k of e.was ?? []) s.removed(k); }
    else if (e.type === "rekeyed") s.rekeyed(e.was, e.device.key, e.device.identity);
    else if (e.type === "answered" && !e.voucher) s.answered(e.key);
    else if (e.type === "added" && e.back) s.rekeyed(e.device.was!.at(-1)!, e.device.key, e.device.identity);
    else if (e.type === "added" && !e.device.unanswered && (e.device.via === "pair" || !e.device.identity)) s.answered(e.device.key);
  }
  function onChange(e: SessionEvent) {
    try { toStop(e); } catch (err) { log(`a stop's list didn't take a change of the devices: ${(err as Error)?.message ?? err}`); }
    if (e.type === "added") {
      const fp = fingerprint(e.device.key);
      log(`a new device (${e.device.kind}, ${fp}) ${e.back ? "signed in again" : e.device.via === "pair" ? "paired with the one-time code" : e.device.identity ? `let in by a voucher from ${e.device.addedBy}` : `added and confirmed by ${e.device.addedBy}`}`);
      notify("device.added", { fingerprint: fp, kind: e.device.kind, name: e.device.name, via: e.device.via, added: e.device.added, answered: !e.device.unanswered, ...(e.device.unanswered && sessions.asking(e.device).over ? { over: sessions.asking(e.device).over } : {}), ...(e.device.addedBy ? { addedBy: e.device.addedBy } : {}), ...(e.device.letInBy ? { letInBy: e.device.letInBy } : {}), ...(e.back ? { back: true } : {}) });
      if (e.device.unanswered) timeAsks();
    } else if (e.type === "answered") {
      const fp = fingerprint(e.key);
      log(`the person says that a device (${fp}) is theirs`);
      for (const l of byKey.get(e.key) ?? []) l.conn.setLimit(MAX_TEXT);
      notify("device.answered", { fingerprint: fp });
    } else if (e.type === "over") {
      const params = { fingerprint: fingerprint(e.key), why: e.why };
      ends.delete(e.key);
      log(`a new device (${params.fingerprint}) isn't asked about any more: ${e.why === "tries" ? "too many wrong codes" : e.why === "time" ? "nobody answered in time" : "it has asked as often as it may today"}`);
      for (const l of byKey.get(e.key) ?? []) send(l, { jsonrpc: "2.0", method: "device.over", params });
      notify("device.over", params);
    } else if (e.type === "turned") {
      log(`a new device was refused: too many wait for a yes, or came today (${e.n} refused in the last day)`);
      notify("device.turnedAway", { n: e.n });
    } else if (e.type === "asks") {
      notify("device.asks", { fingerprint: fingerprint(e.key), ends: e.ends });
      timeAsks();
    } else if (e.type === "rekeyed") {
      log(`a device (${fingerprint(e.was)}) has a new key (${fingerprint(e.device.key)})`);
      for (const l of [...(byKey.get(e.was) ?? [])]) setTimeout(() => kill(l, 4409, "this browser has a new key here"), 0);
      // (the same browser, signed in again: what ends is what ends at a sign-out)
      try { o.onDeviceRemoved?.(e.was, true); } catch (err) { log(`a changed device's things didn't all end: ${(err as Error)?.message ?? err}`); }
      direct?.removed(e.was);
      gone(e.was);
      if (e.device.unanswered) timeAsks();
    } else if (e.type !== "locked") {
      const set = byKey.get(e.key), removed = e.type === "removed";
      log(`a device (${fingerprint(e.key)}) ${removed ? "removed" : "signed out"}; ${set?.size ?? 0} connection(s) ended`);
      // (closed once what is already running has had its turn: a device removing itself still gets its reply)
      for (const l of [...(set ?? [])]) setTimeout(() => kill(l, 4403, removed ? "this device was removed" : "signed out"), 0);
      // (what it began under an earlier key, before it signed out and in again, is its own as well)
      for (const k of new Set([e.key, ...(e.type === "removed" ? e.was ?? [] : [])])) try { o.onDeviceRemoved?.(k, !removed); } catch (err) { log(`a removed device's things didn't all end: ${(err as Error)?.message ?? err}`); }
      direct?.removed(e.key);
      gone(e.key, e.type);
    } else log("pairing locked after too many wrong codes: make a new link on that computer (its pair command) to unlock it");
  }
  /** the calls that a stop doesn't cut: its own */
  const own = new WeakSet<AbortController>(), ITS = (m: string) => m === "hello" || SHUT_OUT.has(m) || m === "host.stop" || m === "host.startAgain";
  const once = join(o.stateDir, "keys-stopped");
  const stopping: Stopping = new Stopping({
    path: join(o.stateDir, "stop.json"), host: keys.id, now: o.sessions?.now, log, answerMs: o.stopAnswerMs,
    once: { get: () => existsSync(once), set: () => writeFileSync(once, "this host was stopped once: link/stop.ts\n", { mode: 0o600 }) },
    name: (key) => { const l = sessions.list(); return [...l.devices, ...l.left].find((d) => d.key === key)?.name; },
    browsers: () => { const l = sessions.list(); return [...l.devices, ...l.left.filter((d) => !d.idle)].filter((d) => !d.unanswered).map((d) => ({ key: d.key, identity: d.identity, answered: Math.max(d.added, d.yes ?? 0), line: d.line === true })); },
    waiting: () => { const l = sessions.list(); return [...l.devices, ...l.left].filter((d) => d.unanswered || ("idle" in d && d.idle)).map((d) => ({ key: d.key, identity: d.identity })); },
    everybody: () => sessions.everybody(),
    tell: (m) => link?.tell(m) ?? false,
    cut: () => { for (const l of states.values()) if (l.paired && shut(l)) for (const ac of l.aborts) if (!own.has(ac)) ac.abort(); },
    said: () => { for (const l of states.values()) if (l.paired && l.kind !== "host" && !unanswered(l)) send(l, { jsonrpc: "2.0", method: "host.stopped", params: stopping.view(l.conn.key) }); },
  });
  const sessions: Sessions = new Sessions({ epoch: () => stopping.stops.epoch, voucher: (key, v) => "ok" in stopping.stops.vouched(key, v), ...o.sessions, path: join(o.stateDir, "sessions.json"), onChange, host: { id: keys.id, key: b64u(keys.noise.raw) } });
  // (each new one's time to be answered for: told once it's over)
  let asks: ReturnType<typeof setTimeout> | undefined, stopped = false;
  const ends = new Map<string, number>();
  function timeAsks() {
    clearTimeout(asks);
    if (stopped) return;
    const l = sessions.list().devices.filter((d) => d.unanswered), now = new Map<string, number>();
    for (const d of l) {
      const is = sessions.asking(d);
      if (is.ends !== undefined) now.set(d.key, is.ends);
      else if (ends.has(d.key)) onChange({ type: "over", key: d.key, why: is.over });
    }
    ends.clear(); for (const [k, t] of now) ends.set(k, t);
    if (now.size) asks = setTimeout(timeAsks, Math.min(60_000, Math.max(20, Math.min(...now.values()) - (o.sessions?.now ?? Date.now)())));
  }
  timeAsks();
  const beats = new Beats(o.clocks), lists = new AccountLists(join(o.stateDir, "account-lists.json"));
  // (which of the account's browsers were removed, where the relay is a site's and this host has a token of the person's)
  const chainAt = o.relay?.token ? chainUrl(relayBase(o.relay.url)) : null, askChain = o.relay?.chain?.ask ?? (chainAt ? (head: string | undefined) => askSite(chainAt, o.relay!.token!, head, CHAIN_MS) : null);
  const chain = askChain ? new AccountChain({
    path: join(o.stateDir, "account-chain.json"), at: chainAt ?? "a test's", token: createHash("sha256").update(o.relay?.token ?? "").digest("base64url"), ask: askChain, lists, sessions, log, ...o.relay?.chain,
    here: () => [...states.values()].some((l) => l.paired && l.kind !== "host"),
    cut: (why) => { for (const l of [...states.values()]) if (l.paired && l.kind !== "host" && l.conn.via !== "loopback") kill(l, 4403, chainEnds(why)); },
  }) : null;
  registerStopVerbs(o.verbs, { stopping, identity: (key) => sessions.allowed(key)?.identity });
  registerDeviceVerbs(o.verbs, { stop: (key) => (stopping.shows(key) ? stopping.view(key) : null), after: (key) => ({ before: stopping.stops.spares(key), never: stopping.stops.me(key) === "never" }), sessions, lists, chain: () => chain, host: { id: keys.id, name: o.host.name }, beats, whose, loopback: () => loop, direct: o.direct?.mode });

  const touch = (l: Live) => { clearTimeout(l.idle); l.idle = setTimeout(() => kill(l, 4408, "idle"), connIdleMs); };

  async function call(l: Live, id: string | number, method: string, params: unknown) {
    const ac = new AbortController();
    l.aborts.add(ac); l.inflight++; if (ITS(method)) own.add(ac);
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
          conn.setLimit(kind === "host" ? DEFAULTS.hostCallBytes : sessions.allowed(conn.key) ? MAX_TEXT : DEFAULTS.helloBytes);
          const set = byKey.get(conn.key) ?? new Set();
          // (one connection for each other host: its newest)
          if (kind === "host") { for (const x of set) if (x.kind === "host" && !x.leaving) kill(x, 4409, "replaced by a newer connection"); setTimeout(() => o.hosts?.came(conn.key), 0); }
          set.add(l); byKey.set(conn.key, set);
          if (kind !== "host") chain?.came();
        },
        notify: (method, params) => l.paired && !l.closed && !deaf(l) && states.get(conn) === l && send(l, { jsonrpc: "2.0", method, params }),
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
      // (nor an answer to a host that doesn't work with this one any more)
      if (states.get(conn) !== l || (l.kind === "host" && !isHost(l))) return;
      // (…or to one that a stop shut out meanwhile: what that call did or didn't, the page asks again)
      if (l.paired && !ITS(method) && shut(l) && !(unanswered(l) && !stopping.paused)) { send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: "everything on that computer was stopped meanwhile", data: { reason: "stopped", ...(l.kind === "host" ? {} : { n: stopping.stops.stop, me: stopping.stops.me(conn.key) }) } } }); return; }
      if ("error" in r) send(l, { jsonrpc: "2.0", id, error: r.error });
      else {
        const how = trySend(l, { jsonrpc: "2.0", id, result: r.result ?? null });
        if (how !== "sent") send(l, { jsonrpc: "2.0", id, error: { code: -32603, message: how === "json" ? `${method}'s reply isn't JSON` : `the reply is larger than the channel's ${MAX_TEXT} bytes` } });
      }
    } finally { l.aborts.delete(ac); l.inflight--; }
  }

  // Many calls that come together, as from a window that changes hundreds of chats, don't keep the others waiting: after
  // SLICE_MS of them they are taken one at a time, one of each connection's in turn, each connection's own in the order they
  // came. Between two the host does what else there is to do, so that calls that are done are answered and count no more.
  // (null: the connection closed after what came before)
  const waiting = new Map<Live, (string | null)[]>();
  let sliceEnds = 0, pumping = false;
  const inSlice = () => { const now = performance.now(); if (!sliceEnds) { sliceEnds = now + SLICE_MS; setImmediate(() => { sliceEnds = 0; }); } return now < sliceEnds; };
  const later = () => { if (waiting.size && !pumping) { pumping = true; setImmediate(pump); } };
  function pump() {
    pumping = false;
    const next = waiting.entries().next().value;
    if (!next) return;
    const [l, texts] = next, t = texts.shift()!;
    // (its turn again after the others')
    waiting.delete(l);
    if (texts.length) waiting.set(l, texts);
    later();
    if (t === null) closed(l); else heard(l, t);
  }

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
      if (!l || l.killed) return;
      const behind = waiting.get(l);
      if (behind) behind.push(text);
      else if (!waiting.size && inSlice()) heard(l, text);
      else { waiting.set(l, [text]); later(); }
    },
    close(conn) {
      const l = states.get(conn);
      if (!l) return;
      // (what came before it closed is done, as a message sent just before a page went)
      const behind = waiting.get(l);
      if (behind) { l.leaving = true; behind.push(null); } else closed(l);
    },
  };
  function heard(l: Live, text: string) {
      const conn = l.conn;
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
      // (another host: does it still work with this one? and not too much of it)
      if (l.kind === "host") {
        if (!isHost(l)) { kill(l, 4403, "that computer doesn't work with this one any more"); return; }
        if (!afford(conn.key)) { kill(l, 4430, "too many calls: try again later"); return; }
      }
      // (every call: is this device still one of the host's? removed or idle: refused, and the connection closed)
      else if (!sessions.here(conn.key) || whose(conn.key) !== "device") {
        if (okId) send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: "this device isn't one of that computer's any more", data: { reason: "removed" } } });
        kill(l, 4403, "this device was removed");
        return;
      }
      // (one that nobody has answered for: nothing here is for it, whatever a verb would say)
      if (unanswered(l) && !UNANSWERED.has(m.method) && !ownEnd(l, m.method, m.params)) {
        if (okId) send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: "nobody has said yet to that computer that this device is yours: say yes on another one that it knows, or on that computer itself (its browsers command)", data: { reason: "unanswered" } } });
        return;
      }
      // (nor for one that a stop shut out: whichever way it came, and however long it has been connected)
      if (l.kind === "host" ? shut(l) && m.method !== "ping" : shut(l) && !SHUT_OUT.has(m.method) && !(unanswered(l) && !stopping.paused)) {
        if (okId) send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: stopping.paused ? "everything on that computer is stopped" : "everything on that computer was stopped since: this browser has to sign in again first", data: { reason: "stopped", ...(l.kind === "host" ? {} : { n: stopping.stops.stop, me: stopping.stops.me(conn.key) }) } } });
        return;
      }
      if (id === undefined) return; // (no notifications from clients in protocol 1)
      if (m.by !== undefined && beats.late(m.by)) { send(l, { jsonrpc: "2.0", id, error: { code: ERR.LATE, message: "it came too late, so it wasn't done", data: { reason: "late", beat: beats.now() } } }); return; }
      if (l.inflight >= maxInflight) { send(l, { jsonrpc: "2.0", id, error: { code: ERR.NOT_ALLOWED, message: `at most ${maxInflight} calls at once on a connection` } }); return; }
      void call(l, id, m.method, m.params);
  }
  function closed(l: Live) {
      const conn = l.conn;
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

  // (a clock set back is noticed also while nothing happens)
  const clock = setInterval(() => stopping.tick(), 60_000);
  clock.unref?.();
  // (loopback first: if its port is taken, the start fails before the host registers anywhere; and if the relay
  // link can't start, the listener is stopped again)
  const loop = o.loopback ? startLoopback({ keys, port: o.loopback.port, origins: o.loopback.origins, handlers, log }) : null;
  // (it starts nothing until a paired browser offers one)
  const direct = o.direct ? startDirect({ ...o.direct, keys, handlers, log }) : null;
  if (direct) registerLinkVerbs(o.verbs, direct);
  let link: ReturnType<typeof relayLink> | null = null;
  try { link = o.relay ? relayLink({ relay: o.relay.url, token: o.relay.token, keys, log, onUp: (m) => { stopping.linked(m); chain?.relay(true); o.hosts?.relayUp?.(); }, onDown: () => { stopping.unlinked(); chain?.relay(false); }, onLine: (m) => stopping.told(m), ...(chain ? { onLook: () => chain.look() } : {}), accept: (raw) => noiseServer(keys, "relay", raw, handlers, log) }) : null; }
  catch (e) { loop?.stop(); clearInterval(clock); throw e; }

  return {
    keys, sessions, link, direct, stopping, chain,
    loopbackPort: loop?.port,
    /** A new pairing code, and the link's parameters, for the host's own terminal or panel only. */
    pairing() {
      const { code, expires } = sessions.newCode();
      const query = pairingQuery({ code, host: keys.id, key: b64u(keys.noise.raw), relay: o.relay?.url, port: loop?.port });
      return { code, expires, query };
    },
    notify, each,
    /** Whether the browser that signed a yes earlier may still have things run here: one of these, not paused or signed out, and on its account's list, asked
     *  now. It needn't be connected. null: that can't be told now (`account`: sessions.ts accountOf) */
    async stands(identity: string, account: string): Promise<boolean | null> {
      const here = () => sessions.list().devices.some((d) => d.identity === identity && d.account === account && !!sessions.allowed(d.key) && stopping.stops.mayCall(d.key));
      if (stopping.paused || !chain) return null;
      if (!here()) return false;
      const of = chain.named(account), has = of ? await chain.has(of, identity) : null;
      return has ? here() : has;
    },
    /** Whose word a signed one is that comes from the device with this channel key (drive/away-asks.ts From). */
    wordOf(key: string): From {
      const d = sessions.allowed(key), of = d?.account && chain ? chain.named(d.account) : null;
      if (!d?.identity || !d.account || d.kind !== "browser") return "browser";
      if (!of) return "account";
      return { identity: d.identity, of, has: async () => (await chain!.has(of, d.identity!)) === true,
        may: () => { const x = sessions.allowed(key); return !!x && x.identity === d.identity && x.account === d.account && !stopping.paused && stopping.stops.mayCall(key); } };
    },
    /** who works with this host has changed: the connections of those that don't any more end */
    hostsChanged() { for (const l of [...states.values()]) if (l.kind === "host" ? !isHost(l) : l.paired && whose(l.conn.key) !== "device") kill(l, 4403, l.kind === "host" ? "that computer doesn't work with this one any more" : "its key is another computer's too"); },
    /** connections open now, paired or not */
    connections: () => states.size,
    // (each is told that it stops before its line goes, so its person reads that and not that the connection was lost)
    stop() { stopped = true; clearTimeout(asks); chain?.stop(); clearInterval(clock); for (const l of [...states.values()]) kill(l, 4410, "the host is stopping"); link?.stop(); loop?.stop(); direct?.stop(); },
  };
}
export type Transport = ReturnType<typeof startTransport>;
