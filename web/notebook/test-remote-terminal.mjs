// ci: web-browser/board-unit.1 order=140 runner=bun
// remote-terminal.js, the page's side of a terminal on a paired runner (terminal addendum §T3-§T5; step T-3), against a
// fake relay leg playing the runner: the hello and the open's proof (remote, generation and body bound; a reattach is a
// fresh hello and proof); replay, out and live in order, acked only once the view has drawn them, counting from 0 at
// each open; input in frames of at most 16,384 bytes with at most 64 KiB un-inacked, the rest held in the page;
// exit as the last message; "elsewhere"; every protocol failure ending the page; and zero other network.
//   bun web/notebook/test-remote-terminal.mjs
import { RemoteTerminal, TERMINAL, openHtu, toB64, fromB64, terminalKey } from "./remote-terminal.js";

setTimeout(() => { console.log("FAIL the tests did not finish within 60 s"); process.exit(1); }, 60_000).unref?.();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const spied = { fetch: 0, xhr: 0 };
globalThis.fetch = () => { spied.fetch++; return Promise.reject(new Error("no network")); };
globalThis.XMLHttpRequest = class { constructor() { spied.xhr++; } };

class FakeLeg {
  static last = null;
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.handlers = { open: [], message: [], close: [], error: [] };
    this.closed = null;
    FakeLeg.last = this;
    setTimeout(() => this.fire("open", {}), 0);
  }
  addEventListener(k, f) { this.handlers[k].push(f); }
  fire(k, e) { for (const f of this.handlers[k]) f(e); }
  send(t) { this.sent.push(JSON.parse(t)); (this.texts ??= []).push(t); }
  close(code, why) { this.closed = { code, why }; }
  runner(obj) { this.fire("message", { data: JSON.stringify(obj) }); }
  raw(text) { this.fire("message", { data: text }); }
  of(t) { return this.sent.filter((m) => m.t === t); }
}

const key = { jwk: { kty: "EC", crv: "P-256", x: "x", y: "y" }, jkt: "J".repeat(43), proofs: [],
  async proof(htm, htu, token, nonce) { this.proofs.push({ htm, htu, token, nonce }); return "proof-" + this.proofs.length; } };

class View {
  constructor(defer = false) { this.defer = defer; this.drawn = []; this.pending = []; this.resets = 0; }
  write(bytes, done) { this.drawn.push(bytes); if (this.defer) this.pending.push(done); else done(); }
  flush(n = Infinity) { while (n-- > 0 && this.pending.length) this.pending.shift()(); }
  reset() { this.resets++; }
  text() { return new TextDecoder().decode(new Uint8Array(this.drawn.flatMap((b) => [...b]))); }
}

async function attached({ session, view = new View(), events = [] } = {}) {
  const t = new RemoteTerminal({ url: "wss://example.invalid/api/remote/v1/page?remote=R1&chan=terminal", remoteId: "R1", key,
    view, rows: 24, cols: 80, session, on: (e) => events.push(e), WebSocket: FakeLeg }).start();
  await tick();
  const leg = FakeLeg.last;
  leg.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "terminal", token: "TOK", nonce: "N1", gen: 7 } });
  await tick(20);
  return { t, leg, view, events };
}

// ================= the hello and the open's proof
{
  key.proofs.length = 0;
  const { t, leg, events } = await attached();
  const hello = leg.sent[0];
  check(hello.method === "hello" && hello.params.purpose === "terminal" && hello.params.jkt === key.jkt && hello.params.protocol === 1,
    "hello: protocol 1, purpose terminal, the page's key");
  const open = leg.of("open")[0];
  const body = '{"rows":24,"cols":80}';
  const want = await openHtu("R1", 7, body);
  check(open && open.body === body && open.auth === "DPoP TOK" && open.dpop === "proof-1", "open: the body, the token, the proof");
  check(key.proofs[0].htm === "POST" && key.proofs[0].htu === want && key.proofs[0].nonce === "N1" && key.proofs[0].token === "TOK",
    "the proof binds this remote, generation 7, the body's digest, the hello's nonce and token");
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  await tick();
  check(t.state === "attached" && t.session === "S".repeat(22) && events.some((e) => e.t === "opened"), "opened: attached, with the session id");
}

// ================= a reattach: a fresh hello and a fresh proof, the session in the body
{
  key.proofs.length = 0;
  const { leg } = await attached({ session: "Q".repeat(22) });
  const open = leg.of("open")[0];
  check(open.body === JSON.stringify({ session: "Q".repeat(22), rows: 24, cols: 80 }) && key.proofs.length === 1 && key.proofs[0].htu === await openHtu("R1", 7, open.body),
    "reattach: the session in the body, bound by its own proof");
}

// ================= output: replay, out, live; acks only once drawn, cumulative from 0
{
  const view = new View(true);
  const { leg } = await attached({ view });
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner({ t: "replay" });
  leg.runner({ t: "out", b: toB64(new TextEncoder().encode("\x1bcold ")) });
  leg.runner({ t: "out", b: toB64(new TextEncoder().encode("lines")) });
  leg.runner({ t: "live" });
  leg.runner({ t: "out", b: toB64(new Uint8Array([0, 255, 128, 10])) });
  await tick();
  check(view.resets === 1 && view.drawn.length === 3, "replay resets the view; three frames handed to it in order");
  check(leg.of("ack").length === 0, "no ack before the view has drawn anything");
  view.flush(1);
  check(JSON.stringify(leg.of("ack")) === JSON.stringify([{ t: "ack", upto: 6 }]), "the first frame drawn: ack upto 6 (the reset included)");
  view.flush();
  check(leg.of("ack").at(-1).upto === 6 + 5 + 4 && leg.of("ack").length === 3, "all drawn: cumulative acks, 15 in all");
  check([...view.drawn[2]].join(",") === "0,255,128,10", "bytes, not text: NUL and high bytes unchanged");
}

// ================= input credit: frames of at most 16 KiB, at most 64 KiB un-inacked, the rest held here
{
  const { t, leg } = await attached();
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  await tick();
  const paste = new Uint8Array(100_000).map((_, i) => i % 251);
  t.input(paste);
  const frames = leg.of("in").map((m) => fromB64(m.b));
  const sent = frames.reduce((n, b) => n + b.length, 0);
  check(frames.every((b) => b.length <= TERMINAL.inFrame) && sent === TERMINAL.inPending, `at most 64 KiB sent before an inack (${sent})`);
  // (the literals, the runner's IN_MAX and IN_PENDING: a frame of 16,385 bytes closes the page there)
  check(frames.every((b) => b.length <= 16_384) && frames[0].length === 16_384 && sent === 65_536, `frames of at most 16384 bytes, the first exactly 16384 (${frames[0].length})`);
  check(t.pendingInput() === 100_000 - TERMINAL.inPending, "the rest waits in the page");
  leg.runner({ t: "inack", upto: 16_384 });
  await tick();
  const sent2 = leg.of("in").map((m) => fromB64(m.b)).reduce((n, b) => n + b.length, 0);
  check(sent2 === TERMINAL.inPending + 16_384, "an inack of 16 KiB lets 16 KiB more go");
  leg.runner({ t: "inack", upto: sent2 });
  await tick();
  const all = new Uint8Array(leg.of("in").flatMap((m) => [...fromB64(m.b)]));
  check(all.length === 100_000 && all.every((v, i) => v === paste[i]), "the whole paste, in order, exactly");
  t.input("\x03");
  check(fromB64(leg.of("in").at(-1).b)[0] === 3, "Ctrl-C goes as its byte");
}
// (an inack going back ends the page)
{
  const { t, leg, events } = await attached();
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  await tick();
  t.input(new Uint8Array(100));
  leg.runner({ t: "inack", upto: 100 });
  leg.runner({ t: "inack", upto: 50 });
  await tick();
  check(leg.closed !== null && events.some((e) => e.t === "error" && e.reason === "a bad inack"), "an inack going back ends the page");
}

// ================= exit is last; anything after it ends the page
{
  const { t, leg, events } = await attached();
  leg.t = t;
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner({ t: "exit", code: 3, signal: null });
  await tick();
  check(events.some((e) => e.t === "exit" && e.code === 3), "exit reported with its code");
  FakeLeg.last.sent.length = 0;
  leg.t.input("x");
  check(leg.of("in").length === 0, "no input is sent after the exit");
  leg.runner({ t: "out", b: toB64(new Uint8Array([1])) });
  await tick();
  check(leg.closed !== null && events.some((e) => e.t === "error" && e.reason === "a message after the exit"), "an out frame after the exit ends the page");
}

// ================= protocol failures end the page
for (const [what, msg] of [
  ["an unknown type", { t: "wat" }],
  ["non-canonical base64", { t: "out", b: "eA" }],
  ["an out frame with another key", { t: "out", b: "eA==", x: 1 }],
  ["an inack past what was sent", { t: "inack", upto: 5 }],
  ["an opened when already attached", { t: "opened", session: "T".repeat(22), nonce: "N3" }],
]) {
  const { leg, events } = await attached();
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner(msg);
  await tick();
  check(leg.closed !== null && events.some((e) => e.t === "error" && e.error === "protocol"), `${what} ends the page`);
}

// ================= a refused hello, and "elsewhere"
{
  const events = [];
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key, view: new View(), rows: 24, cols: 80,
    on: (e) => events.push(e), WebSocket: FakeLeg }).start();
  await tick();
  FakeLeg.last.runner({ jsonrpc: "2.0", id: "t1", error: { code: -32000, message: "this page is paired for a kernel, not a terminal" } });
  await tick();
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.error === "hello"), "a refused hello ends the page, nothing opened");
  check(FakeLeg.last.of("open").length === 0, "no open after a refused hello");
}
{
  const view = new View(true);
  const { t, leg, events } = await attached({ view });
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner({ t: "out", b: toB64(new Uint8Array([65])) });
  leg.runner({ t: "error", error: "elsewhere" });
  await tick();
  view.flush();
  t.input("x");
  check(events.some((e) => e.t === "elsewhere") && leg.of("ack").length === 0 && leg.of("in").length === 0,
    "elsewhere: no more acks or input from this page");
}

// (a hello answered for another purpose: refused, nothing opened)
{
  const events = [];
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key, view: new View(), rows: 24, cols: 80,
    on: (e) => events.push(e), WebSocket: FakeLeg }).start();
  await tick();
  FakeLeg.last.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "kernel", token: "TOK", nonce: "N1", gen: 7 } });
  await tick(20);
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.error === "hello") && FakeLeg.last.of("open").length === 0, "a hello answered for a kernel ends the page, nothing opened");
}
// (anything from the runner before the open was sent, while its proof is still being made: an opened, an out frame)
for (const msg of [{ t: "opened", session: "S".repeat(22), nonce: "N2" }, { t: "out", b: toB64(new Uint8Array([65])) }]) {
  const events = [];
  const view = new View();
  const slowKey = { ...key, proof: () => new Promise((r) => setTimeout(() => r("late-proof"), 50)) };
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key: slowKey, view, rows: 24, cols: 80,
    on: (e) => events.push(e), WebSocket: FakeLeg }).start();
  await tick();
  const leg = FakeLeg.last;
  leg.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "terminal", token: "TOK", nonce: "N1", gen: 7 } });
  await tick();
  leg.runner(msg);
  await tick(80);
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.error === "protocol") && leg.of("open").length === 0 && view.drawn.length === 0,
    `${msg.t === "out" ? "an out frame" : "an opened"} before the open (its proof still being made) ends the page, nothing drawn`);
}
// (a page handler that throws doesn't break the protocol)
{
  const view = new View();
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key, view, rows: 24, cols: 80,
    on: () => { throw new Error("the page's own bug"); }, WebSocket: FakeLeg }).start();
  await tick();
  const leg = FakeLeg.last;
  leg.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "terminal", token: "TOK", nonce: "N1", gen: 7 } });
  await tick(20);
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner({ t: "replay" });
  leg.runner({ t: "out", b: toB64(new Uint8Array([65, 66])) });
  leg.runner({ t: "live" });
  await tick();
  check(t.state === "attached" && leg.of("ack").at(-1)?.upto === 2 && leg.closed === null, "a handler that throws: the out, ack and live sequence goes on");
  // (and where it matters: a failure still closes the leg after its event, which throws)
  leg.runner({ t: "wat" });
  await tick();
  check(t.state === "ended" && leg.closed !== null, "a handler that throws on a protocol failure's event: the leg is still closed");
}
{
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key, view: new View(), rows: 24, cols: 80,
    on: () => { throw new Error("the page's own bug"); }, WebSocket: FakeLeg }).start();
  await tick();
  FakeLeg.last.runner({ jsonrpc: "2.0", id: "t1", error: { code: -32000, message: "no" } });
  await tick();
  check(t.state === "ended" && FakeLeg.last.closed !== null, "a handler that throws on a refused hello's event: the leg is still closed");
}
// (the page's key: non-extractable, as generated; its private half can't be exported)
{
  const calls = [];
  const real = globalThis.crypto.subtle;
  const spy = new Proxy(real, { get: (o, k) => (k === "generateKey" ? (...a) => { calls.push(a); return real.generateKey(...a); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
  const k = await terminalKey(spy);
  // (the same call again, here: what it makes is what terminalKey holds)
  const again = await real.generateKey(...calls[0]);
  let exported = true;
  try { await real.exportKey("jwk", again.privateKey); } catch { exported = false; }
  check(calls.length === 1 && calls[0][1] === false && calls[0][0].namedCurve === "P-256", "terminalKey: a P-256 pair generated with extractable false");
  check(!exported, "a pair made that way: its private key can't be exported");
  check(k.jwk && !("d" in k.jwk) && Object.keys(k.jwk).sort().join(",") === "crv,kty,x,y", "the JWK sent is the public key only");
}

// ================= the relay's controls on this leg (cloud relay.ts PAGE_OPS): receipts acked, pings, pongs
const R22 = "Rr0123456789abcdefgh_-";
class Timers {
  constructor() { this.fns = new Map(); this.next = 1; this.cleared = 0; }
  setInterval(f) { const id = this.next++; this.fns.set(id, f); return id; }
  clearInterval(id) { if (this.fns.delete(id)) this.cleared++; }
  fire() { for (const f of [...this.fns.values()]) f(); }
  get live() { return this.fns.size; }
}
async function relayLeg({ key: k = key, view = new View(), timers = new Timers(), events = [] } = {}) {
  const t = new RemoteTerminal({ url: "wss://x.invalid/p", remoteId: "R1", key: k, view, rows: 24, cols: 80, timers,
    on: (e) => events.push(e), WebSocket: FakeLeg }).start();
  const live0 = timers.live;
  await tick();
  const leg = FakeLeg.last;
  return { t, leg, view, timers, events, live0 };
}
const relayMsgs = (leg) => leg.sent.filter((m) => "relay" in m);
{
  const { t, leg, timers, events, live0 } = await relayLeg();
  check(live0 === 0 && timers.live === 1, "the ping timer starts at the leg's open, not before");
  leg.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "terminal", token: "TOK", nonce: "N1", gen: 7 } });
  await tick(20);
  leg.runner({ t: "opened", session: "S".repeat(22), nonce: "N2" });
  leg.runner({ t: "replay" });
  leg.runner({ t: "out", b: toB64(new Uint8Array([65])) });
  leg.raw(`{"relay":"receipt","r":"${R22}","upto":262400}`);
  leg.runner({ t: "out", b: toB64(new Uint8Array([66])) });
  await tick();
  const acks = relayMsgs(leg);
  check(JSON.stringify(acks) === JSON.stringify([{ relay: "ack", r: R22 }]) && JSON.stringify(leg.sent.at(-1)) === JSON.stringify({ t: "ack", upto: 2 }) && t.state === "attached",
    "a receipt is acked at once with {relay:ack, r}; the stream goes on");
  // (the ack's exact text: what the relay strict-parses)
  check(leg.texts.includes(`{"relay":"ack","r":"${R22}"}`), "the ack's exact serialization, as the relay strict-parses it");
  leg.raw(`{"relay":"receipt","r":"${R22.replace("R", "Q")}","upto":524800}`);
  await tick();
  check(relayMsgs(leg).length === 2 && t.state === "attached", "a later receipt (upto higher) is acked too");
  leg.raw(`{"relay":"receipt","r":"${R22.replace("R", "P")}","upto":524800}`);
  await tick();
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.reason === "a receipt out of order") && timers.live === 0,
    "a duplicate or out-of-order receipt (upto not above the last) ends the page; the timer is cleared");
}
{
  // (a receipt while the open's proof is still being made: acked, and the open still goes)
  const slowKey = { ...key, proof: () => new Promise((r) => setTimeout(() => r("late-proof"), 50)) };
  const { t, leg } = await relayLeg({ key: slowKey });
  leg.runner({ jsonrpc: "2.0", id: "t1", result: { protocol: 1, purpose: "terminal", token: "TOK", nonce: "N1", gen: 7 } });
  await tick();
  leg.raw(`{"relay":"receipt","r":"${R22}","upto":300}`);
  await tick(80);
  check(relayMsgs(leg).length === 1 && leg.of("open").length === 1 && t.state === "opening", "a receipt during the proof: acked, and the open still sent");
}
for (const [what, text] of [
  ["an extra key", `{"relay":"receipt","r":"${R22}","upto":1,"x":1}`],
  ["the keys in another order", `{"relay":"receipt","upto":1,"r":"${R22}"}`],
  ["an r of 21 characters", `{"relay":"receipt","r":"${R22.slice(1)}","upto":1}`],
  ["an r with another character", `{"relay":"receipt","r":"${R22.slice(1)}=","upto":1}`],
  ["a negative upto", `{"relay":"receipt","r":"${R22}","upto":-1}`],
  ["a fractional upto", `{"relay":"receipt","r":"${R22}","upto":1.5}`],
  ["whitespace (not the one serialization)", `{"relay":"receipt", "r":"${R22}","upto":1}`],
  ["a ping (an op the relay never sends a page)", `{"relay":"ping"}`],
  ["an unknown op", `{"relay":"wat"}`],
  ["not JSON", `{"relay":"receipt"`],
]) {
  const { t, leg, events, timers } = await relayLeg();
  leg.raw(text);
  await tick();
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.error === "protocol") && relayMsgs(leg).length === 0 && timers.live === 0,
    `a relay control with ${what} ends the page, unacked`);
  // (a negative upto is malformed, not merely out of order: the test review's N1 on #853)
  if (what === "a negative upto") check(events.some((e) => e.t === "error" && e.reason === "an unknown relay control"), "a negative upto is refused as malformed, not as out of order");
}
{
  // (pings: every pingMs; a pong resets the count; 2 unanswered and the leg is dead)
  const { t, leg, timers, events } = await relayLeg();
  timers.fire(); timers.fire();
  check(relayMsgs(leg).filter((m) => m.relay === "ping").length === 2 && t.state === "hello", "two pings sent, one per interval");
  leg.raw(`{"relay":"pong"}`);
  await tick();
  timers.fire(); timers.fire();
  check(t.state === "hello" && relayMsgs(leg).length === 4, "a pong resets the missed count: two more pings, still alive");
  timers.fire();
  check(t.state === "ended" && events.some((e) => e.t === "error" && e.error === "relay" && e.reason === "no pong") && events.some((e) => e.t === "closed" && e.code === 4002)
    && leg.closed?.code === 4002 && timers.live === 0, "2 pings unanswered: the page ends (no pong, 4002) and the timer is cleared");
  timers.fire();
  check(relayMsgs(leg).length === 4, "no ping after the end");
}
{
  // (every other close path clears the timer: the page's close, the socket's close, a protocol failure)
  const a = await relayLeg(); a.t.close();
  const b = await relayLeg(); b.leg.fire("close", { code: 1006, reason: "" });
  const c = await relayLeg(); c.leg.runner({ t: "wat" }); await tick();
  check([a, b, c].every((x) => x.timers.live === 0 && x.timers.cleared === 1), "the ping timer is cleared on close(), on the socket's close and on a failure");
}
{
  // (a probe: one ping now, outside the interval (the tab came back); a pong in time says alive, and its wait is cleared)
  class ProbeTimers extends Timers {
    constructor() { super(); this.waits = new Map(); this.waitsCleared = 0; }
    setTimeout(f, ms) { const id = this.next++; this.waits.set(id, { f, ms }); return id; }
    clearTimeout(id) { if (this.waits.delete(id)) this.waitsCleared++; }
    expire() { for (const [id, w] of [...this.waits]) { this.waits.delete(id); w.f(); } }
  }
  const { t, leg, timers } = await relayLeg({ timers: new ProbeTimers() });
  const alive = t.probe(1234);
  check(relayMsgs(leg).filter((m) => m.relay === "ping").length === 1 && [...timers.waits.values()][0]?.ms === 1234, "a probe sends one ping now and waits the given time");
  leg.raw(`{"relay":"pong"}`);
  check((await alive) === true && timers.waits.size === 0 && timers.waitsCleared === 1 && t.missedPongs === 0, "a pong in time: alive, the wait cleared, the missed count reset");
  // (no pong in time: not alive; the leg is left as it is, for the page to close)
  const quiet = t.probe(50);
  timers.expire();
  check((await quiet) === false && t.state !== "ended" && t.missedPongs === 1, "no pong within the wait: not alive (the leg left to the page)");
  // (the leg ending while a probe waits: not alive, at once)
  const ending = t.probe(10_000);
  t.close();
  check((await ending) === false && timers.waits.size === 0, "the leg ending while a probe waits: not alive, its wait cleared");
  // (an ended leg: not alive, and nothing sent)
  const n = relayMsgs(leg).length;
  check((await t.probe(10)) === false && relayMsgs(leg).length === n, "a probe of an ended leg: not alive, no ping sent");
  // (two probes at once: one pong answers both)
  const b = await relayLeg({ timers: new ProbeTimers() });
  const p1 = b.t.probe(1000), p2 = b.t.probe(1000);
  b.leg.raw(`{"relay":"pong"}`);
  check((await p1) === true && (await p2) === true && b.timers.waits.size === 0, "one pong answers every probe waiting");
  b.t.close();
}

check(spied.fetch === 0 && spied.xhr === 0, "zero network besides the relay leg");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
