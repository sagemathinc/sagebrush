// The host's side of the relay (relay/relay.ts): its control socket out to the relay (kept up, reconnecting with
// backoff), and for each client that asks for this host, a pipe, handed to `accept` as a raw socket (conn.ts puts the
// Noise channel on it). The host signs for the origin it dialed (relay/wire.ts), so a signature it gives one relay is
// no good at another; its sign-in token goes with the registration (the relay's admission), and only over TLS or to
// this machine (tokenGoesSafely).
import { DEFAULTS } from "../defaults.ts";
import { relayBase, relayUrl } from "../relay/address.ts";
import { acceptText, b64u, PIPE_RE, registerText, relayOrigin } from "../relay/wire.ts";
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
  /** pipes at once (the relay has its own limit per id too) */
  maxPipes?: number;
};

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
    const raw: RawSock = {
      send: (b) => { if (ws.readyState === WebSocket.OPEN) ws.send(b); },
      close: (code, reason) => { try { ws.close(code, reason); } catch {} },
    };
    const h = o.accept(raw);
    ws.onopen = () => ws.send(JSON.stringify({ t: "accept", id: keys.id, sig: keys.sign(acceptText(origin, id)) }));
    ws.onmessage = (e) => h.message(typeof e.data === "string" ? e.data : new Uint8Array(e.data as ArrayBuffer));
    ws.onclose = () => { pipes.delete(ws); h.closed(); };
    ws.onerror = () => {};
  }

  async function run() {
    for (let backoff = 1000; !stopped; backoff = Math.min(backoff * 2, 60_000)) {
      const ws = dial(relayUrl(base, `/v1/host?host=${keys.id}`));
      control = ws;
      const closed = new Promise<{ code: number; reason: string }>((resolve) => { ws.onclose = (e) => resolve({ code: e.code, reason: e.reason }); ws.onerror = () => {}; });
      ws.onmessage = (e) => {
        let m: any; try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m?.t === "challenge" && typeof m.nonce === "string" && !up)
          ws.send(JSON.stringify({ t: "register", pub: b64u(keys.signPub), sig: keys.sign(registerText(origin, m.nonce)), ...(o.token ? { token: o.token } : {}) }));
        else if (m?.t === "ok" && m.id === keys.id) { up = true; state = "up"; off = null; backoff = 1000; o.log(`connected to the relay at ${origin} as ${keys.id}`); }
        else if (m?.t === "open" && up && typeof m.pipe === "string" && PIPE_RE.test(m.pipe)) pipe(m.pipe);
      };
      const c = await closed;
      if (control === ws) control = null;
      off = up ? null : { why: "can't be reached", down: true };
      if (up) o.log(`the relay connection closed (${c.code}${c.reason ? " " + c.reason : ""}); reconnecting`);
      up = false;
      if (stopped) break;
      // (another process registered this same host: it wins, and this one stops trying)
      if (c.code === 4409) { state = "replaced"; off = { why: "has this same host from another process, so it sends nobody to this one" }; o.log("another process registered this host at the relay: this one stopped using it"); return; }
      if (c.code === 4403) { state = "not admitted"; off = { why: o.token ? "doesn't take this host's relay token" : "refuses this host: it has no relay token", token: true }; o.log("the relay didn't admit this host: sign in (its token), then it tries again"); backoff = Math.max(backoff, 30_000); }
      // (said by the relay itself: too many hosts with this token)
      else if (c.code === 4429) { state = "refused"; off = { why: `refuses this host: ${c.reason || "too many hosts"}` }; o.log(`the relay refused this host: ${c.reason || "too many hosts"}`); backoff = Math.max(backoff, 30_000); }
      else if (c.code === 4401) { state = "refused"; off = { why: "refuses this host's signature: it may have another address of its own" }; o.log(`the relay refused this host's signature: is ${origin} the relay's own address?`); backoff = Math.max(backoff, 30_000); }
      else state = "connecting";
      // (stop() clears the wait, so a stopped link leaves no timer behind and the process can exit)
      await new Promise<void>((r) => { wake = r; timer = setTimeout(r, backoff); });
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
