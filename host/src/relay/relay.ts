// The relay: hosts connect out to it, so a host needs no open port; a client (a browser, the terminal client, the app)
// asks it for a host by id, and it splices the two WebSockets together and forwards their messages as they are.
// Everything a client and a host say to each other is Noise ciphertext (link/channel.mjs): the relay can't read it,
// change it, or stand in for the host (the client pinned the host's key from the pairing link). It stores nothing.
// One small program, so anyone can run their own (self-hosting); main.ts runs it.
//
// The protocol (WebSocket, paths under /v1):
//   /v1/host[?host=I]   a host's control socket. The relay sends {"t":"challenge","nonce","origin"}; the host answers
//                       {"t":"register","pub","sig","token"}: its Ed25519 public key, its signature over
//                       registerText(origin, nonce) (wire.ts; the origin is the one the host dialed, so a signature
//                       made for another relay fails here), and its sign-in token for admission ("signs":1 beside
//                       them: as a client it signs too, below; nothing is asked of that yet). The host's id is
//                       idOf(pub). One live registration per id: a newer one (proved again) replaces the older,
//                       which is closed with 4409. But a register may name the run of the host's program ("run":
//                       wire.ts); if the one that's registered named another, it's asked {"t":"there","q"}, and when it
//                       says {"t":"here","q"} within thereMs, it stays and the new one is closed with 4410: two
//                       computers run as one host, as after its folder was copied. Then the relay sends {"t":"open","pipe"} for each client asking.
//                       (?host=I, the id the host will prove, is what the hosted relay routes by: web/cloud/hostrelay;
//                       here it's optional, and when given, a registration proving another id is refused, 4401.)
//   /v1/accept?pipe=P[&host=I]  the host's side of one pipe (host=I as above: when given, it must be the id accepting): its first message {"t":"accept","id","sig"} signs
//                       acceptText(origin, P). Then every message is forwarded to the client.
//   /v1/connect?host=I  a client's side: its first message is {"t":"connect","token"}, its sign-in token. Only once
//                       that's admitted does a pipe open (and the host hear of it); every later message is forwarded
//                       to the host's side once it accepts (held until then, at most heldBytes, for at most acceptMs).
//                       A client that is a host itself may name its key too, {"t":"connect","token","key"}: the relay
//                       sends {"t":"challenge","nonce","origin"} and takes {"t":"connect","token","key","sig"} over
//                       reachText(origin, I, nonce). It needn't wait for that: its binary messages before the
//                       signature are held (UNSIGNED_BYTES), and nothing is looked up before it's right.
// Admission (the relay is gated): every host's registration and every client's connect carries a sign-in token for
// the `admit` hook, which says which account it is or refuses it, before any pipe opens; a pipe's bytes are metered
// to its host's account (the `meter` hook).
// Limits against denial of service (Limits below; defaults.ts): sockets at once per IP and in all; registrations per
// IP per minute; pipes per host id, and pipe opens per host id per minute (a token bucket, as each one makes the host
// do a handshake); frame size; time to register, to connect, to accept and idle; bytes held or buffered per pipe,
// and buffered per host id; a reader that takes nothing (readers.ts), or, for an end that says what it has read
// ("reads":1 in its connect or accept: marks.ts), one whose answer doesn't come.
// Close codes: 4400 a connect that isn't one, 4401 a bad signature, 4403 not admitted, 4404 the host isn't
// connected, 4408 too slow or idle, 4409 replaced by a newer registration,
// 4410 another computer runs as this host, 4413 too many bytes held or buffered,
// 4429 too many pipes open, 4430 pipes opened too fast; 1009 (the WebSocket's own) a frame over maxFrame. An HTTP 429
// refuses a socket over a per-IP limit before it opens.
// It never logs a payload, a token or an address: only host ids, accounts and counts (see host/README.md).
import { randomBytes } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { DEFAULTS } from "../defaults.ts";
import { answered, ask, dueAt, settled, share, told, windowOf, type Flow } from "./marks.ts";
import { Readers } from "./readers.ts";
import { acceptText, ID_RE, idOf, PIPE_RE, reachText, registerText, relayOrigin, RUN_RE, TWICE, unb64u, UNSIGNED_BYTES, UNSIGNED_FRAMES, verifySig } from "./wire.ts";

export type Limits = { -readonly [K in keyof typeof DEFAULTS.relay]: number };
export const DEFAULT_LIMITS: Limits = { ...DEFAULTS.relay };

/** Admission: the account a sign-in token belongs to, or null to refuse it; `role` says whether a host is registering
 *  or a client connecting to host `id`. `ip` is for the hook's own rate limits; the relay never logs it. */
export type Admit = (a: { role: "host" | "client"; token: string | undefined; id: string; ip: string }) => Promise<{ account: string } | null> | { account: string } | null;
/** …one whose list can be asked again, so that what a token opened ends when it's taken out: `key` is what's kept of the token,
 *  `now` gives the account of such a key as the list is now, or throws (it can't be read: nothing ends) */
export type Admission = Admit & { key?: (token: string | undefined) => string; now?: () => (key: string) => string | null };
/** One pipe's use, when it closes: for metering, per account. Never anything from the payload. */
export type MeterEvent = { account: string; id: string; up: number; down: number; openedAt: number; closedAt: number };

export type RelayOptions = {
  /** the relay's own public origin (wss://relay.example), the one hosts sign for */
  origin: string;
  hostname?: string;
  port?: number;
  admit: Admission;
  meter?: (e: MeterEvent) => void;
  log?: (line: string) => void;
  limits?: Partial<Limits>;
  /** the client's address from this request header (a reverse proxy's, such as cf-connecting-ip), not the socket's */
  ipHeader?: string;
};

/** a token's key, and the account it let in */
type Its = { key?: string; account: string };
type Reg = { ws: Sock; /** its line's place in the order they were opened */ n: number; pub: Uint8Array; account: string; key?: string; run?: string; /** what waits for it to say that it's there */ asks: Map<string, (there: boolean) => void> };
type Pipe = { pipe: string; id: string; account: string; /** what let its client in, and its host as it opened: either ends it */ let: Its[]; client: Sock; host?: Sock; openedAt: number; last: number; up: number; down: number; held: (string | Uint8Array)[]; heldBytes: number; timer?: ReturnType<typeof setTimeout>; done?: boolean; rest?: { code: number; reason: string; to: Sock }; reads: { client: boolean; host: boolean }; flow: { up: Flow; down: Flow } };
type Data = { ip: string; timer?: ReturnType<typeof setTimeout> } & (
  | { kind: "host"; n: number; nonce: string; state: "new" | "checking" | "registered" | "closed"; id?: string; want?: string }
  | { kind: "accept"; pipe: string; want?: string; p?: Pipe }
  | { kind: "connect"; id: string; state: "new" | "checking" | "open" | "closed"; pre: (string | Uint8Array)[]; preBytes: number; /** the key it named, and what it's to sign */ key?: string; nonce?: string; p?: Pipe });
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
  const buckets = new Map<string, { n: number; at: number }>();
  let conns = 0, lines = 0;

  /** One pipe open to host `id`, from its token bucket; false when it's empty. */
  function take(id: string): boolean {
    const now = Date.now();
    const b = buckets.get(id) ?? { n: L.pipeOpenBurst, at: now };
    b.n = Math.min(L.pipeOpenBurst, b.n + ((now - b.at) * L.pipeOpensPerMinute) / 60_000); b.at = now;
    buckets.set(id, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }

  const size = (m: string | Uint8Array) => (typeof m === "string" ? Buffer.byteLength(m) : m.byteLength);
  const UNSURE = "couldn't be checked: try again";
  const json = (m: string | Uint8Array) => { if (typeof m !== "string" || m.length > 16_384) return null; try { const v = JSON.parse(m); return v && typeof v === "object" ? v : null; } catch { return null; } };
  /** the clients asked for a signature that hasn't come */
  const asked = new Set<Sock>();
  /** What a client sent before a pipe opened isn't kept once it's closed, though it may be slow to go */
  const letGo = (ws: Sock) => { const d = ws.data; asked.delete(ws); if (d.kind === "connect") { d.pre = []; d.preBytes = 0; } };
  const close = (ws: Sock | undefined, code: number, reason: string) => { if (ws) letGo(ws); try { ws?.close(code, reason); } catch {} };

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
    // (a side with much waiting is let go of at once, without the code: a close would first wait for it to read it all)
    for (const s of [p.client, p.host]) if (s && waits(s) > L.stalledBytes) s.terminate(); else close(s, c, reason);
    try { o.meter?.({ account: p.account, id: p.id, up: p.up, down: p.down, openedAt: p.openedAt, closedAt: Date.now() }); } catch {}
  }

  /** One side closed by itself: the other gets what still waits for it, then the close.  Until then the pipe stays, so it
   *  counts in every limit, and a reader that takes nothing is given up as ever. */
  function left(p: Pipe, by: Sock, code: number, reason: string) {
    const to = by === p.client ? p.host : p.client;
    if (!p.rest && to && waits(to) > L.stalledBytes) p.rest = { code, reason, to };
    else endPipe(p, code, reason);
  }
  /** …which is when so little waits that an ordinary close can bring it */
  const rested = (p: Pipe) => { if (p.rest && waiting(p) <= L.stalledBytes) endPipe(p, p.rest.code, p.rest.reason); };

  const waits = (s: Sock) => s.getBufferedAmount();
  const readers = new Readers<Sock>(() => L, waits);
  const waiting = (p: Pipe) => waits(p.client) + (p.host ? waits(p.host) : 0);
  const SLOW = "too much waiting for a reader";
  /** the time `s`, one side of a pipe, is given up: by what it has said it read, or by what its socket still holds */
  const dueOf = (p: Pipe, s: Sock, now: number) => (p.reads[s === p.client ? "client" : "host"] ? (s === p.client ? dueAt(p.flow.down, p.down, L) : dueAt(p.flow.up, p.up, L)) : readers.due(s, now));
  /** A text frame from one side: whether it's its answer to a mark, as a reader or as a sender, and so not for the other side */
  function proved(p: Pipe, from: Sock, m: string | Uint8Array): boolean {
    const [me, dir, sent, sender] = from === p.client ? (["client", "down", p.down, p.host] as const) : (["host", "up", p.up, p.client] as const);
    const f = p.reads[me] && typeof m === "string" ? answered(p.flow[dir], m) : null;
    if (!f) {
      const mine = dir === "up" ? "down" : "up", g = p.reads[me] && typeof m === "string" ? settled(p.flow[mine], m) : null;
      if (g) p.flow[mine] = g;
      return !!g;
    }
    p.flow[dir] = f;
    if (sender && !p.rest && paces(p)) tell(p, dir, windowOf(ways(p.id, p.flow[dir]), paced(p.id).length, L.bufferedBytesPerId, L));
    mark(p, dir, from, sent);
    return true;
  }
  /** both ends say what they've read, so each is told how much it may have on the way */
  const paces = (p: Pipe) => !!p.host && p.reads.client && p.reads.host;
  const pipesTo = (id: string) => [...(pipesOf.get(id) ?? [])].map((k) => pipes.get(k)!);
  const paced = (id: string) => pipesTo(id).filter((p) => paces(p) && !p.rest);
  /** the directions of a host's pipes whose reader says what it has read, but not `not` */
  const ways = (id: string, not: Flow) => pipesTo(id).flatMap((p) => [...(p.reads.client ? [{ f: p.flow.down, sent: p.down }] : []), ...(p.reads.host ? [{ f: p.flow.up, sent: p.up }] : [])]).filter((w) => w.f !== not);
  function tell(p: Pipe, dir: "up" | "down", max: number) {
    const k = told(p.flow[dir], max);
    p.flow[dir] = k.flow;
    for (const t of k.texts) (dir === "up" ? p.client : p.host!).send(t);
  }
  /** A pipe whose two ends say what they've read opened: the others' windows shrink to what each gets now, and it gets its own */
  function shareOut(p: Pipe) {
    const all = paced(p.id), most = share(all.length, L.bufferedBytesPerId, L);
    for (const q of all) if (q !== p) for (const dir of ["up", "down"] as const) {
      if (q.flow[dir].may! - q.flow[dir].read <= most) continue;
      tell(q, dir, most);
      mark(q, dir, dir === "up" ? q.host! : q.client, q[dir]);
    }
    for (const dir of ["up", "down"] as const) tell(p, dir, windowOf(ways(p.id, p.flow[dir]), all.length, L.bufferedBytesPerId, L));
  }
  function mark(p: Pipe, dir: "up" | "down", to: Sock, sent: number) { const k = ask(p.flow[dir], sent, L); if (k) { p.flow[dir] = k.flow; to.send(k.text); } }

  /** Forward one message, unless too much waits for its reader, or for this host's readers in all: the pipe with the most
   *  waiting is closed then. */
  function forward(p: Pipe, to: Sock, m: string | Uint8Array, up: boolean) {
    // (an end that takes part gets no text but the relay's own: marks.ts)
    if (typeof m === "string" && p.reads[up ? "host" : "client"]) return;
    p.last = Date.now();
    if (up) p.up += size(m); else p.down += size(m);
    const n = size(m), r = to.send(m);
    // (0: Bun dropped it; an empty message is 0 bytes too)
    if (readers.sent(to, n) || (r === 0 && n > 0)) { endPipe(p, 4413, SLOW); return; }
    if (p.reads[up ? "host" : "client"]) mark(p, up ? "up" : "down", to, up ? p.up : p.down);
    if (!waits(to)) return;
    const all = pipesTo(p.id).map((q) => ({ q, w: waiting(q) }));
    if (all.reduce((t, x) => t + x.w, 0) > L.bufferedBytesPerId) endPipe(all.reduce((a, b) => (b.w > a.w ? b : a)).q, 4413, SLOW);
  }

  /** What a token opened ends once it's out of the list, or is another account's there */
  function ended() {
    let list: ((key: string) => string | null) | undefined;
    try { list = o.admit.now?.(); } catch { return; }
    if (!list) return;
    // (one that isn't known by a key can't be looked up: it ends)
    const gone = (x: Its) => x.key === undefined || list!(x.key) !== x.account;
    for (const [id, h] of [...hosts]) if (gone(h)) {
      hosts.delete(id); log(`host ${id} ended: its token was revoked`);
      close(h.ws, 4403, "not admitted: the token was revoked");
    }
    // (each pipe by its own two: one its host opened with an earlier token goes on when a later one is taken out)
    for (const p of [...pipes.values()]) { const i = p.let.findIndex(gone); if (i >= 0) endPipe(p, 4403, `not admitted: the ${i ? "host's " : ""}token was revoked`); }
  }
  /** Whether a registered host says that it's there, within thereMs */
  const there = (h: Reg) => new Promise<boolean>((done) => {
    const q = randomBytes(12).toString("base64url"), t = setTimeout(() => end(false), L.thereMs);
    const end = (yes: boolean) => { clearTimeout(t); h.asks.delete(q); done(yes); };
    h.asks.set(q, end);
    h.ws.send(JSON.stringify({ t: "there", q }));
  });

  const sweep = setInterval(() => {
    const now = Date.now();
    ended();
    for (const p of [...pipes.values()]) {
      rested(p);
      if (p.host && now - p.last > L.pipeIdleMs) endPipe(p, 4408, "idle");
      else if ((p.rest ? [p.rest.to] : [p.client, p.host]).some((s) => s && (dueOf(p, s, now) ?? Infinity) <= now)) endPipe(p, 4413, SLOW);
    }
    for (const [id, b] of buckets) if (b.n + ((now - b.at) * L.pipeOpensPerMinute) / 60_000 >= L.pipeOpenBurst) buckets.delete(id);
    for (const [ip, ts] of regsOf) { const keep = ts.filter((t) => now - t < 60_000); if (keep.length) regsOf.set(ip, keep); else regsOf.delete(ip); }
  }, Math.max(50, Math.min(1000, L.pipeIdleMs / 4, L.stalledMs / 4)));

  const keyOf = (token: unknown) => o.admit.key?.(typeof token === "string" ? token.slice(0, 4096) : undefined);

  async function register(ws: Sock, d: Extract<Data, { kind: "host" }>, m: string | Uint8Array) {
    const r = json(m);
    const pub = unb64u(r?.pub, 32);
    if (r?.t !== "register" || !pub || !verifySig(pub, registerText(origin, d.nonce), r.sig)) { d.state = "closed"; close(ws, 4401, "bad registration"); log("refused a registration: bad signature"); return; }
    const id = idOf(pub);
    if (d.want && d.want !== id) { d.state = "closed"; close(ws, 4401, "bad registration"); log("refused a registration: not the id it named"); return; }
    // (a check that fails says nothing about the token: not admitted now, and told to come again)
    const admitted = async () => {
      let who: { account: string } | null = null, unsure = false;
      try { who = await o.admit({ role: "host", token: typeof r.token === "string" ? r.token.slice(0, 4096) : undefined, id, ip: d.ip }); } catch { unsure = true; }
      if (d.state !== "checking") return null; // (the socket closed while admission was asked)
      if (unsure) { d.state = "closed"; close(ws, 4408, UNSURE); log(`host ${id} not registered: whether it's admitted couldn't be checked`); return null; }
      if (!who || typeof who.account !== "string") { d.state = "closed"; close(ws, 4403, "not admitted: sign in"); log(`refused host ${id}: not admitted`); return null; }
      return who;
    };
    let who = await admitted();
    if (!who) return;
    clearTimeout(d.timer);
    // (another run of this host is registered: a restart, whose old line nobody ended yet, or a second computer. If it
    //  answers it's the second, and the first stays; one that doesn't is over)
    const run = typeof r.run === "string" && RUN_RE.test(r.run) ? r.run : undefined;
    let asked: Reg | undefined;
    for (let h = hosts.get(id); h && h !== asked && run && h.run && h.run !== run; h = hosts.get(id)) {
      const yes = await there(h);
      if ((d.state as string) !== "checking") return;
      if (yes) { d.state = "closed"; close(ws, 4410, TWICE); log(`host ${id} runs on another computer too: that one was kept out`); return; }
      asked = h;
      // (its token may have been taken out meanwhile: then it takes nobody's place)
      if (!(who = await admitted())) return;
    }
    const old = hosts.get(id);
    // (one that came while this one waited, and that nobody asks: an older host, or this same run again. The line opened
    //  later stays: a host dials again only once its earlier line is over, also where that wasn't seen here)
    if (asked && old && old !== asked && old.n > d.n) { d.state = "closed"; close(ws, 4409, "replaced by a newer registration"); return; }
    d.state = "registered"; d.id = id;
    hosts.set(id, { ws, n: d.n, pub, account: who.account, key: keyOf(r.token), run, asks: new Map() });
    if (old) { close(old.ws, 4409, "replaced by a newer registration"); log(`host ${id} registered again (account ${who.account}); the older registration closed`); }
    else log(`host ${id} registered (account ${who.account})`);
    ws.send(JSON.stringify({ t: "ok", id }));
  }

  function accept(ws: Sock, d: Extract<Data, { kind: "accept" }>, m: string | Uint8Array) {
    const r = json(m);
    const p = pipes.get(d.pipe);
    const h = typeof r?.id === "string" ? hosts.get(r.id) : undefined;
    if (r?.t !== "accept" || !p || p.host || !h || p.id !== r.id || (d.want !== undefined && d.want !== r.id) || !verifySig(h.pub, acceptText(origin, d.pipe), r.sig)) { close(ws, 4401, "bad accept"); return; }
    clearTimeout(d.timer); clearTimeout(p.timer);
    d.p = p; p.host = ws; p.last = Date.now(); p.reads.host = r.reads === 1;
    if (paces(p)) shareOut(p);
    for (const x of p.held) forward(p, ws, x, true);
    p.held = []; p.heldBytes = 0;
  }

  /** A client's connect: admitted first; only then the host, the pipe limits and the pipe. */
  async function connect(ws: Sock, d: Extract<Data, { kind: "connect" }>, m: string | Uint8Array) {
    const r = json(m);
    if (r?.t !== "connect") { d.state = "closed"; close(ws, 4400, "say connect first"); return; }
    if (d.nonce === undefined && r.key !== undefined) {
      if (!unb64u(r.key, 32)) { d.state = "closed"; close(ws, 4401, "bad key"); return; }
      d.key = r.key as string; d.nonce = randomBytes(24).toString("base64url"); d.state = "new"; asked.add(ws);
      ws.send(JSON.stringify({ t: "challenge", nonce: d.nonce, origin }));
      return;
    }
    if (d.nonce !== undefined && (r.key !== d.key || !verifySig(unb64u(d.key, 32)!, reachText(origin, d.id, d.nonce), r.sig))) { d.state = "closed"; close(ws, 4401, "bad signature"); return; }
    asked.delete(ws);
    let who: { account: string } | null = null, unsure = false;
    try { who = await o.admit({ role: "client", token: typeof r.token === "string" ? r.token.slice(0, 4096) : undefined, id: d.id, ip: d.ip }); } catch { unsure = true; }
    if (d.state !== "checking") return; // (the socket closed, or ran out of time, while admission was asked)
    const no = (code: number, why: string) => { d.state = "closed"; close(ws, code, why); };
    if (unsure) return no(4408, UNSURE);
    if (!who || typeof who.account !== "string") return no(4403, "not admitted: sign in");
    const h = hosts.get(d.id);
    if (!h) return no(4404, "host not connected");
    const set = pipesOf.get(d.id) ?? new Set<string>();
    if (set.size >= L.pipesPerId) return no(4429, "too many pipes");
    if (!take(d.id)) return no(4430, "pipes opened too fast: try again shortly");
    clearTimeout(d.timer);
    const pipe = randomBytes(16).toString("base64url");
    const now = Date.now();
    const p: Pipe = { pipe, id: d.id, account: h.account, let: [{ key: keyOf(r.token), account: who.account }, { key: h.key, account: h.account }], client: ws, openedAt: now, last: now, up: 0, down: 0, held: d.pre, heldBytes: d.preBytes, reads: { client: r.reads === 1, host: false }, flow: { up: { read: 0 }, down: { read: 0 } } };
    d.pre = []; d.preBytes = 0;
    p.timer = setTimeout(() => { if (!p.host) endPipe(p, 4408, "the host didn't answer"); }, L.acceptMs);
    set.add(pipe); pipesOf.set(d.id, set); pipes.set(pipe, p); d.p = p; d.state = "open";
    h.ws.send(JSON.stringify({ t: "open", pipe }));
  }

  const server: Server = Bun.serve<Data, never>({
    hostname: o.hostname ?? "127.0.0.1",
    port: o.port ?? 41970,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === "/" && req.method === "GET") return new Response("sb-relay\n");
      const ip = (o.ipHeader ? req.headers.get(o.ipHeader)?.split(",")[0].trim() : srv.requestIP(req)?.address) || "?";
      let data: Data | null = null;
      const want = url.searchParams.get("host");
      if (want !== null && !ID_RE.test(want)) return new Response("not found", { status: 404 });
      if (url.pathname === "/v1/host") data = { kind: "host", ip, n: ++lines, nonce: randomBytes(24).toString("base64url"), state: "new", ...(want ? { want } : {}) };
      else if (url.pathname === "/v1/accept" && PIPE_RE.test(url.searchParams.get("pipe") ?? "")) data = { kind: "accept", ip, pipe: url.searchParams.get("pipe")!, ...(want ? { want } : {}) };
      else if (url.pathname === "/v1/connect" && ID_RE.test(url.searchParams.get("host") ?? "")) data = { kind: "connect", ip, id: url.searchParams.get("host")!, state: "new", pre: [], preBytes: 0 };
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
      backpressureLimit: L.bufferedBytes + 4 * L.maxFrame,
      open(ws) {
        const d = ws.data;
        if (d.kind === "host") {
          d.timer = setTimeout(() => { if (d.state === "new" || d.state === "checking") { d.state = "closed"; close(ws, 4408, "too slow to register"); } }, L.registerMs);
          ws.send(JSON.stringify({ t: "challenge", nonce: d.nonce, origin }));
          return;
        }
        if (d.kind === "accept") { d.timer = setTimeout(() => { if (!d.p) close(ws, 4408, "too slow to accept"); }, L.registerMs); return; }
        d.timer = setTimeout(() => { if (d.state === "new" || d.state === "checking") { d.state = "closed"; close(ws, 4408, "too slow to connect"); } }, L.registerMs);
      },
      message(ws, raw) {
        const d = ws.data;
        const m = typeof raw === "string" ? raw : new Uint8Array(raw);
        if (d.kind === "host") {
          // (one registration per socket; after it, only that it's still there)
          if (d.state === "registered") { const a = json(m), h = hosts.get(d.id!); if (a?.t === "here" && typeof a.q === "string" && h?.ws === ws) h.asks.get(a.q)?.(true); return; }
          if (d.state !== "new") return;
          d.state = "checking";
          void register(ws, d, m);
          return;
        }
        if (d.kind === "accept") {
          if (d.p) { if (!d.p.done && !proved(d.p, ws, m) && !d.p.rest) forward(d.p, d.p.client, m, false); return; }
          accept(ws, d, m);
          return;
        }
        // (before the signature it was asked for: held, but only a little)
        const unsigned = d.state === "new" && d.nonce !== undefined && typeof m !== "string";
        if (d.state === "new" && !unsigned) { d.state = "checking"; void connect(ws, d, m); return; }
        if (d.state === "checking" || unsigned) {
          // (what a client sends while it's admitted: held, within the same heldBytes)
          d.preBytes += size(m);
          if (d.preBytes > (unsigned ? Math.min(UNSIGNED_BYTES, L.heldBytes) : L.heldBytes) || (unsigned && d.pre.length >= UNSIGNED_FRAMES)) { d.state = "closed"; close(ws, 4413, "too much before the host answered"); return; }
          d.pre.push(typeof m === "string" ? m : Uint8Array.from(m));
          return;
        }
        const p = d.p;
        if (!p || p.done || proved(p, ws, m) || p.rest) return;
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
        if (d.kind === "connect") { d.state = "closed"; letGo(ws); }
        if (d.kind === "host") {
          d.state = "closed";
          const h = d.id ? hosts.get(d.id) : undefined;
          if (h?.ws === ws) { hosts.delete(d.id!); log(`host ${d.id} gone`); for (const end of [...h.asks.values()]) end(false); }
          return;
        }
        if (d.p) left(d.p, ws, code, String(reason ?? "").slice(0, 120));
      },
      drain(ws) { const d = ws.data; if (d.kind !== "host" && d.p) rested(d.p); },
    },
  });

  return {
    origin,
    port: server.port as number,
    url: `ws://${o.hostname ?? "127.0.0.1"}:${server.port}`,
    /** what the relay holds now: counts only (waiting: the bytes that wait for a reader; early: those sent before a signature) */
    stats: () => ({ early: [...asked].reduce((t, w) => t + (w.data as { preBytes: number }).preBytes, 0), hosts: hosts.size, pipes: pipes.size, conns, waiting: [...pipes.values()].reduce((t, p) => t + waiting(p), 0) }),
    has: (id: string) => hosts.has(id),
    stop() { clearInterval(sweep); server.stop(true); },
  };
}
export type Relay = ReturnType<typeof startRelay>;
