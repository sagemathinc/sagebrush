// The relay: hosts connect out to it, so a host needs no open port; a client (a browser, the terminal client, the app)
// asks it for a host by id, and it splices the two WebSockets together and forwards their messages as they are.
// Everything a client and a host say to each other is Noise ciphertext (link/channel.mjs): the relay can't read it,
// change it, or stand in for the host (the client pinned the host's key from the pairing link). It stores nothing.
// One small program, so anyone can run their own (self-hosting); main.ts runs it.
//
// The protocol (WebSocket, paths under /v1):
//   /v1/host            a host's control socket. The relay sends {"t":"challenge","nonce","origin"}; the host answers
//                       {"t":"register","pub","sig","token"}: its Ed25519 public key, its signature over
//                       registerText(origin, nonce) (wire.ts; the origin is the one the host dialed, so a signature
//                       made for another relay fails here), and its sign-in token for admission. The host's id is
//                       idOf(pub). One live registration per id: a newer one (proved again) replaces the older,
//                       which is closed with 4409. Then the relay sends {"t":"open","pipe"} for each client asking.
//   /v1/accept?pipe=P   the host's side of one pipe: its first message {"t":"accept","id","sig"} signs
//                       acceptText(origin, P). Then every message is forwarded to the client.
//   /v1/connect?host=I  a client's side: every message is forwarded to the host's side once it accepts (held until
//                       then, at most heldBytes, for at most acceptMs).
// Admission (the relay is gated): every registration's token goes to the `admit` hook, which says which account it
// is or refuses it; pipes go only to admitted hosts, and their bytes are metered per account (the `meter` hook).
// Limits against denial of service (Limits below): sockets at once per IP and in all; registrations per IP per
// minute; pipes per host id; frame size; time to register, to accept and idle; bytes held or buffered per pipe.
// Close codes: 4401 a bad signature, 4403 not admitted, 4404 the host isn't connected, 4408 too slow or idle,
// 4409 replaced by a newer registration, 4413 too many bytes held or buffered, 4429 too many pipes; 1009 (the
// WebSocket's own) a frame over maxFrame. An HTTP 429 refuses a socket over a per-IP limit before it opens.
// It never logs a payload, a token or an address: only host ids, accounts and counts (see host/README.md).
import { randomBytes } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { acceptText, ID_RE, idOf, PIPE_RE, registerText, relayOrigin, unb64u, verifySig } from "./wire.ts";

export type Limits = {
  /** WebSocket connections open at once from one IP address, and in all */
  connsPerIp: number; conns: number;
  /** /v1/host connections from one IP address per minute */
  registrationsPerMinute: number;
  /** pipes open or waiting at once to one host id */
  pipesPerId: number;
  /** the largest WebSocket message, in bytes (a Noise message is at most 65,535) */
  maxFrame: number;
  /** ms for a host to register, or a pipe's host side to accept, after its socket opens */
  registerMs: number;
  /** ms for a host to take a client's pipe */
  acceptMs: number;
  /** ms a pipe may pass nothing either way before it's closed */
  pipeIdleMs: number;
  /** seconds with nothing received (pings answered count) before any socket is dropped */
  socketIdleS: number;
  /** bytes a client may send before the host accepts */
  heldBytes: number;
  /** bytes waiting to be sent to one side of a pipe (a reader that stopped reading) before the pipe is closed */
  bufferedBytes: number;
};
export const DEFAULT_LIMITS: Limits = {
  connsPerIp: 256, conns: 20_000, registrationsPerMinute: 30, pipesPerId: 64, maxFrame: 65_535,
  registerMs: 10_000, acceptMs: 10_000, pipeIdleMs: 10 * 60_000, socketIdleS: 120, heldBytes: 256 << 10, bufferedBytes: 1 << 20,
};

/** Admission: the account a registration's token belongs to, or null to refuse it. `ip` is for the hook's own rate
 *  limits; the relay never logs it. */
export type Admit = (a: { token: string | undefined; id: string; ip: string }) => Promise<{ account: string } | null> | { account: string } | null;
/** One pipe's use, when it closes: for metering, per account. Never anything from the payload. */
export type MeterEvent = { account: string; id: string; up: number; down: number; openedAt: number; closedAt: number };

export type RelayOptions = {
  /** the relay's own public origin (wss://relay.example), the one hosts sign for */
  origin: string;
  hostname?: string;
  port?: number;
  admit: Admit;
  meter?: (e: MeterEvent) => void;
  log?: (line: string) => void;
  limits?: Partial<Limits>;
  /** the client's address from this request header (a reverse proxy's, such as cf-connecting-ip), not the socket's */
  ipHeader?: string;
};

type Reg = { ws: Sock; pub: Uint8Array; account: string };
type Pipe = { pipe: string; id: string; account: string; client: Sock; host?: Sock; openedAt: number; last: number; up: number; down: number; held: (string | Uint8Array)[]; heldBytes: number; timer?: ReturnType<typeof setTimeout>; done?: boolean };
type Data = { ip: string; timer?: ReturnType<typeof setTimeout> } & (
  | { kind: "host"; nonce: string; state: "new" | "checking" | "registered" | "closed"; id?: string }
  | { kind: "accept"; pipe: string; p?: Pipe }
  | { kind: "connect"; id: string; p?: Pipe });
type Sock = ServerWebSocket<Data>;

export function startRelay(o: RelayOptions) {
  const L: Limits = { ...DEFAULT_LIMITS, ...o.limits };
  const origin = relayOrigin(o.origin);
  const log = o.log ?? (() => {});
  const hosts = new Map<string, Reg>();
  const pipes = new Map<string, Pipe>();
  const pipesOf = new Map<string, Set<string>>();
  const connsOf = new Map<string, number>();
  const regsOf = new Map<string, number[]>();
  let conns = 0;

  const size = (m: string | Uint8Array) => (typeof m === "string" ? Buffer.byteLength(m) : m.byteLength);
  const json = (m: string | Uint8Array) => { if (typeof m !== "string" || m.length > 16_384) return null; try { const v = JSON.parse(m); return v && typeof v === "object" ? v : null; } catch { return null; } };
  const close = (ws: Sock | undefined, code: number, reason: string) => { try { ws?.close(code, reason); } catch {} };

  function endPipe(p: Pipe, code: number, reason: string) {
    if (p.done) return;
    p.done = true;
    clearTimeout(p.timer);
    pipes.delete(p.pipe);
    const set = pipesOf.get(p.id);
    set?.delete(p.pipe);
    if (set && !set.size) pipesOf.delete(p.id);
    // (one side closing closes the other, with its code when it's one a client may see)
    const c = code >= 4000 && code < 5000 ? code : 1000;
    close(p.client, c, reason); close(p.host, c, reason);
    try { o.meter?.({ account: p.account, id: p.id, up: p.up, down: p.down, openedAt: p.openedAt, closedAt: Date.now() }); } catch {}
  }

  /** Forward one message; a reader that stopped reading closes the pipe once bufferedBytes wait for it. */
  function forward(p: Pipe, to: Sock, m: string | Uint8Array, up: boolean) {
    p.last = Date.now();
    if (up) p.up += size(m); else p.down += size(m);
    const r = to.send(m);
    if (r === 0 || to.getBufferedAmount() > L.bufferedBytes) endPipe(p, 4413, "too much waiting for a reader");
  }

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const p of [...pipes.values()]) if (p.host && now - p.last > L.pipeIdleMs) endPipe(p, 4408, "idle");
    for (const [ip, ts] of regsOf) { const keep = ts.filter((t) => now - t < 60_000); if (keep.length) regsOf.set(ip, keep); else regsOf.delete(ip); }
  }, Math.max(50, Math.min(1000, L.pipeIdleMs / 4)));

  async function register(ws: Sock, d: Extract<Data, { kind: "host" }>, m: string | Uint8Array) {
    const r = json(m);
    const pub = unb64u(r?.pub, 32);
    if (r?.t !== "register" || !pub || !verifySig(pub, registerText(origin, d.nonce), r.sig)) { d.state = "closed"; close(ws, 4401, "bad registration"); log("refused a registration: bad signature"); return; }
    const id = idOf(pub);
    let who: { account: string } | null = null;
    try { who = await o.admit({ token: typeof r.token === "string" ? r.token.slice(0, 4096) : undefined, id, ip: d.ip }); } catch { who = null; }
    if (d.state !== "checking") return; // (the socket closed while admission was asked)
    if (!who || typeof who.account !== "string") { d.state = "closed"; close(ws, 4403, "not admitted: sign in"); log(`refused host ${id}: not admitted`); return; }
    clearTimeout(d.timer);
    d.state = "registered"; d.id = id;
    const old = hosts.get(id);
    hosts.set(id, { ws, pub, account: who.account });
    if (old) { close(old.ws, 4409, "replaced by a newer registration"); log(`host ${id} registered again (account ${who.account}); the older registration closed`); }
    else log(`host ${id} registered (account ${who.account})`);
    ws.send(JSON.stringify({ t: "ok", id }));
  }

  function accept(ws: Sock, d: Extract<Data, { kind: "accept" }>, m: string | Uint8Array) {
    const r = json(m);
    const p = pipes.get(d.pipe);
    const h = typeof r?.id === "string" ? hosts.get(r.id) : undefined;
    if (r?.t !== "accept" || !p || p.host || !h || p.id !== r.id || !verifySig(h.pub, acceptText(origin, d.pipe), r.sig)) { close(ws, 4401, "bad accept"); return; }
    clearTimeout(d.timer); clearTimeout(p.timer);
    d.p = p; p.host = ws; p.last = Date.now();
    for (const x of p.held) forward(p, ws, x, true);
    p.held = []; p.heldBytes = 0;
  }

  const server: Server = Bun.serve<Data, never>({
    hostname: o.hostname ?? "127.0.0.1",
    port: o.port ?? 41970,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === "/" && req.method === "GET") return new Response("sb-relay\n");
      const ip = (o.ipHeader ? req.headers.get(o.ipHeader)?.split(",")[0].trim() : srv.requestIP(req)?.address) || "?";
      let data: Data | null = null;
      if (url.pathname === "/v1/host") data = { kind: "host", ip, nonce: randomBytes(24).toString("base64url"), state: "new" };
      else if (url.pathname === "/v1/accept" && PIPE_RE.test(url.searchParams.get("pipe") ?? "")) data = { kind: "accept", ip, pipe: url.searchParams.get("pipe")! };
      else if (url.pathname === "/v1/connect" && ID_RE.test(url.searchParams.get("host") ?? "")) data = { kind: "connect", ip, id: url.searchParams.get("host")! };
      if (!data) return new Response("not found", { status: 404 });
      if (conns >= L.conns || (connsOf.get(ip) ?? 0) >= L.connsPerIp) return new Response("too many connections", { status: 429 });
      if (data.kind === "host") {
        const ts = regsOf.get(ip) ?? [];
        const now = Date.now();
        const recent = ts.filter((t) => now - t < 60_000);
        if (recent.length >= L.registrationsPerMinute) return new Response("too many registrations", { status: 429 });
        recent.push(now); regsOf.set(ip, recent);
      }
      conns++; connsOf.set(ip, (connsOf.get(ip) ?? 0) + 1);
      if (srv.upgrade(req, { data })) return;
      conns--; connsOf.set(ip, connsOf.get(ip)! - 1); if (!connsOf.get(ip)) connsOf.delete(ip);
      return new Response("a WebSocket upgrade", { status: 426 });
    },
    websocket: {
      maxPayloadLength: L.maxFrame,
      idleTimeout: L.socketIdleS,
      sendPings: true,
      // (Bun's own limit stays above ours, so ours (forward) acts first and closes the pipe whole)
      backpressureLimit: L.bufferedBytes * 4 + L.maxFrame,
      open(ws) {
        const d = ws.data;
        if (d.kind === "host") {
          d.timer = setTimeout(() => { if (d.state === "new" || d.state === "checking") { d.state = "closed"; close(ws, 4408, "too slow to register"); } }, L.registerMs);
          ws.send(JSON.stringify({ t: "challenge", nonce: d.nonce, origin }));
          return;
        }
        if (d.kind === "accept") { d.timer = setTimeout(() => { if (!d.p) close(ws, 4408, "too slow to accept"); }, L.registerMs); return; }
        const h = hosts.get(d.id);
        if (!h) { close(ws, 4404, "host not connected"); return; }
        const set = pipesOf.get(d.id) ?? new Set<string>();
        if (set.size >= L.pipesPerId) { close(ws, 4429, "too many pipes"); return; }
        const pipe = randomBytes(16).toString("base64url");
        const now = Date.now();
        const p: Pipe = { pipe, id: d.id, account: h.account, client: ws, openedAt: now, last: now, up: 0, down: 0, held: [], heldBytes: 0 };
        p.timer = setTimeout(() => { if (!p.host) endPipe(p, 4408, "the host didn't answer"); }, L.acceptMs);
        set.add(pipe); pipesOf.set(d.id, set); pipes.set(pipe, p); d.p = p;
        h.ws.send(JSON.stringify({ t: "open", pipe }));
      },
      message(ws, raw) {
        const d = ws.data;
        const m = typeof raw === "string" ? raw : new Uint8Array(raw);
        if (d.kind === "host") {
          // (nothing else is said on a control socket: one registration per socket)
          if (d.state !== "new") return;
          d.state = "checking";
          void register(ws, d, m);
          return;
        }
        if (d.kind === "accept") {
          if (d.p) { if (!d.p.done) forward(d.p, d.p.client, m, false); return; }
          accept(ws, d, m);
          return;
        }
        const p = d.p;
        if (!p || p.done) return;
        if (p.host) { forward(p, p.host, m, true); return; }
        // (before the host accepts: held, within heldBytes; a copy, as Bun may reuse the buffer)
        p.heldBytes += size(m);
        if (p.heldBytes > L.heldBytes) { endPipe(p, 4413, "too much before the host answered"); return; }
        p.held.push(typeof m === "string" ? m : Uint8Array.from(m));
      },
      close(ws, code, reason) {
        const d = ws.data;
        conns--;
        const n = (connsOf.get(d.ip) ?? 1) - 1;
        if (n > 0) connsOf.set(d.ip, n); else connsOf.delete(d.ip);
        clearTimeout(d.timer);
        if (d.kind === "host") {
          d.state = "closed";
          if (d.id && hosts.get(d.id)?.ws === ws) { hosts.delete(d.id); log(`host ${d.id} gone`); }
          return;
        }
        if (d.p) endPipe(d.p, code, String(reason ?? "").slice(0, 120));
      },
    },
  });

  return {
    origin,
    port: server.port as number,
    url: `ws://${o.hostname ?? "127.0.0.1"}:${server.port}`,
    /** what the relay holds now: counts only */
    stats: () => ({ hosts: hosts.size, pipes: pipes.size, conns }),
    has: (id: string) => hosts.has(id),
    stop() { clearInterval(sweep); server.stop(true); },
  };
}
export type Relay = ReturnType<typeof startRelay>;
