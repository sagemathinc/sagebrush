// UNREVIEWED (tech debt, tracked in #3404): shipped behind its API for the agent host's M0.5 (William, Dec 1 2026: no
// Python on the host; unreviewed code is fine while tracked), for a SEC pass after M1.
//
// `sagebrush --gateway-stdio [--dir DIR]`: the local gateway (src/local-gateway.ts) for ONE page whose transport is
// this process's stdin and stdout, instead of the paired WebSocket of `sagebrush notebook --pair`.  The agent host
// (sagebrush-agent's host-local kernel provider) spawns it per kernel stream: the host's channel has already
// authenticated the person (its Noise session, the host-scope grant), so there is no pairing code or remembered
// session here, as on the cloud relay (engine/py/python/sagebrush/remote/relay.py, "via relay").  Everything after the
// hello is the gateway's, unchanged: DPoP on every request, bound to this process's token and the page's key, the
// fence, the bounds, one binding on the session Worker (all four kernel modes: sage, python, magma, matlab).
//
// Framing: one JSON message per line, both ways, each line at most PAIR_LIMITS.frame bytes in (longer: the process
// ends with close 1009).  The messages are notebook-pair.ts's:
//   in:  the hello {jsonrpc: "2.0", id, method: "hello", params: {protocol: 1, purpose: "kernel", jwk, jkt}}, first;
//        then gateway frames {id: "t<n>", rpc, ref, auth, dpop, accept, body?}, {cancel: "t<n>"}, and {unpair: true}
//   out: the hello's answer {jsonrpc, id, result: {protocol: 1, purpose: "kernel", via: "stdio", token, nonce,
//        limits: {frame}}} or its error; the gateway's answers, chunks and control frames; and last, once,
//        {close: code, reason} before the process exits (1000 for stdin's end or an unpair)
// Output goes through a gate as the socket's does: an answer that would put more than PAIR_LIMITS.outData bytes in
// stdout's buffer closes the transport (1013, "the page isn't reading its answers").
import { LocalGateway } from "./local-gateway";
import { PAIR_LIMITS, pageKeyError, strictJson } from "./notebook-pair";
import { randomBytes } from "crypto";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Out = { write(s: string): void; writableLength: number };

/** The one transport, shaped as the gateway's Conn (closed, token, jkt, sendText, fits, close). */
export class StdioConn {
  closed = false;
  paired = false;
  token: string | null = null;
  jkt: string | null = null;
  constructor(private readonly out: Out, private readonly onClose: (code: number) => void, readonly caps = { data: PAIR_LIMITS.outData, total: PAIR_LIMITS.outTotal }) {}
  private write(line: string, kind: "data" | "control") {
    if (this.closed) return false;
    const n = Buffer.byteLength(line) + 1;
    if (this.out.writableLength + n <= (kind === "data" ? this.caps.data : this.caps.total)) {
      this.out.write(line + "\n");
      return true;
    }
    if (kind === "data") this.close(1013, "the page isn't reading its answers");
    else this.end(1013);
    return false;
  }
  fits(n: number, kind: "data" | "control") {
    return !this.closed && this.out.writableLength + n + 1 <= (kind === "data" ? this.caps.data : this.caps.total);
  }
  sendText(text: string, kind: "data" | "control") {
    return this.write(text, kind);
  }
  send(obj: unknown) {
    this.write(JSON.stringify(obj), "data");
  }
  close(code: number, reason = "") {
    if (this.closed) return;
    this.write(JSON.stringify({ close: code, reason: reason.slice(0, 120) }), "control");
    this.end(code);
  }
  private end(code: number) {
    if (this.closed) return;
    this.closed = true;
    this.onClose(code);
  }
}

/** The gateway's view of its server: the timers and the paired conn (none until the hello). */
export class StdioServer {
  pairedConn: StdioConn | null = null;
  stats = { thumbprints: 0 };
  timers = {
    now: () => Date.now(),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (h: any) => clearTimeout(h),
  };
  readonly gateway: LocalGateway;
  private helloTimer: any;
  constructor(readonly conn: StdioConn, opts: { dir?: string; port?: any } = {}, private readonly err: (s: string) => void = (s) => process.stderr.write(s)) {
    this.gateway = new LocalGateway(this as any, { dir: opts.dir, port: opts.port });
    this.helloTimer = this.timers.setTimeout(() => { if (!conn.paired) conn.close(1008, "no hello in time"); }, PAIR_LIMITS.helloMs);
  }

  private refuse(id: unknown, kind: "refused" | "protocol", message: string) {
    this.conn.send({ jsonrpc: "2.0", id: typeof id === "string" ? id : null, error: { code: -32000, message, data: { code: kind, message } } });
    this.conn.close(kind === "refused" ? 1008 : 1002, message);
  }

  /** One line from stdin. */
  line(text: string) {
    if (this.conn.closed) return;
    if (Buffer.byteLength(text) > PAIR_LIMITS.frame) return this.conn.close(1009, "message too big");
    let msg: any;
    try { msg = strictJson(text); } catch { return this.conn.close(1007, "malformed JSON"); }
    if (!this.conn.paired) return this.hello(msg);
    const plain = msg && typeof msg === "object" && !Array.isArray(msg);
    if (plain && msg.unpair === true && Object.keys(msg).length === 1) {
      this.gateway.shutdown();
      return this.conn.close(1000, "unpaired");
    }
    if (plain && Object.keys(msg).length === 1 && "cancel" in msg) return this.gateway.cancel(this.conn as any, msg.cancel);
    if (plain && "id" in msg) return this.gateway.frame(this.conn as any, msg);
    return this.conn.close(1002, "not a message of this protocol");
  }

  private hello(msg: any) {
    const ok = msg && typeof msg === "object" && !Array.isArray(msg) && msg.jsonrpc === "2.0" && typeof msg.id === "string" && msg.method === "hello" && msg.params && typeof msg.params === "object" && !Array.isArray(msg.params);
    if (!ok) return this.refuse(msg?.id, "protocol", "the first message must be the hello");
    const p = msg.params;
    if (p.protocol !== 1) return this.refuse(msg.id, "protocol", "protocol 1 only");
    // (the transport is the trust: the host authenticated the person, so a code or a session here is refused, as on
    // the relay; a page key is still required, and binds every request's DPoP proof)
    if ("code" in p || "session" in p) return this.refuse(msg.id, "refused", "a code or session hello on the host's channel");
    if (p.purpose !== "kernel") return this.refuse(msg.id, "refused", "this is a kernel's channel (purpose \"kernel\")");
    const bad = pageKeyError(p, this.stats);
    if (bad) return this.refuse(msg.id, "refused", bad);
    this.timers.clearTimeout(this.helloTimer);
    const c = this.conn;
    c.paired = true;
    c.jkt = p.jkt;
    c.token = b64url(randomBytes(32)); // (this process's and this key's; never written anywhere)
    this.pairedConn = c;
    this.gateway.socketPaired(c as any);
    this.err("A page is paired (stdio).\n");
    c.send({ jsonrpc: "2.0", id: msg.id, result: { protocol: 1, purpose: "kernel", via: "stdio", token: c.token, nonce: this.gateway.currentNonce(), limits: { frame: PAIR_LIMITS.frame } } });
  }

  /** stdin ended (or the transport closed): the binding fenced and the Worker ended. */
  stop() {
    this.timers.clearTimeout(this.helloTimer);
    if (this.pairedConn) this.gateway.socketLost(this.pairedConn as any);
    this.pairedConn = null;
    this.gateway.shutdown();
  }
}

/** `sagebrush --gateway-stdio [--dir DIR]`: runs until stdin ends or the transport closes; exit 0, or 1 for a close
 * other than 1000. */
export async function runGatewayStdio(args: string[]): Promise<number> {
  let dir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dir" && args[i + 1]) dir = args[++i];
    else throw new Error(`sagebrush --gateway-stdio: unknown argument ${args[i]}`);
  }
  let closedWith: number | null = null;
  let finished: () => void = () => {};
  const done = new Promise<void>((r) => (finished = r));
  const conn = new StdioConn(process.stdout, (code) => { closedWith = code; finished(); });
  const server = new StdioServer(conn, { dir });
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.length) server.line(line);
    }
    // (a line still unterminated past the frame bound is refused now, not buffered without end)
    if (Buffer.byteLength(buf) > PAIR_LIMITS.frame) conn.close(1009, "message too big");
  });
  process.stdin.on("end", () => conn.close(1000, "stdin ended"));
  await done;
  server.stop();
  process.stdin.pause();
  return closedWith === 1000 ? 0 : 1;
}
