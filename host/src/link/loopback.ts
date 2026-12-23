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

export function startLoopback(o: LoopbackOptions) {
  let n = 0;
  const server: Server = Bun.serve<Data, never>({
    hostname: "127.0.0.1",
    port: o.port,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname !== "/sagebrush") return new Response("not found", { status: 404 });
      if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/.test(req.headers.get("host") ?? "")) return new Response("a loopback host name only", { status: 421 });
      const origin = req.headers.get("origin");
      if (origin !== null && !o.origins.includes(origin)) return new Response("origin", { status: 403 });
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
  return { port: server.port as number, stop: () => server.stop(true) };
}
