// ci: web-browser/board-unit.1 order=54 runner=bun
// stream-tunnel.js, the page's kernel tunnel to a host over its agent channel, against a fake stream playing the host
// and `sagebrush --gateway-fd` behind it:
// - the hello: protocol 1, purpose "kernel", the page's public key (never its private part), and nothing else (no
//   via, no pairing code, no session); sent at once on an open stream, or on its open;
// - the answer must be the gateway's stream answer (via "fd", a token, a nonce, a frame limit) or the pairing fails
//   (protocol); a refusal is the gateway's own message; a close or no answer in time fails it (closed, timeout), and
//   any failure closes the stream;
// - pair-tunnel's own tunnel behind it, unchanged: a request and its answer through the real RemoteClient, the
//   gateway's frame limit, a malformed frame closing the stream (4002), the stream's close ending it;
// - zero network besides the stream.
//   bun web/notebook/test-stream-tunnel.mjs
import { RemoteClient, NotSentError } from "./remote-client.js";
import { streamTunnel, streamAnswerProblem, STREAM_TUNNEL, SYNTHETIC_BASE } from "./stream-tunnel.js";
import { PairError, Tunnel } from "./pair-tunnel.js";

setTimeout(() => { console.log("FAIL the tests did not finish within 60 s"); process.exit(1); }, 60_000).unref?.();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms = 3000) => Promise.race([p.then((v) => ({ v }), (e) => ({ e })), new Promise((r) => setTimeout(() => r({ timeout: true }), ms))]);

// ---- zero network: every other way out is a spy
const spied = { fetch: 0, xhr: 0, ws: 0 };
globalThis.fetch = () => { spied.fetch++; return Promise.reject(new Error("no network")); };
globalThis.XMLHttpRequest = class { constructor() { spied.xhr++; } };
globalThis.WebSocket = class { constructor() { spied.ws++; throw new Error("no network"); } };

class FakeStream {
  constructor(readyState = 1) { this.readyState = readyState; this.raw = []; this.closedWith = null; }
  open() { this.readyState = 1; this.onopen?.({}); }
  send(t) { if (this.readyState !== 1) throw new Error("not open"); this.raw.push(t); }
  close(code, reason) { if (this.readyState === 3) return; this.closedWith = code; this.closedFor = reason; this.readyState = 3; queueMicrotask(() => this.onclose?.({ code })); }
  end(code, reason) { this.readyState = 3; this.onclose?.({ code, reason }); }
  deliver(m) { this.onmessage?.({ data: typeof m === "string" ? m : JSON.stringify(m) }); }
  sent() { return this.raw.map((t) => JSON.parse(t)); }
  requests() { return this.sent().filter((f) => f.rpc); }
}
// (the hello's deadline: the test fires it)
class Timers {
  constructor() { this.fns = new Map(); this.n = 0; }
  setTimeout(f, ms) { this.n++; this.fns.set(this.n, { f, ms }); return this.n; }
  clearTimeout(h) { this.fns.delete(h); }
  fire() { for (const { f } of [...this.fns.values()]) f(); }
  get live() { return this.fns.size; }
}

const KEY = { jwk: { kty: "EC", crv: "P-256", x: "X".repeat(43), y: "Y".repeat(43), d: "secret-never-sent" }, jkt: "J".repeat(43) };
const RESULT = { protocol: 1, purpose: "kernel", via: "fd", token: "T".repeat(43), nonce: "n1", limits: { frame: 4 * 1024 * 1024 } };

/** Pair on a stream: the hello goes, `answer` comes back (a result, or a whole message). */
async function open({ answer = RESULT, state = 1, timers = new Timers() } = {}) {
  const closes = [];
  const s = new FakeStream(state);
  const p = within(streamTunnel({ socket: s, ...KEY, timers, onClose: (w) => closes.push(w) }));
  if (state === 0) s.open();
  const hello = s.sent().find((m) => m.method === "hello");
  if (answer !== null) s.deliver(answer && typeof answer === "object" && !("error" in answer) && !("result" in answer) ? { jsonrpc: "2.0", id: hello?.id, result: answer } : answer);
  return { r: await p, s, timers, closes, hello };
}

// ================= the hello
{
  const { r, s, hello } = await open();
  const p = hello?.params ?? {};
  check(hello?.jsonrpc === "2.0" && hello?.id === "h1" && JSON.stringify(Object.keys(p)) === JSON.stringify(["protocol", "purpose", "jwk", "jkt"])
    && p.protocol === 1 && p.purpose === "kernel", `the hello: protocol 1, purpose kernel, the key; no via, code or session (${JSON.stringify(Object.keys(p))})`);
  check(JSON.stringify(Object.keys(p.jwk ?? {})) === JSON.stringify(["kty", "crv", "x", "y"]) && !s.raw.join("").includes("secret-never-sent") && p.jkt === KEY.jkt,
    "only the public key goes (kty, crv, x, y and its thumbprint), never d");
  check(r.v instanceof Tunnel && s.raw.length === 1 && s.closedWith === null, "a stream answer pairs: a Tunnel, the stream open, only the hello sent");
  check(r.v?.frameMax === RESULT.limits.frame && r.v?.token === RESULT.token && r.v?.nonce === RESULT.nonce, "the tunnel takes the gateway's token, nonce and frame limit");
}
{
  // (a stream still opening: the hello goes on its open, not before)
  const s = new FakeStream(0);
  const p = within(streamTunnel({ socket: s, ...KEY, timers: new Timers() }));
  check(s.raw.length === 0, "an opening stream: nothing sent before it opens");
  s.open();
  check(s.sent()[0]?.method === "hello", "…the hello on its open");
  s.deliver({ jsonrpc: "2.0", id: "h1", result: RESULT });
  check((await p).v instanceof Tunnel, "…and it pairs");
}

// ================= the answer: the gateway's stream answer, or the pairing fails and the stream closes
{
  const bad = [
    ["the relay's answer (via relay)", { ...RESULT, via: "relay" }],
    ["a loopback pairing's answer (no via)", (({ via, ...x }) => x)(RESULT)],
    ["another purpose", { ...RESULT, purpose: "terminal" }],
    ["another protocol", { ...RESULT, protocol: 2 }],
    ["a short token", { ...RESULT, token: "T".repeat(42) }],
    ["a token with another alphabet", { ...RESULT, token: "+".repeat(43) }],
    ["no nonce", { ...RESULT, nonce: "" }],
    ["a nonce too long", { ...RESULT, nonce: "n".repeat(257) }],
    ["no frame limit", { ...RESULT, limits: {} }],
    ["a frame limit of 0", { ...RESULT, limits: { frame: 0 } }],
    ["a fractional frame limit", { ...RESULT, limits: { frame: 1.5 } }],
    ["another id", { jsonrpc: "2.0", id: "h2", result: RESULT }],
    ["no JSON-RPC version", { id: "h1", result: RESULT }],
    ["JSON-RPC 1.0", { jsonrpc: "1.0", id: "h1", result: RESULT }],
    ["a result and an error both", { jsonrpc: "2.0", id: "h1", result: RESULT, error: { code: -32000, message: "no" } }],
    ["neither a result nor an error", { jsonrpc: "2.0", id: "h1" }],
    ["an array", [{ jsonrpc: "2.0", id: "h1", result: RESULT }]],
    ["not JSON", "{not json"],
    ["a binary frame", null],
  ];
  const out = [];
  for (const [what, answer] of bad) {
    if (answer === null) {
      const s = new FakeStream();
      const p = within(streamTunnel({ socket: s, ...KEY, timers: new Timers() }));
      s.onmessage?.({ data: new Uint8Array([1]) });
      const o = await p;
      out.push([what, o.e instanceof PairError && o.e.kind === "protocol" && s.closedWith === 1000]);
      continue;
    }
    const { r, s } = await open({ answer });
    out.push([what, r.e instanceof PairError && r.e.kind === "protocol" && s.closedWith === 1000]);
  }
  check(out.every(([, ok]) => ok), `anything but the gateway's stream answer fails the pairing (protocol) and closes the stream: ${out.filter(([, ok]) => !ok).map(([w]) => w).join(", ") || "all"}`);
  const big = await open({ answer: JSON.stringify({ jsonrpc: "2.0", id: "h1", result: { ...RESULT, pad: "x".repeat(STREAM_TUNNEL.answerMax) } }) });
  check(big.r.e instanceof PairError && big.r.e.kind === "protocol", "an answer over its limit isn't read");
  check(streamAnswerProblem({ jsonrpc: "2.0", id: "h1", result: RESULT }) === null && streamAnswerProblem({ jsonrpc: "2.0", id: "h1", result: { ...RESULT, via: "relay" } }) !== null
    && streamAnswerProblem({ id: "h1", result: RESULT }) !== null, "streamAnswerProblem: the stream answer in a JSON-RPC 2.0 response, and only it");
}
{
  // (a refusal: the gateway's own words, kind refused; a protocol error: kind protocol)
  const { r, s } = await open({ answer: { jsonrpc: "2.0", id: "h1", error: { code: -32000, message: "this is a kernel's channel (purpose \"kernel\")" } } });
  check(r.e instanceof PairError && r.e.kind === "refused" && /kernel's channel/.test(r.e.message) && s.closedWith === 1000, `a refusal is the gateway's own message (${r.e?.message})`);
  const p2 = await open({ answer: { jsonrpc: "2.0", id: "h1", error: { code: -32600, message: "bad hello", data: { code: "protocol" } } } });
  check(p2.r.e?.kind === "protocol", "a protocol error is kind protocol");
  // (a refusal is read only from a whole JSON-RPC 2.0 error response: else the answer is malformed, not a refusal)
  const bad = [
    ["no version", { id: "h1", error: { code: -32000, message: "no" } }],
    ["version 1.0", { jsonrpc: "1.0", id: "h1", error: { code: -32000, message: "no" } }],
    ["with a result too", { jsonrpc: "2.0", id: "h1", result: RESULT, error: { code: -32000, message: "no" } }],
    ["an error without a message", { jsonrpc: "2.0", id: "h1", error: { code: -32000 } }],
    ["an error that isn't an object", { jsonrpc: "2.0", id: "h1", error: "no" }],
  ];
  const out = [];
  for (const [what, answer] of bad) { const { r, s } = await open({ answer }); out.push([what, r.e instanceof PairError && r.e.kind === "protocol" && s.closedWith === 1000]); }
  check(out.every(([, ok]) => ok), `a refusal outside a JSON-RPC 2.0 error response is malformed (protocol), not a refusal: ${out.filter(([, ok]) => !ok).map(([w]) => w).join(", ") || "all"}`);
}
{
  // (the stream closes before an answer: closed, with the host's code and reason)
  const s = new FakeStream();
  const p = within(streamTunnel({ socket: s, ...KEY, timers: new Timers() }));
  s.end(1011, "the stream broke");
  const o = await p;
  check(o.e instanceof PairError && o.e.kind === "closed" && o.e.sent === true && /1011: the stream broke/.test(o.e.message), `closed before an answer: closed, the code and reason said (${o.e?.message})`);
  // (no answer in time: timeout, and the stream is closed)
  const timers = new Timers();
  const s2 = new FakeStream();
  const p2 = within(streamTunnel({ socket: s2, ...KEY, timers }));
  check(timers.live === 1 && [...timers.fns.values()][0].ms === STREAM_TUNNEL.helloMs, "one deadline, of helloMs");
  timers.fire();
  const o2 = await p2;
  check(o2.e instanceof PairError && o2.e.kind === "timeout" && s2.closedWith === 1000, "no answer in time: timeout, the stream closed");
  // (paired: the deadline is cleared)
  const ok = await open();
  check(ok.r.v instanceof Tunnel && ok.timers.live === 0, "paired: no deadline left");
  // (a stream already closed, or none: refused, nothing sent)
  const s3 = new FakeStream(3);
  const o3 = await within(streamTunnel({ socket: s3, ...KEY, timers: new Timers() }));
  check(o3.e instanceof PairError && o3.e.kind === "closed" && o3.e.sent === false && s3.raw.length === 0, "a closed stream: closed, nothing sent");
  const o4 = await within(streamTunnel({ socket: null, ...KEY, timers: new Timers() }));
  check(o4.e instanceof PairError && o4.e.kind === "config", "no stream: config");
}

// ================= pair-tunnel's tunnel behind it
{
  const { r, s, closes } = await open();
  const t = r.v;
  const client = await RemoteClient.create({ base: SYNTHETIC_BASE, token: () => t.tokenSource(), fetch: t.fetch });
  client.nonce = t.nonce;
  const p = within(client.request("POST", "/bindings", { notebook: "nb", client_id: "c1" }));
  const end = Date.now() + 3000;
  while (s.requests().length < 1 && Date.now() < end) await tick(1);
  const req = s.requests()[0];
  check(req?.rpc === "g.bind" && req.id === "t1" && typeof req.dpop === "string" && req.auth === `DPoP ${RESULT.token}`, "a request goes as pair-tunnel's frame (rpc, id, DPoP)");
  s.deliver({ id: "t1", status: 200, headers: { "content-type": "application/json", "dpop-nonce": "n2" }, body: JSON.stringify({ binding: "b1", epoch: 1 }) });
  const a = await p;
  check(a.v?.binding === "b1" && !t.closed, `its answer reaches the client (${JSON.stringify(a.v ?? a.e?.message)})`);
  // (a relay control is no part of this leg: it is a malformed frame here, and closes the stream)
  s.deliver('{"relay":"pong"}');
  await tick();
  check(t.closed && s.closedWith === 4002 && closes.length === 1, "a relay control isn't this leg's: a malformed frame, the stream closed (4002), onClose once");
}
{
  // (a request over the gateway's frame limit is refused unsent)
  const { r, s } = await open({ answer: { ...RESULT, limits: { frame: 2048 } } });
  const t = r.v;
  const client = await RemoteClient.create({ base: SYNTHETIC_BASE, token: () => t.tokenSource(), fetch: t.fetch });
  client.nonce = t.nonce;
  const big = await within(client.request("POST", "/bindings/b1/runs", { code: "x".repeat(4096), epoch: 1 }));
  check(big.e instanceof NotSentError && s.requests().length === 0, `a request over the gateway's frame limit: NotSent, nothing sent (${big.e?.name})`);
}
{
  // (the stream's end is the tunnel's: 1000 done, anything else dropped)
  const a = await open();
  a.s.end(1000, "done");
  await tick();
  check(a.r.v.closed && /closed the connection/.test(a.closes[0] ?? ""), `the stream's close 1000 ends the tunnel as done (${a.closes[0]})`);
  const b = await open();
  b.s.end(1011, "error");
  await tick();
  check(b.r.v.closed && /dropped/.test(b.closes[0] ?? ""), `any other close ends it as dropped (${b.closes[0]})`);
}

// ================= no key: refused before anything is sent
{
  const s = new FakeStream();
  const o = await within(streamTunnel({ socket: s, jwk: undefined, jkt: KEY.jkt, timers: new Timers() }));
  check(o.e instanceof PairError && o.e.kind === "config" && o.e.sent === false && s.raw.length === 0, `no key: config, nothing sent (${o.e?.name}: ${o.e?.message})`);
}

// ================= hostStarter (remote-ui.js): a notebook's kernel on one of your hosts, over its kernel stream
{
  const { hostStarter, RELAYED } = await import("./remote-ui.js");
  const json = (id, status, body) => ({ id, status, headers: { "content-type": "application/json", "dpop-nonce": "n2" }, body: JSON.stringify(body) });
  // (a host's kernel stream: opening, then the gateway's answer to the hello, and a bind; it may refuse a hello)
  const streams = [], targets = [];
  let refuseNext = false, failOpen = false;
  class H extends FakeStream {
    constructor() { super(0); streams.push(this); setTimeout(() => this.open(), 1); }
    send(t) {
      super.send(t);
      const m = JSON.parse(t);
      if (m.method === "hello") {
        if (refuseNext) { refuseNext = false; this.deliver({ jsonrpc: "2.0", id: "h1", error: { code: -32000, message: "this host isn't serving notebooks" } }); }
        else this.deliver({ jsonrpc: "2.0", id: "h1", result: RESULT });
      } else if (m.rpc === "g.bind") {
        // (a stream that named a session binds as its observer, as the shared gateway answers)
        const body = this.shared
          ? { binding: "b1", role: "observer", self: { actor: "person", page: 3 }, driver: null, epoch: 1, incarnation: 1, state: "ready" }
          : { binding: "b1", epoch: 1, incarnation: 1, state: "ready" };
        queueMicrotask(() => this.deliver(json(m.id, 200, body)));
      }
    }
  }
  const metas = []; // (each open's arguments after the target: [] for a private kernel, [meta] for a session)
  const openKernelSocket = async (target, ...rest) => {
    targets.push(target.remoteId);
    metas.push(rest);
    if (failOpen) throw new Error("no way in to this host");
    const h = new H();
    h.shared = rest.length > 0;
    return h;
  };
  const statuses = [], lost = [];
  const start = hostStarter({ openKernelSocket });
  const r = await start({ notebook: "nb", answer: { remoteId: "h-1", name: "lab box" }, onStatus: (t) => statuses.push(t), onLost: (w) => lost.push(w) });
  const hello = streams[0]?.sent().find((m) => m.method === "hello");
  check(r.kernel.ready && r.failed === null && streams.length === 1 && targets[0] === "h-1", `the chosen host's kernel stream, paired and bound (${r.failed})`);
  check(hello && !("via" in hello.params) && hello.params.purpose === "kernel" && !("d" in hello.params.jwk), "the hello on it: the gateway's (no via), the page's public key only");
  check(statuses.includes("Remote: lab box · ready") && r.kernel.relayed === "lab box" && r.kernel.requireGate === true, "the status names the host; every run needs the page's gate");
  // (the stream ends: said, with no other page named (each stream is its own gateway session))
  streams[0].end(1006, "gone");
  await tick(10);
  check(lost.length === 1 && !lost[0].includes(RELAYED.maybeReplaced) && r.tunnel === null, `a lost stream is said, without the relay's "another tab" cause (${lost[0]})`);
  check(await r.retry() && streams.length === 2 && targets[1] === "h-1" && r.kernel.ready, "Retry opens the same host's kernel stream again and binds");
  r.close();
  check(streams[1].readyState === 3, "close() ends the stream");
  const rc = await start({ notebook: "nb" });
  check(rc.kernel.ready && targets.at(-1) === "h-1", "Reconnect opens the last host's stream");
  rc.close();
  // (the gateway's refusal: its own words, Retry offered)
  refuseNext = true;
  const r2 = await start({ notebook: "nb2", answer: { remoteId: "h-2", name: "gpu box" } });
  check(r2.failed === "this host isn't serving notebooks" && !r2.kernel.ready && !r2.noRetry, `a refusal: the gateway's own message, Retry offered (${r2.failed})`);
  check(await r2.retry() && r2.kernel.ready && targets.at(-1) === "h-2", "Retry after a refusal binds on that host");
  r2.close();
  // (no stream to the host: said, Retry offered, nothing paired)
  failOpen = true;
  const r3 = await start({ notebook: "nb3", answer: { remoteId: "h-3", name: "laptop" } });
  check(/couldn't open a kernel stream to your host: no way in to this host/.test(r3.failed ?? "") && !r3.noRetry && !r3.kernel.ready, `no stream: said, Retry offered (${r3.failed})`);
  failOpen = false;
  r3.close();
  check(metas.every((m) => m.length === 0), "a notebook the page doesn't share opens its stream with no meta (a private kernel)");

  // ================= a notebook the page shares: the stream names its session (design/shared-kernel-session.md §1)
  const { sessionKey, SESSION_KEY_RE } = await import("./kernel-session.js");
  const want = await sessionKey("notebooks/Analysis.ipynb");
  metas.length = 0;
  const s1 = await start({ notebook: "nb4", shared: { path: "/notebooks/./Analysis.ipynb", name: "  Analysis  " }, answer: { remoteId: "h-4", name: "lab box" } });
  const m1 = metas[0]?.[0];
  check(metas[0]?.length === 1 && m1?.session === want && SESSION_KEY_RE.test(m1.session) && m1.title === "Analysis" && Object.keys(m1).sort().join() === "session,title",
    `the stream's open meta: {session: the canonical path's key, title: the name, trimmed} (${JSON.stringify(m1)})`);
  check(s1.kernel.ready && s1.kernel.shared === true && s1.kernel.path === "/notebooks/./Analysis.ipynb" && s1.kernel.session?.self?.page === 3,
    `its kernel is the session's (shared mode, bound as an observer, its own page) (${s1.failed})`);
  check(await s1.retry() && metas.length === 1, "Retry while bound opens nothing again");
  streams.at(-1).end(1006, "gone");
  await tick(10);
  check(await s1.retry() && metas.length === 2 && metas[1][0]?.session === want, "a lost stream's Retry names the same session again");
  s1.close();
  // (no name: the title is the path's last segment, cut to 64 characters)
  const s2 = await start({ notebook: "nb5", shared: { path: "a/" + "x".repeat(80) + ".ipynb" }, answer: { remoteId: "h-4", name: "lab box" } });
  const m2 = metas.at(-1)[0];
  check([...m2.title].length === 64 && m2.title.startsWith("xxx") && m2.title.endsWith("…"), `no name: the file's name, cut to 64 (${m2.title.length})`);
  s2.close();
  // (a host refuses an empty title: a name of nothing printable falls back to the file's name, and with neither, none)
  const s4 = await start({ notebook: "nb7", shared: { path: "a/B.ipynb", name: " \u0001 " }, answer: { remoteId: "h-4", name: "lab box" } });
  check(metas.at(-1)[0]?.title === "B.ipynb", `an empty name: the file's name (${JSON.stringify(metas.at(-1)[0])})`);
  s4.close();
  // (the file's name is the canonical path's: a trailing `/` or `/.` is the same notebook, with the same title)
  for (const path of ["a/B.ipynb/", "a/B.ipynb/.", "./a//B.ipynb"]) {
    const sx = await start({ notebook: "nb7", shared: { path, name: "" }, answer: { remoteId: "h-4", name: "lab box" } });
    const mx = metas.at(-1)[0];
    check(mx?.title === "B.ipynb" && mx.session === (await sessionKey("a/B.ipynb")),
      `an empty name on ${JSON.stringify(path)}: the canonical file's name and key (${JSON.stringify(mx)})`);
    sx.close();
  }
  const s5 = await start({ notebook: "nb8", shared: { path: "a/\u0001", name: "" }, answer: { remoteId: "h-4", name: "lab box" } });
  const m5 = metas.at(-1)[0];
  check(m5 && SESSION_KEY_RE.test(m5.session) && !("title" in m5) && s5.kernel.shared === true, `nothing to title: the session alone, no empty title (${JSON.stringify(m5)})`);
  s5.close();
  // (a path with no canonical form: a private kernel, never a session nor a malformed key)
  for (const path of ["../x.ipynb", "", "x\uD800.ipynb"]) {
    const n = metas.length;
    const s3 = await start({ notebook: "nb6", shared: { path, name: "x" }, answer: { remoteId: "h-4", name: "lab box" } });
    check(metas.length === n + 1 && metas.at(-1).length === 0 && s3.kernel.ready && s3.kernel.shared === false, `no canonical path (${JSON.stringify(path)}): a private kernel, no meta`);
    s3.close();
  }
}

check(spied.fetch === 0 && spied.xhr === 0 && spied.ws === 0, `zero network besides the stream (fetch ${spied.fetch}, xhr ${spied.xhr}, other sockets ${spied.ws})`);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
