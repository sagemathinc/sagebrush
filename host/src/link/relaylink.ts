// The host's side of the relay (relay/relay.ts): its control socket out to the relay (kept up, reconnecting with
// backoff), and for each client that asks for this host, a pipe, handed to `accept` as a raw socket (conn.ts puts the
// Noise channel on it). The host signs for the origin it dialed (relay/wire.ts), so a signature it gives one relay is
// no good at another; its sign-in token goes with the registration (the relay's admission), and only over TLS or to
// this machine (tokenGoesSafely).
import { DEFAULTS } from "../defaults.ts";
import { theirLine } from "../memory/read.ts";
import { relayBase, relayUrl } from "../relay/address.ts";
import { paced, READS } from "../relay/paced.ts";
import { acceptText, b64u, PIPE_RE, registerText, relayOrigin } from "../relay/wire.ts";
import { MAX_TEXT } from "./channel.mjs";
import type { RawSock } from "./conn.ts";
import type { HostKeys } from "./keys.ts";

/** May a sign-in token go to this relay? Only over TLS (wss:, https:) or to this machine (localhost, 127.0.0.0/8, ::1, or
 *  a name under .localhost, which dial() takes to 127.0.0.1): anywhere else it would cross the network unencrypted. */
export function tokenGoesSafely(relay: string): boolean {
  const u = new URL(relay);
  if (u.protocol === "wss:" || u.protocol === "https:") return true;
  const h = u.hostname.toLowerCase();
  return h === "localhost" || h.endsWith(".localhost") || h === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** A socket to the relay. A plain ws: name under .localhost (a site being tried out on this machine,
 *  http://site.localhost) is dialed at 127.0.0.1 itself, the name in the Host header: no resolver is asked, so none can
 *  send the token anywhere else. */
export function dial(url: string): WebSocket {
  const u = new URL(url);
  if (u.protocol !== "ws:" || !u.hostname.endsWith(".localhost")) return new WebSocket(url);
  const host = u.host;
  u.hostname = "127.0.0.1";
  return new WebSocket(u.href, { headers: { Host: host } } as never);
}

/** A line that has stopped doesn't finish a close either, so nothing here would hear that its pipe is over: it's cut off
 *  this long after one. */
const CUT_MS = 2000;

/** This much waiting for a pipe's line (a few of the largest messages): it takes too little, or nothing any more, and all
 *  its page is told would add up here. The pipe is ended at once (a close would wait behind the rest): the page connects
 *  again, and reads what it missed. */
const WAITS_MAX = 4 * MAX_TEXT;

/** Why nobody reaches this host over its relay now, in words that follow "the relay at …". token: a relay token of the
 *  person's is what's missing; down: it's the relay that doesn't answer, not this host that's refused. */
export type RelayOff = { why: string; token?: boolean; down?: boolean };

export type RelayLinkOptions = {
  relay: string;
  keys: HostKeys;
  /** the sign-in token the relay admits this host by */
  token?: string;
  log: (s: string) => void;
  /** a pipe opened: its raw socket; answer with what to do with its messages and its close */
  accept(raw: RawSock): { message(m: string | Uint8Array): void; closed(): void };
  /** it's connected to the relay (again) */
  onUp?(): void;
  /** pipes at once (the relay has its own limit per id too) */
  maxPipes?: number;
};

/** Refused as its token belongs to another host: no waiting helps, only a new token, which starts the host anew. So it
 *  asks again after these, the last one each time */
const OTHERS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

export function relayLink(o: RelayLinkOptions) {
  const { keys } = o;
  // (the relay's base URL, its path kept: the hosted relay answers under /relay on its site; signatures name the origin)
  const base = relayBase(o.relay), origin = relayOrigin(o.relay);
  if (o.token && !tokenGoesSafely(o.relay))
    throw new Error(`not sending the sign-in token to ${origin}: it would cross the network unencrypted. Use a wss: or https: relay (plain ws: is only for this machine)`);
  const pipes = new Set<WebSocket>();
  let up = false, stopped = false, state = "connecting", off: RelayOff | null = null, control: WebSocket | null = null;
  let wake: (() => void) | null = null, timer: ReturnType<typeof setTimeout> | undefined;

  function pipe(id: string) {
    if (pipes.size >= (o.maxPipes ?? DEFAULTS.linkPipes)) return;
    const ws = dial(relayUrl(base, `/v1/accept?pipe=${id}&host=${keys.id}`));
    ws.binaryType = "arraybuffer";
    pipes.add(ws);
    // (what this host sends waits here while the other end is behind, not at the relay)
    const line = paced((m) => { if (ws.readyState !== WebSocket.OPEN) return; ws.send(m); if (ws.bufferedAmount > WAITS_MAX) ws.terminate(); }, () => raw.close(4413, "too much waiting for a reader"));
    const raw: RawSock = {
      send: (b) => { if (ws.readyState === WebSocket.OPEN) line.send(b); },
      close: (code, reason) => {
        const shut = () => { try { ws.close(code, reason); } catch {} };
        // (closed for being quiet, or too far behind: the line may have stopped. Any other close waits for what was sent,
        //  also what waits here)
        if (code !== 4408 && code !== 4413) return line.finish(shut);
        line.stop(); shut();
        setTimeout(() => ws.terminate(), CUT_MS).unref();
      },
    };
    const h = o.accept(raw);
    ws.onopen = () => ws.send(JSON.stringify({ t: "accept", id: keys.id, sig: keys.sign(acceptText(origin, id)), ...READS }));
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") h.message(new Uint8Array(e.data as ArrayBuffer));
      else if (!line.heard(e.data)) h.message(e.data);
    };
    ws.onclose = () => { pipes.delete(ws); line.stop(); h.closed(); };
    ws.onerror = () => {};
  }

  async function run() {
    let others = 0;
    for (let backoff = 1000; !stopped; backoff = Math.min(backoff * 2, 60_000)) {
      const ws = dial(relayUrl(base, `/v1/host?host=${keys.id}`));
      control = ws;
      let other = false;
      const closed = new Promise<{ code: number; reason: string }>((resolve) => { ws.onclose = (e) => resolve({ code: e.code, reason: e.reason }); ws.onerror = () => {}; });
      ws.onmessage = (e) => {
        let m: any; try { m = JSON.parse(String(e.data)); } catch { return; }
        // (signs: with this token it also signs as a client, dialhost.ts, so the relay may ask for that)
        if (m?.t === "challenge" && typeof m.nonce === "string" && !up)
          ws.send(JSON.stringify({ t: "register", pub: b64u(keys.signPub), sig: keys.sign(registerText(origin, m.nonce)), ...(o.token ? { token: o.token } : {}), signs: 1 }));
        else if (m?.t === "ok" && m.id === keys.id) { up = true; state = "up"; off = null; backoff = 1000; others = 0; o.log(`connected to the relay at ${origin} as ${keys.id}`); o.onUp?.(); }
        else if (m?.t === "refused" && m.why === "other-host") other = true;
        else if (m?.t === "open" && up && typeof m.pipe === "string" && PIPE_RE.test(m.pipe)) pipe(m.pipe);
      };
      const c = await closed;
      if (control === ws) control = null;
      off = up ? null : { why: "can't be reached", down: true };
      if (up) o.log(`the relay connection closed (${c.code}${c.reason ? " " + theirLine(c.reason) : ""}); reconnecting`);
      up = false;
      if (stopped) break;
      // (another process registered this same host: it wins, and this one stops trying)
      if (c.code === 4409) { state = "replaced"; off = { why: "has this same host from another process, so it sends nobody to this one" }; o.log("another process registered this host at the relay: this one stopped using it"); return; }
      if (c.code === 4403) { state = "not admitted"; off = { why: o.token ? "doesn't take this host's relay token" : "refuses this host: it has no relay token", token: true }; o.log("the relay didn't admit this host: sign in (its token), then it tries again"); backoff = Math.max(backoff, 30_000); }
      // (said by the relay itself: another host's token, or too many hosts with this one)
      else if (c.code === 4429) { state = "refused"; off = { why: `refuses this host: ${theirLine(c.reason) || "too many hosts"}` }; o.log(`the relay refused this host: ${theirLine(c.reason) || "too many hosts"}`); backoff = Math.max(backoff, 30_000); }
      else if (c.code === 4401) { state = "refused"; off = { why: "refuses this host's signature: it may have another address of its own" }; o.log(`the relay refused this host's signature: is ${origin} the relay's own address?`); backoff = Math.max(backoff, 30_000); }
      else state = "connecting";
      // (stop() clears the wait, so a stopped link leaves no timer behind and the process can exit)
      await new Promise<void>((r) => { wake = r; timer = setTimeout(r, other ? OTHERS_MS[Math.min(others++, OTHERS_MS.length - 1)] : backoff); });
      clearTimeout(timer); wake = null;
    }
  }
  void run();
  return {
    get up() { return up; },
    get state() { return state; },
    /** null: the host is reached over it, or that isn't known yet (known waits till it is, at most `ms`) */
    get off() { return off; },
    async known(ms: number) { for (const end = Date.now() + ms; !up && !off && !stopped && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50)); },
    stop() {
      stopped = true; clearTimeout(timer); wake?.();
      try { control?.close(1000); } catch {}
      for (const p of pipes) { try { p.close(1001); } catch {} }
    },
  };
}
export type RelayLink = ReturnType<typeof relayLink>;
