// ci: web-runner order=476 runner=bun
// conat-wire (web/cocalc/conat-wire.js) and msgpack-lite (web/cocalc/msgpack-lite.js) against an in-test fake conat
// server written to wire spec v1 (web/cocalc/conat-wire-spec-v1.md), over an injected socket-like object: no DOM, no
// network, plain Node or Bun. Covers connect (§1), the inbox (§2), chunked requests (§3), reassembled replies and
// errors (§4), the §5 file calls, timeouts and close, and msgpack's encodings against golden bytes from the msgpack spec.
import { connectWire, fsCalls, socketTarget, typeOfMode, errorOf, WireError } from "./conat-wire.js";
import { encode, decode } from "./msgpack-lite.js";

let failures = 0, count = 0;
// (the whole run's backstop, in real time: a hang (a mutant that never answers) is a reported FAIL and a nonzero exit;
//  each row's own waits use the injected clock or soon())
const runGuard = globalThis.setTimeout(() => { console.log("FAIL the run timed out (a call never settled)"); process.exit(1); }, 120_000);
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail, (k, v) => (typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? `<${v.length} bytes>` : v)).slice(0, 400) : "")); if (!c) failures++; };
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
// (a request awaited later: its rejection is caught as soon as it exists)
const pend = (p) => (p.catch(() => {}), p);
// (an answer expected promptly: a call still pending after a few event-loop turns is a failure, never a hang)
const soon = (p) => Promise.race([p.then((v) => v, (e) => e), settle(60).then(() => ({ code: "still pending" }))]);
const errOf = async (p) => { try { await p; return null; } catch (e) { return e; } };

// ---- a manual clock (timers fire only when the test advances time)
function clock() {
  let t = 1_000_000, id = 0;
  const due = new Map();
  return {
    jump(ms) { t += ms; }, // (time passes, no timer has fired yet)
    now: () => t,
    timers: { setTimeout: (f, ms) => { due.set(++id, { f, at: t + ms }); return id; }, clearTimeout: (i) => due.delete(i) },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...due].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        t = Math.max(t, next[1].at); due.delete(next[0]); next[1].f(); await settle();
      }
      t = end;
    },
  };
}

// ---- the fake server, behind a socket-like object
function fakeServer({ maxPayload = 8_000_000, refuse = null, prefix = "_INBOX.page-abc", serve = true } = {}) {
  const handlers = new Map();
  const S = {
    log: [], publishes: [], subs: [], waits: 0, max_payload: maxPayload, serving: serve, delivered: [],
    // (what the handler answers: {value} | {error, code, attrs} | {raw, headers}; or null to stay silent)
    handler: (method, args) => ({ value: { method, args } }),
    replyChunk: 1 << 30, // (the server's reply chunk size)
    mangle: null, // (chunks => chunks: drop or reorder reply chunks)
    publishAck: null, // (v => ack override)
    socket: {
      connected: true,
      on(ev, cb) { if (!handlers.has(ev)) handlers.set(ev, new Set()); handlers.get(ev).add(cb); },
      off(ev, cb) { if (!cb) handlers.delete(ev); else handlers.get(ev)?.delete(cb); },
      async emitWithAck(ev, ...a) { await tick(); return S.onEmit(ev, ...a); },
      disconnect() { S.socket.connected = false; S.log.push("disconnect"); },
      connect() { S.connects = (S.connects ?? 0) + 1; S.socket.connected = true; },
    },
    emit(ev, ...a) { for (const cb of [...(handlers.get(ev) ?? [])]) cb(...a); },
    has: (ev) => (handlers.get(ev)?.size ?? 0) > 0,
    info(user) {
      let acked = false;
      S.emit("info", { max_payload: S.max_payload, id: "srv", clusterName: "c", user }, () => { acked = true; });
      return () => acked;
    },
    connect() { return S.info(refuse ? { error: "refused", code: refuse } : { account_id: "a", page_reply_prefix: prefix }); },
    incoming: new Map(),
    onEmit(ev, a) {
      S.log.push(ev);
      if (ev === "subscribe") { S.subs.push(a); if (S.holdSubscribe) return S.holdSubscribe; return a.subject.startsWith(prefix) ? { status: "added" } : { error: "forbidden", code: 403 }; }
      if (ev === "wait-for-interest") { S.waits++; S.serving = true; return true; }
      if (ev === "publish") {
        S.publishes.push(a);
        if (S.publishAck) { const o = S.publishAck(a); if (o) return o; }
        if (!S.serving) return { count: 0 };
        const [subject, id, seq, done, enc, chunk, headers] = a;
        let p = S.incoming.get(id);
        if (!p) { if (seq !== 0) return { count: 1 }; p = { chunks: [], last: -1 }; S.incoming.set(id, p); }
        if (seq !== p.last + 1) { S.incoming.delete(id); return { count: 1 }; }
        p.last = seq; p.chunks.push(chunk);
        if (done) {
          S.incoming.delete(id);
          const raw = new Uint8Array(p.chunks.reduce((n, c) => n + c.length, 0));
          let at = 0; for (const c of p.chunks) { raw.set(c, at); at += c.length; }
          const [method, args] = decode(raw);
          S.delivered.push({ subject, method, args, headers, enc });
          queueMicrotask(() => S.answer(headers?.["CN-Reply"], method, args));
        }
        return { count: 1 };
      }
      return { error: "unknown event", code: 400 };
    },
    answer(reply, method, args) {
      const r = S.handler(method, args);
      if (!r || !reply) return;
      let raw, headers;
      if (r.error) { raw = encode(null); headers = { error: r.error, ...(r.attrs ? { error_attrs: r.attrs } : {}), ...(r.code != null ? { code: r.code } : {}) }; }
      else if (r.raw) { raw = r.raw; headers = r.headers; }
      else { raw = encode(r.value); headers = undefined; }
      const id = "R" + Math.random().toString(36).slice(2, 8);
      let chunks = [];
      if (raw.length === 0) chunks.push([id, 0, 1, 0, new ArrayBuffer(0), headers, undefined, { account_id: "a" }]); // (an empty body)
      for (let i = 0, seq = 0; i < raw.length; i += S.replyChunk, seq++) {
        const done = i + S.replyChunk >= raw.length ? 1 : 0;
        // (a browser receives an ArrayBuffer)
        const buf = raw.slice(i, i + S.replyChunk).buffer;
        chunks.push([id, seq, done, 0, buf, done ? headers : undefined, undefined, { account_id: "a" }]);
      }
      if (S.mangle) chunks = S.mangle(chunks);
      const pattern = [...handlers.keys()].find((k) => k.endsWith(".*") && reply.startsWith(k.slice(0, -1)));
      for (const data of chunks) S.emit(pattern, { subject: reply, data });
    },
  };
  return S;
}

async function wired(opts = {}, wireOpts = {}) {
  const S = fakeServer(opts);
  const c = clock();
  let r = 0;
  const wire = connectWire({ socket: S.socket, connectUrl: "https://host-1.example.test/x/", token: "tok", timers: c.timers, now: c.now, random: () => ((r = (r * 9301 + 49297) % 233280) / 233280), ...wireOpts });
  const acked = S.connect();
  await settle();
  return { S, c, wire, acked };
}

// ==== msgpack against the spec's encodings
{
  const g = (v, h, what) => ok(hex(encode(v)) === h, `msgpack: ${what} encodes as ${h}`, hex(encode(v)));
  g(null, "c0", "nil"); g(false, "c2", "false"); g(true, "c3", "true");
  g(0, "00", "0 (positive fixint)"); g(127, "7f", "127"); g(128, "cc80", "128 (uint8)"); g(256, "cd0100", "256 (uint16)");
  g(65536, "ce00010000", "65536 (uint32)"); g(2 ** 32, "cf0000000100000000", "2^32 (uint64)");
  g(-1, "ff", "-1 (negative fixint)"); g(-32, "e0", "-32"); g(-33, "d0df", "-33 (int8)"); g(-129, "d1ff7f", "-129 (int16)");
  g(-32769, "d2ffff7fff", "-32769 (int32)"); g(-(2 ** 31) - 1, "d3ffffffff7fffffff", "-2^31-1 (int64)");
  g(1.5, "cb3ff8000000000000", "1.5 (float64)"); g(2 ** 53, "cb4340000000000000", "2^53 (unsafe integer as float64)");
  g(2n ** 63n, "cf8000000000000000", "2n^63 (uint64)"); g(-(2n ** 63n), "d38000000000000000", "-2n^63 (int64)");
  g("a", "a161", "fixstr"); g("é", "a2c3a9", "UTF-8 str"); g("x".repeat(32), "d920" + "78".repeat(32), "str8");
  g(new Uint8Array([1, 2]), "c4020102", "bin8"); g([1, [2]], "920191 02".replace(" ", ""), "nested fixarray");
  g({ a: 1, b: undefined }, "81a16101", "map, undefined left out");
  g([1, undefined], "9201c0", "an undefined in an array is nil");
  g(new Date(1000), "d6ff00000001", "Date, whole seconds (timestamp 32)");
  g(new Date(1500), "d7ff7735940000000001", "Date with ms (timestamp 64)");
  g(new Date(-1000), "c70cff00000000ffffffffffffffff", "Date before 1970 (timestamp 96)");
  // (§5 stat over the wire: the *Ms fields are plain floats; only the Date fields use timestamp -1)
  const statBytes = new Uint8Array([0x84,
    0xa4, ..."size".split("").map((x) => x.charCodeAt(0)), 0xcd, 0x10, 0x00,
    0xa7, ..."mtimeMs".split("").map((x) => x.charCodeAt(0)), 0xcb, 0x42, 0x78, 0xbc, 0xfe, 0x56, 0x87, 0xbc, 0x00,
    0xa5, ..."mtime".split("").map((x) => x.charCodeAt(0)), 0xd7, 0xff, 0x1d, 0x53, 0x53, 0x00, 0x65, 0x53, 0xf1, 0x00,
    0xa3, ..."ino".split("").map((x) => x.charCodeAt(0)), 0xce, 0x00, 0x12, 0xd6, 0x87]);
  const st = decode(statBytes);
  ok(st.size === 4096 && typeof st.mtimeMs === "number" && st.mtimeMs === 1700000000123.75 && st.mtime instanceof Date && st.mtime.getTime() === 1700000000123 && st.ino === 1234567, "msgpack: a stat object decodes with float *Ms fields and Date fields (golden bytes)", st);
  ok(hex(encode({ size: 4096, mtimeMs: 1700000000123.75, mtime: new Date(1700000000123), ino: 1234567 })) === hex(statBytes), "msgpack: ...and encodes to the same bytes");
  const big = new Uint8Array(70000).fill(7);
  const rt = [null, true, 0, -5, 300, -70000, 2 ** 40, -(2 ** 40), 0.25, "hé", "s".repeat(300), "t".repeat(70000), big, [1, "x", [null]], { k: { n: [1, 2] } }, new Date(1_700_000_000_123), new Date(-1500), 2n ** 64n - 1n];
  const same = (a, b) => a instanceof Date ? b instanceof Date && a.getTime() === b.getTime() : a instanceof Uint8Array ? b instanceof Uint8Array && a.length === b.length && a.every((x, i) => x === b[i]) : typeof a === "object" && a ? JSON.stringify(a) === JSON.stringify(b) : a === b;
  ok(rt.every((v) => same(v, decode(encode(v)))), "msgpack: round-trips nil, bool, ints (16/32/64-bit, bigint), float, str8/16/32, bin32, arrays, maps, timestamps");
  ok(decode(new Uint8Array([0xcf, 0, 0x10, 0, 0, 0, 0, 0, 0])) === 2 ** 52, "msgpack: a safe uint64 decodes as a Number");
  ok(decode(new Uint8Array([0xcf, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])) === 2n ** 64n - 1n, "msgpack: an unsafe uint64 decodes as a bigint");
  ok(decode(new Uint8Array([0xca, 0x3f, 0xc0, 0, 0])) === 1.5, "msgpack: float32 decodes");
  ok(decode(new Uint8Array([0x81, 0xa9, ..."__proto__".split("").map((c) => c.charCodeAt(0)), 1])).__proto__ === 1 && Object.getPrototypeOf(decode(new Uint8Array([0x81, 0xa9, ..."__proto__".split("").map((c) => c.charCodeAt(0)), 1]))) === Object.prototype, "msgpack: a __proto__ key is plain data, never the prototype");
  const e1 = (() => { try { decode(new Uint8Array([0xc0, 0xc0])); } catch (e) { return e.message; } })();
  const e2 = (() => { try { decode(new Uint8Array([0xd4, 5, 0])); } catch (e) { return e.message; } })();
  const e3 = (() => { try { decode(new Uint8Array([0xc5, 0, 9, 1])); } catch (e) { return e.message; } })();
  ok(/trailing/.test(e1) && /extension/.test(e2) && /truncated/.test(e3), "msgpack: trailing bytes, an unknown extension and truncation are refused", [e1, e2, e3]);
}

// ==== §1 connect
{
  ok(JSON.stringify(socketTarget("https://h.example.test/proj/x/")) === JSON.stringify({ origin: "https://h.example.test", path: "/proj/x/conat" }) && socketTarget("https://h.example.test").path === "/conat", "§1: the socket.io origin and path come from connect_url (the trailing / stripped, plus /conat)");
  let made = null;
  const fake = fakeServer();
  connectWire({ connectUrl: "https://h.example.test/p/", token: () => "T1", io: (origin, o) => { made = { origin, o }; return fake.socket; } }).close();
  let bearer = null;
  if (typeof made?.o.auth === "function") made.o.auth((x) => { bearer = x; }); else bearer = made?.o.auth;
  ok(made?.origin === "https://h.example.test" && made.o.path === "/p/conat" && JSON.stringify(made.o.transports) === '["websocket"]' && typeof made.o.auth === "function" && bearer?.bearer === "T1" && made.o.withCredentials === false, "§1: io() gets websocket only, the bearer in the handshake auth as a function (read from the getter at each handshake), no credentials", made?.o);
  const { S, wire, acked } = await wired();
  ok(acked() === true, "§1: the info event is acked");
  ok(S.subs.length === 1 && /^_INBOX\.page-abc\.[2-9A-HJ-NP-Z]{10}\.\*$/.test(S.subs[0].subject) && S.has(S.subs[0].subject), "§2: the inbox (the page's prefix plus a 10-character id) is subscribed, and listened on", S.subs);
  ok((await wire.ready())?.max_payload === 8_000_000, "§1: ready() gives the server's info");
  wire.close();
  for (const code of ["TOKEN_EXPIRED", "PLACEMENT_STALE", "EXAM_MODE", 429]) {
    const w = await wired({ refuse: code });
    const e = await errOf(w.wire.ready());
    ok(e?.code === code && e.sent === false && w.S.subs.length === 0, `§1: a sign-in refused ${code} rejects ready() with that code, sent false, no subscription`, e && { code: e.code, sent: e.sent });
    w.wire.close();
  }
  const np = await wired({ prefix: "" });
  ok((await errOf(np.wire.ready()))?.code === "PROTOCOL", "§1: no page reply prefix from the host: refused (the page never picks its own)");
  np.wire.close();
}

// ==== §2 re-subscribe after a reconnect
{
  const { S, wire } = await wired();
  S.emit("disconnect", "transport close");
  await settle();
  S.connect();
  await settle();
  ok(S.subs.length === 2 && S.has(S.subs[1].subject), "§2: after a reconnect, the re-sent info re-subscribes the inbox", S.subs.map((s) => s.subject));
  const v = await soon(wire.request("fs.project-p", "exists", ["a.txt"]));
  ok(v?.method === "exists", "§2: requests work after the reconnect", v);
  wire.close();
}

// ==== §2 the reply prefix is stable for the session: same inbox across reconnects; a new prefix fails what's pending
{
  const { S, c, wire } = await wired();
  const first = S.subs[0].subject;
  let reply = null;
  S.handler = () => null; // (silent: the test answers by hand, after the reconnect)
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 60_000 }));
  await settle();
  reply = S.delivered[0].headers["CN-Reply"];
  S.emit("disconnect", "transport close");
  await settle();
  S.connect(); // (the same prefix: the host derives it from the session)
  await settle();
  ok(S.subs.length === 2 && S.subs[1].subject === first, "§2: after a reconnect with the same prefix, the SAME inbox pattern is re-subscribed", S.subs.map((x) => x.subject));
  S.handler = () => ({ value: "late but fine" });
  S.answer(reply, "exists", ["a"]); // (the responder retries its reply once we're back)
  const v = await soon(p);
  ok(v === "late but fine", "§2: a request in flight across a reconnect completes when its reply arrives after the re-subscribe", v);
  // (a different prefix: a new session; the old inbox is dropped and what's pending fails as an unknown outcome)
  S.handler = () => null;
  const q = pend(wire.request("fs.project-p", "exists", ["b"], { timeoutMs: 60_000 }));
  await settle();
  S.emit("disconnect", "transport close"); await settle();
  S.info({ account_id: "a", page_reply_prefix: "_INBOX.page-new" });
  await settle();
  const e = await soon(q);
  ok(e?.code === "UNKNOWN_OUTCOME" && e.sent === true, "§2: a changed prefix (a new session) fails the pending request as an unknown outcome", e && { code: e.code });
  ok(!S.has(first) && S.subs.at(-1).subject.startsWith("_INBOX.page-new."), "§2: ...the old inbox is dropped and a new one subscribed under the new prefix", S.subs.map((x) => x.subject));
  void c;
  wire.close();
}

// ==== a disconnect: a request whose whole message was NOT published fails at once (OFFLINE); one fully published waits
{
  const { S, wire } = await wired({ maxPayload: 101_000 }); // (1,000-byte chunks)
  S.publishAck = (v) => (v[2] === 1 ? new Promise(() => {}) : null); // (the second chunk's ack never comes)
  const part = pend(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(5000), sha256: "s" }], { timeoutMs: 60_000 }));
  await settle();
  S.publishAck = null;
  S.handler = () => null;
  const whole = pend(wire.request("fs.project-p", "exists", ["b"], { timeoutMs: 60_000 }));
  await settle();
  S.emit("disconnect", "transport close");
  const e = await soon(part);
  ok(e?.code === "OFFLINE" && e.sent === false, "a disconnect fails a partly published request at once: OFFLINE, sent false", e && { code: e.code, sent: e.sent });
  ok((await soon(whole))?.code === "still pending", "...while a fully published one keeps waiting for its reply across the reconnect");
  wire.close();
}

// ==== Codex round 1 (#11161)
// (1) nothing is published on a connection that dropped, or before its inbox subscription is acked; an abort before
//     the request is sent is OFFLINE, sent false
{
  const { S, wire } = await wired();
  S.socket.connected = false; // (the transport dropped; socket.io hasn't said "disconnect" yet)
  const e = await soon(pend(wire.request("fs.project-p", "writeFile", ["n", { data: new Uint8Array(3), create: true }])));
  ok(e?.code === "OFFLINE" && e.sent === false && S.publishes.length === 0, "R1-1: a request on a dropped transport isn't published (socket.io would buffer it for the next connection): OFFLINE, sent false", e && { code: e.code, sent: e.sent, pubs: S.publishes.length });
  S.socket.connected = true;
  S.socket.sendBuffer = [{ type: 2, data: ["publish", ["fs.project-p", "old", 0, 1, 0, new Uint8Array(1)]] }]; // (what socket.io buffered)
  S.emit("disconnect", "transport close"); await settle();
  ok(S.socket.sendBuffer.length === 0, "R1-1: on a disconnect, packets socket.io buffered for the next connection are dropped");
  let release; S.holdSubscribe = new Promise((r) => { release = r; });
  const ac = new AbortController();
  const p = pend(wire.request("fs.project-p", "writeFile", ["m", { data: new Uint8Array(3), create: true }], { signal: ac.signal }));
  S.connect(); await settle(); // (re-sent info; the subscription not acked yet)
  ok(S.publishes.length === 0, "R1-1: before the new connection's inbox subscription is acked, nothing is published");
  ac.abort();
  const e2 = await soon(p);
  S.holdSubscribe = null; release({ status: "added" }); await settle();
  ok(e2?.code === "OFFLINE" && e2.sent === false && S.publishes.length === 0, "R1-1: aborted before it was sent: OFFLINE, sent false, and it never publishes after the reconnect", e2 && { code: e2.code, sent: e2.sent, pubs: S.publishes.length });
  wire.close();
}
// (2) the deadline is checked right before publishing: past it, nothing goes out
{
  const S = fakeServer(); const c = clock();
  const wire = connectWire({ socket: S.socket, connectUrl: "https://h.example.test/", token: "t", timers: c.timers, now: c.now });
  const p = pend(wire.request("fs.project-p", "writeFile", ["n", { data: new Uint8Array(3), create: true }], { timeoutMs: 10 }));
  c.jump(11); // (the clock passes the deadline before the sign-in completes and before the timer runs)
  S.connect(); await settle();
  const e = await soon(p);
  ok(e?.code === "OFFLINE" && e.sent === false && S.publishes.length === 0, "R1-2: past the deadline before the first publish: OFFLINE, sent false, zero publishes", e && { code: e.code, pubs: S.publishes.length });
  wire.close();
}
// (3) count 0 on ANY chunk: wait for interest once, then the whole message again under a new id
{
  const { S, wire } = await wired({ maxPayload: 101_000 });
  S.handler = () => ({ value: "done" });
  let first = true;
  S.publishAck = (v) => (v[2] === 0 && first ? ((first = false), { count: 0 }) : null);
  const v = await soon(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(1500), sha256: "s" }]));
  const ids = [...new Set(S.publishes.map((x) => x[1]))];
  ok(v === "done" && S.log.filter((x) => x === "wait-for-interest").length === 1 && ids.length === 2 && S.publishes.filter((x) => x[1] === ids[1]).length === 2, "R1-3: count 0 on the first chunk: wait for interest once, then the WHOLE message again under a new id, and it succeeds", { v, ids: ids.length, log: S.log });
  wire.close();
}
// (4) a sign-in refusal is sticky across the disconnect that follows it
{
  const { S, wire } = await wired({ refuse: "TOKEN_EXPIRED" });
  S.emit("disconnect", "io server disconnect"); await settle();
  const r = await soon(wire.ready());
  const e = await soon(pend(wire.request("fs.project-p", "exists", ["a"])));
  ok(r?.code === "TOKEN_EXPIRED" && e?.code === "TOKEN_EXPIRED" && e.sent === false && e.signIn === true && !S.connects, "R1-4: after a TOKEN_EXPIRED refusal and its disconnect, ready() and requests still get TOKEN_EXPIRED (sent false), and no reconnect is tried", { r: r?.code, e: e?.code, connects: S.connects });
  wire.close();
}
// (every refusal of the sign-in itself is marked, for the session to connect again, #22263)
for (const [what, go] of [["no reply prefix", (S) => S.info({ account_id: "a" })], ["the inbox refused", (S) => { S.holdSubscribe = Promise.resolve({ error: "forbidden", code: 403 }); return S.connect(); }]]) {
  const { S, wire } = await wired();
  go(S); await settle();
  const e = await soon(pend(wire.request("fs.project-p", "exists", ["a"])));
  ok(e?.signIn === true && e.sent === false, `R1-4: ${what}: refused, marked signIn`, e && { code: e.code, signIn: e.signIn });
  wire.close();
}
// (5) abort or close during an admission backoff ends the call at once: OFFLINE, sent false
{
  const { S, wire } = await wired();
  S.handler = () => ({ error: "busy", code: 429, attrs: { retry_after_ms: 350 } });
  const ac = new AbortController();
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { signal: ac.signal }));
  await settle(); ac.abort();
  const e = await soon(p);
  ok(e?.code === "OFFLINE" && e.sent === false && wire._held?.().backoffs === 0, "R1-5: an abort during the admission backoff: OFFLINE at once, sent false", e && { code: e.code, sent: e.sent });
  const q = pend(wire.request("fs.project-p", "exists", ["a"]));
  await settle(); wire.close();
  const e2 = await soon(q);
  ok(e2?.code === "OFFLINE" && e2.sent === false, "R1-5: close() during the admission backoff: OFFLINE at once, sent false", e2 && { code: e2.code, sent: e2.sent });
}
// (6) a leading U+FEFF in a string is kept
{
  ok(decode(encode("﻿budget.txt")) === "﻿budget.txt" && decode(encode("budget.txt")) === "budget.txt", "R1-6: msgpack keeps a leading U+FEFF (a file name starting with it is a different name)");
  const { S, wire } = await wired();
  S.handler = () => ({ value: [{ name: "﻿budget.txt", type: 1 }, { name: "budget.txt", type: 1 }] });
  const names = (await soon(fsCalls(wire, "p").readdir(""))).map?.((d) => d.name);
  ok(names?.length === 2 && names[0] !== names[1] && names[0] === "﻿budget.txt", "R1-6: a listing with \\uFEFFbudget.txt and budget.txt gives two distinct names", names);
  wire.close();
}
// (7) requests that time out while waiting for sign-in hold nothing afterwards
{
  const S = fakeServer(); const c = clock();
  const wire = connectWire({ socket: S.socket, connectUrl: "https://h.example.test/", token: "t", timers: c.timers, now: c.now });
  const ps = [1, 2, 3].map(() => pend(wire.request("fs.project-p", "writeFile", ["n", { data: new Uint8Array(1_000_000), create: true }], { timeoutMs: 100 })));
  await settle(); await c.advance(100);
  const es = await Promise.all(ps.map(soon));
  const held = wire._held?.();
  ok(es.every((e) => e?.code === "OFFLINE" && e.sent === false) && held?.waiters === 0 && held?.pending === 0, "R1-7: requests that time out waiting for sign-in: OFFLINE, and the client holds no waiter (nor its payload) afterwards", held);
  wire.close();
}
// (8) a partial reply is freed at 120 s, even if nothing else arrives
{
  const { S, c, wire } = await wired();
  S.handler = () => ({ value: new Uint8Array(30) }); S.replyChunk = 10;
  S.mangle = (ch) => [ch[0]];
  const p = pend(wire.request("fs.project-p", "readFile", ["x"], { timeoutMs: 600_000 }));
  await settle();
  const before = wire._held?.().incoming;
  await c.advance(121_000);
  ok(before === 1 && wire._held?.().incoming === 0, "R1-8: a partial reply's chunks are freed at 120 s with nothing else arriving", { before, after: wire._held?.().incoming });
  void p;
  wire.close();
}
// (backlog) an empty reply body is an error, not null; the lease: a server disconnect after sign-in reconnects
{
  const { S, wire } = await wired();
  S.handler = () => ({ raw: new Uint8Array(0) });
  const e = await soon(pend(wire.request("fs.project-p", "exists", ["a"])));
  ok(e?.code === "PROTOCOL", "R1-backlog: a reply with an empty body (no error header) is an error, not null", e && { code: e.code });
  S.emit("disconnect", "io server disconnect"); await settle();
  ok(S.connects === 1, "R1-backlog: the lease: a server disconnect after a sign-in reconnects (the handshake reads the renewed token)", S.connects);
  S.connect(); await settle();
  S.handler = () => ({ value: "again" });
  ok((await soon(wire.request("fs.project-p", "exists", ["a"]))) === "again" && S.subs.length === 2 && S.subs[1].subject === S.subs[0].subject, "R1-backlog: ...and after the re-sent info, the same inbox again and requests work");
  wire.close();
}

// ==== the lease (pinned): at exp the host disconnects. "io server disconnect": we call connect() ourselves;
//      "transport close": socket.io reconnects on its own. Either way the handshake reads the CURRENT token (auth is a
//      function), and the same inbox is re-subscribed on the re-sent info.
async function viaIo() {
  const S = fakeServer(); const c = clock();
  let tok = "tok-1", opts = null;
  const wire = connectWire({ io: (origin, o) => { opts = o; return S.socket; }, connectUrl: "https://h.example.test/", token: () => tok, timers: c.timers, now: c.now });
  S.connect(); await settle();
  // (what the next handshake sends: socket.io calls a function auth at each (re)connect; an object is fixed)
  const bearer = () => { if (typeof opts.auth !== "function") return opts.auth?.bearer; let b = null; opts.auth((x) => { b = x?.bearer; }); return b; };
  return { S, c, wire, setToken: (t) => { tok = t; }, bearer };
}
{
  const { S, wire, setToken, bearer } = await viaIo();
  S.handler = () => null;
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 600_000 }));
  await settle();
  const reply = S.delivered[0].headers["CN-Reply"];
  setToken("tok-2"); // (renewed before the lease ran out)
  S.emit("disconnect", "io server disconnect"); await settle();
  ok(S.connects === 1 && bearer() === "tok-2", "lease (a): \"io server disconnect\" -> connect() is called, and the handshake carries the renewed token", { connects: S.connects, bearer: bearer() });
  S.connect(); await settle();
  ok(S.subs.length === 2 && S.subs[1].subject === S.subs[0].subject, "lease (a): ...the same inbox is re-subscribed on the re-sent info");
  S.handler = () => ({ value: "after the lease" });
  S.answer(reply, "exists", ["a"]);
  ok((await soon(p)) === "after the lease", "lease (a): ...and a fully sent request in flight completes");
  wire.close();
}
{
  const { S, wire, setToken, bearer } = await viaIo();
  setToken("tok-3");
  S.emit("disconnect", "transport close"); await settle();
  ok(!S.connects, "lease (b): \"transport close\" -> no manual connect() (socket.io reconnects by itself)", S.connects);
  ok(bearer() === "tok-3", "lease (b): ...and its reconnect handshake carries the CURRENT token (auth is a function, not a captured string)", bearer());
  S.connect(); await settle(); // (socket.io's own reconnect: the re-sent info)
  ok(S.subs.length === 2 && S.subs[1].subject === S.subs[0].subject, "lease (b): ...the same inbox is re-subscribed");
  wire.close();
}
// (R2-1) close() from the caller's own onStatus("disconnected"), on the lease's "io server disconnect": no reconnect
{
  let wire = null;
  const { S, wire: w } = await wired({}, { onStatus: (s) => { if (s === "disconnected" && wire) wire.close(); } });
  wire = w;
  S.handler = () => null;
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 600_000 }));
  await settle();
  S.emit("disconnect", "io server disconnect"); await settle();
  const e = await soon(p);
  const held = wire._held();
  ok(!S.connects && S.socket.connected === false && e?.code === "UNKNOWN_OUTCOME" && e.sent === true && held.pending === 0 && held.waiters === 0 && held.incoming === 0 && held.backoffs === 0,
    "R2-1: close() from onStatus(\"disconnected\") on an \"io server disconnect\": no connect(), the request in flight ends at once (UNKNOWN_OUTCOME, sent true), nothing held",
    { connects: S.connects, connected: S.socket.connected, e: e?.code, held });
  const r = await soon(wire.ready());
  ok(r?.code === "OFFLINE" && !S.has("info") && !S.has("disconnect"), "R2-1: ...and afterwards ready() is OFFLINE (closed), and no handler is left on the socket", r?.code);
}
// (R2-backlog) a refusal AFTER a successful sign-in (the renewed handshake is refused) stops the lease reconnect
{
  const { S, wire } = await wired();
  S.emit("disconnect", "io server disconnect"); await settle();
  ok(S.connects === 1, "R2-backlog: signed in, a server disconnect reconnects once", S.connects);
  S.info({ error: "expired", code: "TOKEN_EXPIRED" }); await settle();
  S.emit("disconnect", "io server disconnect"); await settle();
  const r = await soon(wire.ready());
  ok(S.connects === 1 && r?.code === "TOKEN_EXPIRED", "R2-backlog: ...then TOKEN_EXPIRED and its server disconnect: no further connect(), ready() is TOKEN_EXPIRED", { connects: S.connects, r: r?.code });
  wire.close();
}

// ==== §3 chunked requests; §4 reassembled replies
{
  const { S, wire } = await wired({ maxPayload: 1_100_000 }); // (chunks of max(1000, 1.1 MB - 100 KB) = 1 MB)
  const data = new Uint8Array(3_500_000); for (let i = 0; i < data.length; i++) data[i] = i & 255;
  S.handler = (method, args) => ({ value: { len: args[1].data.length, last: args[1].data[data.length - 1] } });
  const r = await wire.request("fs.project-p", "writeFile", ["big.bin", { data, sha256: "ab" }]);
  const chunks = S.publishes;
  ok(chunks.length === 4 && chunks.every((v, i) => v[2] === i && v[4] === 0 && v[0] === "fs.project-p") && chunks.slice(0, 3).every((v) => v[3] === 0 && v.length === 6) && chunks[3][3] === 1 && chunks[3].length === 7 && Object.keys(chunks[3][6]).join() === "CN-Reply" && new Set(chunks.map((v) => v[1])).size === 1, "§3: a 3.5 MB write goes as 4 chunks of 1 MB, in order, one id, CN-Reply only on the last (no v[7])", chunks.map((v) => [v[2], v[3], v.length]));
  ok(r?.len === 3_500_000 && r.last === (3_499_999 & 255), "§3: the server reassembles the whole body", r);
  ok(S.delivered[0].headers["CN-Reply"].startsWith(S.subs[0].subject.slice(0, -1)), "§3: the reply subject is under this connection's inbox");
  // (§4: a 3 MB read reassembled from 3 reply chunks, the ArrayBuffers turned to bytes)
  const body = new Uint8Array(3_000_000).fill(9);
  S.handler = () => ({ value: body }); S.replyChunk = 1_000_000;
  const got = await wire.request("fs.project-p", "readFile", ["big.bin"]);
  ok(got instanceof Uint8Array && got.length === 3_000_000 && got[2_999_999] === 9, "§4: a 3 MB read is reassembled from 3 chunks", got?.length);
  wire.close();
}
{
  // (the default chunk size from the spec's 8 MB max_payload: 7,900,000)
  const { S, wire } = await wired();
  S.handler = () => ({ value: null });
  await wire.request("fs.project-p", "writeFile", ["b", { data: new Uint8Array(8_000_000), sha256: "x" }]);
  ok(S.publishes.length === 2 && S.publishes[0][5].length === 7_900_000, "§3: with max_payload 8,000,000 a chunk is 7,900,000 bytes", S.publishes.map((v) => v[5].length));
  ok(S.delivered[0].args.length === 2, "§3: [method, args] with args as given");
  await wire.request("fs.project-p", "exists", ["a", undefined, undefined]);
  ok(S.delivered[1].args.length === 1, "§3: trailing undefined arguments are left out", S.delivered[1].args);
  wire.close();
}

// ==== §3 the chunk boundary: a body of exactly 2 x the chunk size is 2 chunks, the second done, with the headers
{
  const { S, wire } = await wired({ maxPayload: 101_000 }); // (size = 1,000)
  S.handler = () => ({ value: "ok" });
  let n = 1950;
  const body = (k) => encode(["writeFile", ["a", { data: new Uint8Array(k), sha256: "s" }]]);
  while (body(n).length < 2000) n++;
  while (body(n).length > 2000) n--;
  ok(body(n).length === 2000, "(test setup: a request body of exactly 2,000 bytes)", body(n).length);
  const v = await soon(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(n), sha256: "s" }]));
  const pubs = S.publishes;
  ok(v === "ok" && pubs.length === 2 && pubs[0][3] === 0 && pubs[0].length === 6 && pubs[1][3] === 1 && pubs[1].length === 7 && pubs[1][6]["CN-Reply"] && pubs[0][5].length === 1000 && pubs[1][5].length === 1000, "§3: exactly 2 x chunk size: 2 chunks of 1,000, the last done with the headers, and the call succeeds", { v, chunks: pubs.map((x) => [x[2], x[3], x[5].length, x.length]) });
  wire.close();
}

// ==== §4 a partial reply older than 120 s is discarded; a later stray chunk with its id isn't joined to it
{
  const { S, c, wire } = await wired();
  S.handler = () => ({ value: new Uint8Array(30).fill(4) }); S.replyChunk = 10;
  let held = null;
  S.mangle = (ch) => { held = ch; return [ch[0]]; }; // (only the first chunk arrives now)
  const p = pend(wire.request("fs.project-p", "readFile", ["x"], { timeoutMs: 600_000 }));
  await settle();
  await c.advance(121_000);
  const pattern = S.subs[0].subject;
  for (const data of held.slice(1)) S.emit(pattern, { subject: S.delivered[0].headers["CN-Reply"], data }); // (the rest, too late)
  ok((await soon(p))?.code === "still pending", "§4: the rest of a reply whose first part is over 120 s old isn't joined to it (no answer)");
  S.mangle = null;
  S.answer(S.delivered[0].headers["CN-Reply"], "readFile", ["x"]); // (a fresh, whole reply)
  const v = await soon(p);
  ok(v instanceof Uint8Array && v.length === 30 && v.every((x) => x === 4), "§4: ...and a whole reply afterwards is still delivered", v?.code);
  wire.close();
}

// ==== §4 a 429 admission retry whose backoff would pass the call's deadline is not made
{
  const { S, c, wire } = await wired();
  let calls = 0;
  S.handler = () => (++calls, { error: "busy", code: 429, attrs: { retry_after_ms: 4000 } });
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 3000 }));
  await settle();
  const e = await soon(p);
  await c.advance(10_000);
  ok(e?.code === 429 && e.admission === true && !e.unknownOutcome && calls === 1, "§4: a 429 whose retry wait (4 s+) would pass the 3 s deadline fails at once with the 429 (it didn't run), no retry", e && { code: e.code, calls, unknown: e.unknownOutcome });
  wire.close();
}

// ==== §4 dropped and out-of-order reply chunks; partial expiry
{
  const { S, c, wire } = await wired();
  S.handler = () => ({ value: new Uint8Array(30).fill(1) }); S.replyChunk = 10;
  S.mangle = (ch) => [ch[0], ch[2], ch[1], ...ch.slice(3)]; // (all chunks arrive, two swapped)
  const p = pend(wire.request("fs.project-p", "readFile", ["x"], { timeoutMs: 5000 }));
  await settle();
  await c.advance(5000);
  const e = await errOf(p);
  ok(e?.code === "UNKNOWN_OUTCOME" && e.sent === true, "§4: an out-of-order reply chunk drops the message; the call ends at its deadline as an unknown outcome (it was sent)", e && { code: e.code, sent: e.sent });
  S.mangle = (ch) => ch.slice(1);
  const p2 = pend(wire.request("fs.project-p", "readFile", ["x"], { timeoutMs: 1000 }));
  await settle(); await c.advance(1000);
  ok((await errOf(p2))?.code === "UNKNOWN_OUTCOME", "§4: a reply whose first chunk is missing is dropped (no answer)");
  S.mangle = null;
  ok((await wire.request("fs.project-p", "readFile", ["x"]))?.length === 30, "§4: an intact reply after the dropped ones still arrives");
  wire.close();
}

// ==== §4 errors
{
  const e = errorOf({ error: " no such file \n", error_attrs: { code: "ENOENT", errno: -2, path: "a", syscall: "open" } });
  ok(e instanceof WireError && e.message === "no such file" && e.code === "ENOENT" && e.errno === -2 && e.syscall === "open" && e.sent === true, "§4: headers.error and error_attrs become the error (message trimmed, attributes copied)", { ...e, message: e.message });
  ok(errorOf({ error: "busy", code: 429, error_attrs: { retry_after_ms: 50 } }).code === 429, "§4: with no code in error_attrs, headers.code is used");
  ok(errorOf({ error: "x", error_attrs: { code: "E", sent: false } }).sent === true, "§4: an error's sent can't be overridden by the host's attributes");
  const { S, wire } = await wired();
  S.handler = () => ({ error: "changed", attrs: { code: "ETAG_MISMATCH" } });
  const w = await errOf(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(1), sha256: "s" }]));
  ok(w?.code === "ETAG_MISMATCH" && w.sent === true, "§4: a service refusal arrives as its code", w && { code: w.code });
  wire.close();
}

// ==== §4 busy: admission retries with the injected timing
{
  const { S, c, wire } = await wired();
  let n = 0;
  S.handler = () => (++n <= 2 ? { error: "busy", code: 429, attrs: { retry_after_ms: 100 } } : { value: "ran" });
  const p = pend(wire.request("fs.project-p", "exists", ["a"]));
  await settle();
  await c.advance(400); // (waits are min(5000, 100*(attempt+1)) + rand(250): at most 350 then 450)
  await c.advance(500);
  const v = await p.catch((e) => e);
  ok(v === "ran" && n === 3, "§4: a 429 admission refusal is retried (the call didn't run), then succeeds", n);
  let m = 0;
  S.handler = () => (++m <= 1 ? { error: "busy", attrs: { code: "429", retry_after_ms: 100 } } : { value: "ran again" });
  const ps = pend(wire.request("fs.project-p", "exists", ["a"]));
  await settle(); await c.advance(400);
  ok((await soon(ps)) === "ran again" && m === 2, "§4: a 429 given as the string \"429\" is retried the same way", m);
  // (#22267: a write its caller dropped during the wait isn't sent again)
  let k = 0, wanted = true;
  S.handler = () => (++k, { error: "busy", code: 429, attrs: { retry_after_ms: 100 } });
  const pw = pend(wire.request("fs.project-p", "writeFile", ["a", {}], { wanted: () => wanted }));
  await settle(); await c.advance(400);
  const sent = k; wanted = false;
  await c.advance(6000);
  const ew = await errOf(pw);
  ok(sent === 2 && k === 2 && ew?.code === 429, "#22267: a refused write is retried while wanted, and not once dropped", { sent, k, code: ew?.code });
  n = -10;
  S.handler = () => (++n <= 2 ? { error: "busy", code: 429, attrs: { retry_after_ms: 100 } } : { value: "ran" });
  const p2 = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 60_000 }));
  await settle();
  for (let i = 0; i < 6; i++) await c.advance(6000);
  const e = await errOf(p2);
  ok(e?.code === 429 && n === -6, "§4: at most 3 admission retries, then the 429 stands", { code: e?.code, calls: n + 10 });
  wire.close();
}

// ==== §3 publish refusals; nobody serving
{
  for (const [code, retryMs] of [[403, undefined], [400, undefined], [429, 250]]) {
    const { S, wire } = await wired();
    S.publishAck = () => ({ error: "no", code, ...(retryMs ? { retryMs } : {}) });
    const e = await errOf(wire.request("fs.project-p", "exists", ["a"]));
    ok(e?.code === code && e.sent === false && (retryMs ? e.retry_after_ms === retryMs : true), `§3: a publish refused ${code} fails, sent false${retryMs ? ", with its retry time" : ""}`, e && { code: e.code, sent: e.sent, r: e.retry_after_ms });
    wire.close();
  }
  const { S, wire } = await wired({ serve: false });
  const v = await soon(wire.request("fs.project-p", "exists", ["a"]));
  ok(S.waits === 1 && v?.method === "exists" && S.publishes.length === 2, "§3: count 0 (nobody serving): wait-for-interest once, then publish again", { waits: S.waits, pubs: S.publishes.length });
  wire.close();
  const n0 = await wired({ serve: false });
  n0.S.onEmitOrig = n0.S.onEmit;
  n0.S.onEmit = (ev, a) => (ev === "wait-for-interest" ? (n0.S.waits++, true) : n0.S.onEmitOrig(ev, a));
  const e = await errOf(n0.wire.request("fs.project-p", "exists", ["a"]));
  ok(e?.code === 503 && e.sent === false && n0.S.waits === 1, "§3: still nobody after waiting: 503, sent false", e && { code: e.code, waits: n0.S.waits });
  n0.wire.close();
}

// ==== timeouts, abort and close: sent whole -> UNKNOWN_OUTCOME; not yet -> OFFLINE
{
  const { S, c, wire } = await wired();
  S.handler = () => null; // (silent)
  const p = pend(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(1), sha256: "s" }], { timeoutMs: 2000 }));
  await settle(); await c.advance(2000);
  const e = await errOf(p);
  ok(e?.code === "UNKNOWN_OUTCOME" && e.sent === true && e.unknownOutcome === true, "timeout after the whole request went out: UNKNOWN_OUTCOME, sent true", e && { code: e.code, sent: e.sent });
  // (a chunk not acked before the deadline: only part of the message went out, so nothing ran)
  S.publishAck = (v) => (v[3] ? new Promise(() => {}) : null);
  wire.close();
}
{
  const { S, c, wire } = await wired({ maxPayload: 101_000 }); // (chunks of 1,000 bytes)
  let hold = null;
  S.publishAck = (v) => (v[2] === 1 ? new Promise((r) => { hold = r; }) : null);
  const p = pend(wire.request("fs.project-p", "writeFile", ["a", { data: new Uint8Array(5000), sha256: "s" }], { timeoutMs: 1000 }));
  await settle(); await c.advance(1000);
  const e = await errOf(p);
  ok(e?.code === "OFFLINE" && e.sent === false && S.publishes.length === 2, "timeout mid-message (only part published): OFFLINE, sent false; no further chunk goes out", e && { code: e.code, sent: e.sent, pubs: S.publishes.length });
  hold?.({ count: 1 }); await settle();
  ok(S.publishes.length === 2, "...and the publish loop stops after the deadline");
  wire.close();
}
{
  // (not signed in by the deadline)
  const S = fakeServer(); const c = clock();
  const wire = connectWire({ socket: S.socket, connectUrl: "https://h.example.test/", token: "t", timers: c.timers, now: c.now });
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { timeoutMs: 3000 }));
  await settle(); await c.advance(3000);
  const e = await errOf(p);
  ok(e?.code === "OFFLINE" && e.sent === false && S.publishes.length === 0, "not connected by the deadline: OFFLINE, sent false, nothing published", e && { code: e.code });
  wire.close();
}
{
  const { S, wire } = await wired();
  S.handler = () => null;
  const ac = new AbortController();
  const p = pend(wire.request("fs.project-p", "exists", ["a"], { signal: ac.signal }));
  await settle(); ac.abort();
  ok((await Promise.race([errOf(p), settle().then(() => ({ code: "still pending" }))]))?.code === "UNKNOWN_OUTCOME", "abort after publishing: UNKNOWN_OUTCOME");
  const p2 = pend(wire.request("fs.project-p", "exists", ["a"]));
  await settle();
  wire.close();
  const e2 = await Promise.race([errOf(p2), settle().then(() => ({ code: "still pending" }))]);
  ok(e2?.code === "UNKNOWN_OUTCOME" && e2.sent === true, "close() with a request in flight: UNKNOWN_OUTCOME, sent true");
  const e3 = await errOf(wire.request("fs.project-p", "exists", ["a"]));
  ok(e3?.code === "OFFLINE" && e3.sent === false && S.log.includes("disconnect"), "after close(): OFFLINE, sent false; the socket is disconnected", e3 && { code: e3.code });
}

// ==== §5 the file calls
{
  ok(typeOfMode(0o100644) === "file" && typeOfMode(0o040755) === "dir" && typeOfMode(0o120777) === "symlink" && typeOfMode(0o020666) === "other", "§5: a stat's type comes from its mode");
  const { S, wire } = await wired();
  const fs = fsCalls(wire, "p1");
  const calls = [];
  S.handler = (method, args) => {
    calls.push([method, args]);
    if (method === "stat" || method === "lstat") return { value: { size: 3, mtimeMs: 1.25, ino: 7, mode: 0o100644, mtime: new Date(1250) } };
    if (method === "readdir") return { value: [{ name: "a", type: 1 }, { name: "d", type: 2 }, { name: "l", type: 3 }, { name: "s", type: 6 }] };
    if (method === "readFile") return { value: new Uint8Array([1, 2, 3]) };
    if (method === "exists") return { value: true };
    return { value: null };
  };
  const st = await fs.stat("a");
  const dir = await fs.readdir("");
  const data = new Uint8Array([5]);
  await fs.readFile("a"); await fs.exists("a"); await fs.lstat("a");
  await fs.writeIfUnchanged("a", data, "beef"); await fs.create("n", data);
  await fs.move("a", "b"); await fs.mkdir("d/e"); await fs.unlink(".local/share/sagebrush/trash/x"); await fs.rmTrash(".local/share/sagebrush/trash/d");
  ok(st.type === "file" && st.mtimeMs === 1.25 && st.mtime instanceof Date, "§5: stat gives the type, the sub-ms mtimeMs and Dates", st);
  ok(JSON.stringify(dir) === JSON.stringify([{ name: "a", type: "file" }, { name: "d", type: "dir" }, { name: "l", type: "symlink" }, { name: "s", type: "other" }]), "§5: readdir's numeric types become file/dir/symlink/other", dir);
  const shape = calls.map(([m, a]) => [m, a.map((x) => (x instanceof Uint8Array ? "<bytes>" : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v instanceof Uint8Array ? "<bytes>" : v])) : x))]);
  const want = [["stat", ["a"]], ["readdir", ["", { withFileTypes: true }]], ["readFile", ["a"]], ["exists", ["a"]], ["lstat", ["a"]],
    ["writeFile", ["a", { data: "<bytes>", sha256: "beef" }]], ["writeFile", ["n", { data: "<bytes>", create: true }]],
    ["move", ["a", "b", { overwrite: false }]], ["mkdir", ["d/e", { recursive: true }]], ["unlink", [".local/share/sagebrush/trash/x"]], ["rm", [".local/share/sagebrush/trash/d", { recursive: true }]]];
  ok(JSON.stringify(shape) === JSON.stringify(want), "§5: each call's wire body is exactly the spec's table", shape);
  ok(S.delivered.every((d) => d.subject === "fs.project-p1"), "§5: every call goes to fs.project-<project id>");
  wire.close();
}

globalThis.clearTimeout(runGuard);
console.log(failures ? `${count - failures}/${count} passed; ${failures} failed` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
