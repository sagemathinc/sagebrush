// This host's loopback way in: a WebSocket on 127.0.0.1 (ws://127.0.0.1:<port>/sagebrush) carrying the same Noise
// channel as the relay (conn.ts). Loopback is never "trusted because local": on a shared computer every agent and
// every user is local, so a connection here is its device key and pairs only with the host's one-time code, as
// anywhere else. Also refused: a Host header that isn't a loopback name (a DNS rebinding), and a browser page whose
// Origin isn't one of `origins` (a client with no Origin header, the terminal client or the app, is let through to
// the handshake, where its key decides).
import type { Server } from "bun";
import { DEFAULTS } from "../defaults.ts";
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

type Data = { h?: ReturnType<typeof noiseServer> };

/** pages refused that the log names, at most (each once): any program here can say it's any page */
const SAID_MAX = 20;

export function startLoopback(o: LoopbackOptions) {
  let n = 0;
  const said = new Set<string>();
  // (the page itself can't see why its socket didn't open)
  const refused = (given: string) => {
    const page = originOf(given);
    if (!page || said.has(page) || said.size >= SAID_MAX) return;
    said.add(page);
    o.log(`[loopback] a page of ${page} was refused: it isn't one of those that may connect to this port from this device (${o.origins.join(" ") || "none"}). To allow it, install again with every page's address: ${[...o.origins, page].map((x) => `--origin=${x}`).join(" ")}`);
  };
  const server: Server = Bun.serve<Data, never>({
    hostname: "127.0.0.1",
    port: o.port,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname !== "/sagebrush") return new Response("not found", { status: 404 });
      if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/.test(req.headers.get("host") ?? "")) return new Response("a loopback host name only", { status: 421 });
      const origin = req.headers.get("origin");
      if (origin !== null && !o.origins.includes(origin)) { refused(origin); return new Response("origin", { status: 403 }); }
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
        ws.data.h = noiseServer(o.keys, "loopback", { send: (b) => { ws.send(b); }, close: (code, reason) => { try { ws.close(code, reason); } catch {} } }, o.handlers, o.log);
      },
      message(ws, m) { ws.data.h?.message(typeof m === "string" ? m : new Uint8Array(m)); },
      close(ws) { n--; ws.data.h?.closed(); },
    },
  });
  return { port: server.port as number, /** whether a page of this origin may connect here (if not, the log says how to allow it) */ takes: (page: string) => { const yes = o.origins.includes(page); if (!yes) refused(page); return yes; }, stop: () => server.stop(true) };
}
