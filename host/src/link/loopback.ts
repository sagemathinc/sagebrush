// This host's loopback way in: a WebSocket on 127.0.0.1 (ws://127.0.0.1:<port>/sagebrush) carrying the same Noise
// channel as the relay (conn.ts). Loopback is never "trusted because local": on a shared computer every agent and
// every user is local, so a connection here is its device key and pairs only with the host's one-time code, as
// anywhere else. Also refused: a Host header that isn't a loopback name (a DNS rebinding), and a browser page whose
// Origin isn't one of `origins` (a client with no Origin header, the terminal client or the app, is let through to
// the handshake, where its key decides).
import type { Server } from "bun";
import { DEFAULTS } from "../defaults.ts";
import { HELD_MAX } from "../relay/paced.ts";
import { noiseServer, type ConnHandlers } from "./conn.ts";
import type { HostKeys } from "./keys.ts";
import { originOf } from "../options.ts";

export type LoopbackOptions = {
  keys: HostKeys;
  port: number;
  /** the page origins a browser may connect from */
  origins: string[];
  handlers: ConnHandlers;
  log: (s: string) => void;
  /** connections at once */
  maxConns?: number;
};

/** the socket is given no more while it holds this much: well below where Bun drops what it's given (16 MB) */
const SOCKET_HOLDS = 4 << 20;
/** a connection that is being closed is ended this long after, whatever its page has read by then */
const CLOSING_MS = 5_000;
type Data = { h?: ReturnType<typeof noiseServer>; /** what waits for the page, sent as the socket can take it */ go?: () => void; /** …and let go of, for the connection is over */ over?: () => void };

/** pages refused that the log names, at most (each once): any program here can say it's any page */
const SAID_MAX = 20;
/** An address of nothing but a scheme, a host and a port: the log names no other. */
const PLAIN = /^https?:\/\/(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/;

export function startLoopback(o: LoopbackOptions) {
  let n = 0;
  const said = { asked: new Set<string>(), named: new Set<string>() };
  // (the page itself can't see why its socket didn't open. How to allow it is said only of a page that a paired browser
  //  named: whatever else connects here may say it's any page)
  const refused = (given: string, how: keyof typeof said) => {
    const page = originOf(given), its = said[how];
    if (!page || its.has(page) || its.size >= SAID_MAX) return;
    its.add(page);
    const all = [...o.origins, page], plain = all.every((x) => PLAIN.test(x));
    o.log(`[loopback] a page${PLAIN.test(page) ? ` of ${page}` : ""} was refused: it isn't one of those that may connect to this port from this device${how === "named" && plain ? ` (${o.origins.join(" ") || "none"}). To allow it, install again with every page's address: ${all.map((x) => `--origin=${x}`).join(" ")}` : ""}`);
  };
  const server: Server = Bun.serve<Data, never>({
    hostname: "127.0.0.1",
    port: o.port,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname !== "/sagebrush") return new Response("not found", { status: 404 });
      if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/.test(req.headers.get("host") ?? "")) return new Response("a loopback host name only", { status: 421 });
      const origin = req.headers.get("origin");
      if (origin !== null && !o.origins.includes(origin)) { refused(origin, "asked"); return new Response("origin", { status: 403 }); }
      if (n >= (o.maxConns ?? DEFAULTS.loopbackConns)) return new Response("too many connections", { status: 429 });
      if (srv.upgrade(req, { data: {} })) return;
      return new Response("a WebSocket upgrade", { status: 426 });
    },
    websocket: {
      maxPayloadLength: 65_535,
      idleTimeout: 120,
      sendPings: true,
      open(ws) {
        n++;
        // (what doesn't fit the socket while the page stands still waits here, in order: Bun drops it, and after a message
        //  that's missing none can be read)
        const held: Uint8Array[] = [];
        let waits = 0, over = false, last: (() => void) | null = null, timer: ReturnType<typeof setTimeout> | undefined;
        const takes = (b: Uint8Array) => ws.getBufferedAmount() < SOCKET_HOLDS && ws.send(b) !== 0;
        ws.data.over = () => { over = true; held.length = 0; last = null; clearTimeout(timer); };
        // (closed: nothing more is taken, and what waits already goes first, for a page that reads on)
        const stop = (code?: number, reason?: string) => {
          if (over) return;
          over = true;
          timer = setTimeout(() => ws.terminate(), CLOSING_MS);
          last = () => { last = null; try { ws.close(code, reason); } catch {} };
          if (!held.length) last();
        };
        ws.data.go = () => { while (held.length && takes(held[0])) waits -= held.shift()!.length; if (!held.length) last?.(); };
        const send = (b: Uint8Array) => {
          if (over || (!held.length && takes(b))) return;
          held.push(b); waits += b.length;
          if (waits > HELD_MAX) { held.length = 0; stop(4413, "too much waiting for a reader"); }
        };
        ws.data.h = noiseServer(o.keys, "loopback", { send, close: stop }, o.handlers, o.log);
      },
      message(ws, m) { ws.data.h?.message(typeof m === "string" ? m : new Uint8Array(m)); },
      drain(ws) { ws.data.go?.(); },
      close(ws) { n--; ws.data.over?.(); ws.data.h?.closed(); },
    },
  });
  return { port: server.port as number, /** whether the page a paired browser is on may connect here (if not, the log says how to allow it) */ takes: (page: string) => { const yes = o.origins.includes(page); if (!yes) refused(page, "named"); return yes; }, stop: () => server.stop(true) };
}
