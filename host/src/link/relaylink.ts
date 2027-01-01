// The host's side of the relay (relay/relay.ts): its control socket out to the relay (kept up, reconnecting with
// backoff), and for each client that asks for this host, a pipe, handed to `accept` as a raw socket (conn.ts puts the
// Noise channel on it). The host signs for the origin it dialed (relay/wire.ts), so a signature it gives one relay is
// no good at another; its sign-in token goes with the registration (the relay's admission), and only over TLS or to
// this machine (tokenGoesSafely).
import { randomBytes } from "node:crypto";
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
  /** it's connected to the relay (again); `m`: what that said */
  onUp?(m: Record<string, unknown>): void;
  /** …it isn't any more */
  onDown?(): void;
  /** another line of the relay's, that this file doesn't know */
  onLine?(m: Record<string, unknown>): void;
  /** the relay says that the account's list of browsers has changed (given: this host tells the relay that it listens for that) */
  onLook?(): void;
  /** pipes at once (the relay has its own limit per id too) */
  maxPipes?: number;
  /** which run of this program it is (relay/wire.ts RUN_RE); a test's own */
  run?: string;
  /** how long another computer counts as asking to be this host after it last did (default TWICE_GONE_MS); a test's own */
  twiceMs?: number;
};

/** This run of the program, in memory only: so a relay tells a second computer with this host's folder from this one that
 *  comes again */
const RUN = randomBytes(16).toString("base64url");
/** Kept out, as another computer is running as this host and answers there: it asks again after these, the last one each time */
const TWICE_MS = [2000, 5000, 10_000, 30_000, 60_000];
/** The one kept out asks each minute (TWICE_MS): when it hasn't for this long, it's gone */
const TWICE_GONE_MS = 150_000;
/** What to do when the other computer isn't one the person knows: the one that was there first stays, whichever it is */
const WAY_BACK = "If you don't know the other one, revoke this computer's relay token and give this one a new one";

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
  let twice: number | null = null, gone: ReturnType<typeof setTimeout> | undefined, onTwice = () => {};
  let wake: (() => void) | null = null, timer: ReturnType<typeof setTimeout> | undefined;

  /** The other computer no longer asks, or this one has lost its place, and may be the one that's kept out next */
  const noTwice = () => { clearTimeout(gone); if (twice === null) return; twice = null; onTwice(); };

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
    let others = 0, kept = 0;
    for (let backoff = 1000; !stopped; backoff = Math.min(backoff * 2, 60_000)) {
      const ws = dial(relayUrl(base, `/v1/host?host=${keys.id}`));
      control = ws;
      let other = false;
      const closed = new Promise<{ code: number; reason: string }>((resolve) => { ws.onclose = (e) => resolve({ code: e.code, reason: e.reason }); ws.onerror = () => {}; });
      ws.onmessage = (e) => {
        let m: any; try { m = JSON.parse(String(e.data)); } catch { return; }
        // (signs: with this token it also signs as a client, dialhost.ts, so the relay may ask for that)
        if (m?.t === "challenge" && typeof m.nonce === "string" && !up)
          ws.send(JSON.stringify({ t: "register", pub: b64u(keys.signPub), sig: keys.sign(registerText(origin, m.nonce)), ...(o.onLine ? { stops: 1 } : {}), ...(o.token ? { token: o.token } : {}), signs: 1, ...(o.onLook ? { look: 1 } : {}), run: o.run ?? RUN }));
        else if (m?.t === "ok" && m.id === keys.id) { up = true; state = "up"; off = null; backoff = 1000; others = kept = 0; o.log(`connected to the relay at ${origin} as ${keys.id}`); o.onUp?.(m); }
        // (another run of this host is at the relay, on another computer: this one says that it's there, and stays. One that
        //  is stopping doesn't, so the next takes its place at once)
        else if (m?.t === "there" && up && !stopped && typeof m.q === "string" && m.q.length <= 64) {
          ws.send(JSON.stringify({ t: "here", q: m.q }));
          const first = twice === null;
          twice = Date.now();
          clearTimeout(gone);
          gone = setTimeout(noTwice, o.twiceMs ?? TWICE_GONE_MS);
          gone.unref?.();
          if (first) { o.log(`another computer is running as this one: the relay keeps it out while this one runs. Stop it there. ${WAY_BACK}`); onTwice(); }
        }
        else if (m?.t === "refused" && m.why === "other-host") other = true;
        else if (m?.t === "open" && up && typeof m.pipe === "string" && PIPE_RE.test(m.pipe)) pipe(m.pipe);
        else if (m?.t === "look" && up && o.onLook) o.onLook();
        else if (up && typeof m?.t === "string") o.onLine?.(m);
      };
      const c = await closed;
      if (control === ws) control = null;
      off = up ? null : { why: "can't be reached", down: true };
      if (up) o.log(`the relay connection closed (${c.code}${c.reason ? " " + theirLine(c.reason) : ""}); reconnecting`);
      if (up) o.onDown?.();
      up = false;
      if (stopped) break;
      noTwice();
      // (another process registered this same host: it wins, and this one stops trying)
      if (c.code === 4409) { state = "replaced"; off = { why: "has this same computer from another process, so it sends nobody to this one" }; o.log("another process registered this computer at the relay: this one stopped using it"); return; }
      if (c.code === 4410) {
        if (!kept) o.log(`another computer is running as this one, and the relay sends everybody there: stop one of the two. ${WAY_BACK}. This one asks again`);
        state = "kept out"; off = { why: `has another computer running as this same one, so it sends nobody to this one. Stop one of the two. ${WAY_BACK}` };
      }
      else if (c.code === 4403) { state = "not admitted"; const said = theirLine(/^not admitted: (?!sign in)(.+)$/s.exec(c.reason ?? "")?.[1] ?? ""); off = { why: said ? `refuses this computer: ${said}` : o.token ? "doesn't take this computer's relay token" : "refuses this computer: it has no relay token", token: true }; o.log(said ? `the relay didn't admit this computer: ${said}` : "the relay didn't admit this computer: sign in (its token), then it tries again"); backoff = Math.max(backoff, 30_000); }
      // (said by the relay itself: another computer's token, or too many computers with this one)
      else if (c.code === 4429) { state = "refused"; off = { why: `refuses this computer: ${theirLine(c.reason) || "too many computers"}` }; o.log(`the relay refused this computer: ${theirLine(c.reason) || "too many computers"}`); backoff = Math.max(backoff, 30_000); }
      else if (c.code === 4401) { state = "refused"; off = { why: "refuses this computer's signature: it may have another address of its own" }; o.log(`the relay refused this computer's signature: is ${origin} the relay's own address?`); backoff = Math.max(backoff, 30_000); }
      else state = "connecting";
      // (stop() clears the wait, so a stopped link leaves no timer behind and the process can exit)
      await new Promise<void>((r) => { wake = r; timer = setTimeout(r, c.code === 4410 ? TWICE_MS[Math.min(kept++, TWICE_MS.length - 1)] : other ? OTHERS_MS[Math.min(others++, OTHERS_MS.length - 1)] : backoff); });
      clearTimeout(timer); wake = null;
    }
  }
  void run();
  return {
    get up() { return up; },
    /** A line to the relay; false: it isn't connected. */
    tell(m: object): boolean { if (!up || control?.readyState !== WebSocket.OPEN) return false; try { control.send(JSON.stringify(m)); return true; } catch { return false; } },
    get state() { return state; },
    /** when another computer last asked to be this host, while this one has its place at the relay; null: none does (any more) */
    get twice() { return twice; },
    /** told when that begins, and when it's over */
    onTwice(f: () => void) { onTwice = f; },
    /** null: the host is reached over it, or that isn't known yet (known waits till it is, at most `ms`) */
    get off() { return off; },
    async known(ms: number) { for (const end = Date.now() + ms; !up && !off && !stopped && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50)); },
    stop() {
      stopped = true; clearTimeout(timer); clearTimeout(gone); wake?.();
      try { control?.close(1000); } catch {}
      for (const p of pipes) { try { p.close(1001); } catch {} }
    },
  };
}
export type RelayLink = ReturnType<typeof relayLink>;
