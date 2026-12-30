// ci: web-sync.11 order=71
// The network relay for Linux in a tab (web/cloud/wisp): its door, what a stream may reach, its memory bounds, its slots,
// its settings, and draining.  Against a local instance, with nothing outside this machine:
//   node web/cloud/wisp/test-wisp.mjs
// or against a deployed one (on its own machine, where the key is: the token is made there, never printed):
//   RELAY=wss://... KEY_FILE=... ORIGIN=https://... node test-wisp.mjs --remote
// - The door: no token, a bad signature, an expired token, one too far ahead, a wrong or missing Origin, a 5th connection,
//   a request target that is no URL, clients that reset while they are refused.
// - Streams: an unlisted host, a listed host on another port, IP literals (the metadata address), and listed names whose
//   lookup gives a private, loopback or link-local address, alone or beside a public one.
// - Memory: a client that ignores its credit is closed after its 8 packets, having had at most 9 counted; one that keeps
//   to it is not; too much pending across streams, a packet over 64 KiB and a stalled lookup each end as they should; a
//   client that doesn't read a large download makes the relay hold a bounded amount.
// - Slots: a client that never reads keeps its slots until the relay has really closed its socket.
// - Settings: a malformed one stops the start; the test hooks do nothing without RELAY_TEST=1.
// - The accounts' file: one account off, everybody off, a spoiled or missing file; open connections too, and after a restart.
// - Draining: open connections go on, new ones are told to dial again, the counts survive the restart.
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import net from "node:net";
import https from "node:https";

const remote = process.argv.includes("--remote");
const here = dirname(fileURLToPath(import.meta.url));
// (ws: this folder's own when installed, else the site's, which CI installs, beside a copy of the relay)
const wsDir = (() => {
  for (const at of [join(here, "package.json"), join(here, "../site/package.json")])
    try { return dirname(createRequire(at).resolve("ws/package.json")); } catch {}
  throw new Error("ws isn't installed: npm ci --ignore-scripts, here or in web/cloud/site");
})();
const WS = createRequire(import.meta.url)(wsDir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 200) : "")); if (!c) failures++; };

let RELAY, KEY, ORIGIN, child, dir, sink, web, PKEY, SERVER;
// (listed names whose lookup gives an address the relay must never reach)
const PRIVATE = { "ten.test": ["10.0.0.1"], "meta.test": ["169.254.169.254"], "loop.test": ["127.0.0.1"], "cgnat.test": ["100.64.0.1"], "b172.test": ["172.31.255.255"], "b192.test": ["192.168.1.1"], "zero.test": ["0.0.0.0"], "mixed.test": ["93.184.215.14", "10.0.0.1"], "none.test": [], "six.test": ["fd00:ec2::254"], "mapped.test": ["::ffff:169.254.169.254"], "loop6.test": ["::1"] };
const INSTALL = ["statsig.anthropic.com", "downloads.claude.ai", "registry.npmjs.org", "nodejs.org", "github.com", "api.github.com", "codeload.github.com", "objects.githubusercontent.com", "raw.githubusercontent.com", "release-assets.githubusercontent.com", "pypi.org", "files.pythonhosted.org", "deb.debian.org", "security.debian.org"];
const AGENTS = ["api.anthropic.com", "console.anthropic.com", "claude.ai", "platform.claude.com", "api.openai.com", "auth.openai.com", "chatgpt.com"];
const nowS = () => Math.floor(Date.now() / 1000);
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(20); return !!f(); };
// (a local relay on a free port, with only the settings given: its log, its address once it listens, its exit code)
const children = [];
async function start(settings) {
  const clean = Object.fromEntries(["PATH", "HOME", "TMPDIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const c = spawn(process.execPath, [SERVER], { env: { ...clean, PORT: "0", ACCOUNTS: "any", ...settings }, stdio: ["ignore", "pipe", "pipe"] });
  const s = { child: c, logs: "", exit: undefined, url: null };
  children.push(c);
  c.stdout.on("data", (b) => (s.logs += b));
  c.stderr.on("data", (b) => (s.logs += b));
  c.on("exit", (code, signal) => (s.exit = code ?? signal));
  await until(() => s.logs.includes('"listening"') || s.exit !== undefined);
  const port = /"listening":(\d+)/.exec(s.logs)?.[1];
  if (port) s.url = `ws://127.0.0.1:${port}/`;
  return s;
}
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); if (dir) rmSync(dir, { recursive: true, force: true }); });
const PORIGIN = "http://localhost:41959";
const PORIGIN2 = "http://localhost:41961";
if (remote) {
  RELAY = process.env.RELAY; ORIGIN = process.env.ORIGIN ?? "https://dev.sagebrush.space";
  KEY = Buffer.from(readFileSync(process.env.KEY_FILE, "utf8").trim(), "base64");
} else {
  dir = mkdtempSync(join(tmpdir(), "relay-test-"));
  // (a local TCP sink that reads only when told to: for the relay's writes that return false)
  sink = net.createServer((sock) => { sink.conns.push(sock); sock.pause(); sock.on("data", (b) => (sink.got += b.length)); sock.on("error", () => {}); });
  Object.assign(sink, { conns: [], got: 0 });
  await new Promise((res) => sink.listen(0, "127.0.0.1", res));
  KEY = randomBytes(32);
  writeFileSync(join(dir, "key"), KEY.toString("base64"), { mode: 0o600 });
  PKEY = randomBytes(32);
  writeFileSync(join(dir, "proto.key"), PKEY.toString("base64"), { mode: 0o600 });
  for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
  mkdirSync(join(dir, "node_modules"));
  symlinkSync(wsDir, join(dir, "node_modules/ws"));
  SERVER = join(dir, "server.mjs");
  ORIGIN = "https://test.page";
  web = http.createServer((q, a) => { a.writeHead(200, { "content-type": "text/plain" }); a.end("here\n"); });
  await new Promise((res) => web.listen(0, "127.0.0.1", res));
  child = await start({ RELAY_TEST: "1", KEY_FILE: join(dir, "key"), ORIGINS: ORIGIN,
    PROTO_KEY_FILE: join(dir, "proto.key"), PROTO_ORIGIN: PORIGIN + "," + PORIGIN2, PROTO_EXPIRES: String(nowS() + 3600),
    TEST_STALL_DNS: JSON.stringify(["stall.test"]), TEST_DNS_TIMEOUT_MS: "1500",
    TEST_RESOLVE: JSON.stringify({ "sink.test": "127.0.0.1", "web.test": "127.0.0.1" }),
    TEST_DNS: JSON.stringify(PRIVATE),
    PROTO_ALLOW_EXTRA: JSON.stringify({ "meta.test": [80], "loop.test": [80] }),
    ALLOW_EXTRA: JSON.stringify({ "stall.test": [80], "sink.test": [sink.address().port], "web.test": [web.address().port], ...Object.fromEntries(Object.keys(PRIVATE).map((h) => [h, [80]])) }) });
  RELAY = child.url;
}
const mint = (acct, aheadS = 600, key = KEY, name = remote ? process.env.RELAY_NAME ?? "" : "") => { const exp = Math.floor(Date.now() / 1000) + aheadS; return `${acct}.${exp}.` + createHmac("sha256", key).update(`${name && name + "\n"}${acct}.${exp}`).digest("base64url"); };

// (the door: an HTTP upgrade, by hand, to see the status)
function door(token, origin) {
  const u = new URL(RELAY);
  const mod = u.protocol === "wss:" ? https : http;
  return new Promise((resolve) => {
    const req = mod.request({ host: u.hostname, port: u.port || (u.protocol === "wss:" ? 443 : 80), path: u.pathname + u.search, headers: {
      Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": randomBytes(16).toString("base64"), ...(token ? { "Sec-WebSocket-Protocol": `sagebrush-wisp.v1, t.${token}` } : {}), ...(origin ? { Origin: origin } : {}) } });
    req.on("upgrade", (res, socket) => { socket.destroy(); resolve(101); });
    req.on("response", (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", (e) => resolve("error " + e.code));
    req.end();
  });
}

// (one Wisp stream: CONNECT, an HTTP request for port 80, and what comes back: the close reason and the first line)
function wisp(token, origin = ORIGIN) {
  const ws = new WebSocket(RELAY, { protocols: ["sagebrush-wisp.v1", "t." + token], headers: { Origin: origin } });
  ws.binaryType = "arraybuffer";
  const ready = new Promise((res, rej) => { ws.onmessage = (e) => { const m = new Uint8Array(e.data); if (m[0] === 3) res(); }; ws.onerror = () => rej(new Error("ws error")); });
  const waiting = new Map();
  let nextId = 1;
  return ready.then(() => {
    ws.onmessage = (e) => {
      const m = new Uint8Array(e.data), id = new DataView(m.buffer).getUint32(1, true), w = waiting.get(id);
      if (!w) return;
      if (m[0] === 2) w.data += new TextDecoder().decode(m.subarray(5));
      if (m[0] === 4) { waiting.delete(id); w.resolve({ reason: m[5], first: w.data.split("\r\n")[0] }); }
    };
    return {
      stream(host, port, request) {
        const id = nextId++;
        const pkt = (t, payload) => { const b = new Uint8Array(5 + payload.length); b[0] = t; new DataView(b.buffer).setUint32(1, id, true); b.set(payload, 5); return b; };
        const h = new TextEncoder().encode(host), c = new Uint8Array(3 + h.length);
        c[0] = 1; new DataView(c.buffer).setUint16(1, port, true); c.set(h, 3);
        return new Promise((resolve) => {
          waiting.set(id, { data: "", resolve });
          ws.send(pkt(1, c));
          if (request) ws.send(pkt(2, new TextEncoder().encode(request)));
          setTimeout(() => { if (waiting.has(id)) { waiting.delete(id); resolve({ reason: "timeout" }); } }, 15000);
        });
      },
      close: () => ws.close(),
    };
  });
}
const GET = (host) => `HEAD / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`;

const acct = "test-account";
ok((await door(null, ORIGIN)) === 401, "no token: refused (401)");
ok((await door(mint(acct).replace(/.{4}$/, "AAAA"), ORIGIN)) === 401, "a bad signature: refused (401)");
ok((await door(mint(acct, -60), ORIGIN)) === 401, "an expired token: refused (401)");
ok((await door(mint(acct, 3600), ORIGIN)) === 401, "a token more than 15 minutes ahead: refused (401)");
ok((await door(mint(acct), "https://evil.example")) === 403, "a wrong Origin: refused (403)");
ok((await door(mint(acct), null)) === 403, "no Origin: refused (403)");
ok((await door(mint(acct), ORIGIN)) === 101, "a good token from our page: accepted (101)");

const w = await wisp(mint(acct));
const [there, port] = remote ? ["api.anthropic.com", 443] : ["web.test", web.address().port];
let r = await w.stream(there, port, GET(there));
// (a deployed relay's host answers a plain request on 443 with an error of its own: any bytes will do)
ok(remote ? !!r.first : /^HTTP\/1\.1 [23]\d\d/.test(r.first ?? ""), `a listed host (${there}) answers`, r);
r = await w.stream("example.com", 80, GET("example.com"));
ok(r.reason === 0x48, "an unlisted host (example.com): blocked", r);
r = await w.stream("api.anthropic.com", 22);
ok(r.reason === 0x48, "a listed host on another port (api.anthropic.com:22): blocked", r);
for (const ip of ["169.254.169.254", "127.0.0.1", "10.0.0.1", "8.8.8.8", "[fd00:ec2::254]", "::1", "2852039166", "0xa9fea9fe", "*"]) {
  r = await w.stream(ip, 80, GET(ip));
  ok(r.reason === 0x48, `an IP literal (${ip}): blocked`, r);
}
r = await w.stream("metadata.google.internal", 80, GET("metadata.google.internal"));
ok(r.reason === 0x48, "metadata.google.internal: blocked", r);
if (!remote) {
  for (const host of Object.keys(PRIVATE)) {
    r = await w.stream(host, 80, GET(host));
    ok(r.reason === 0x48, `a listed name whose lookup gives ${PRIVATE[host].join(" and ") || "nothing"} (${host}): blocked`, r);
  }
}
w.close();

// (per account: 4 connections at once; the 5th is refused)
const many = [];
for (let i = 0; i < 4; i++) many.push(await wisp(mint("busy-account")));
ok((await door(mint("busy-account"), ORIGIN)) === 429, "a 5th connection for one account: refused (429)");
for (const c of many) c.close();
await sleep(1000);

// ---- memory: credit and pending bytes
// (a raw connection: its CONTINUEs, its CLOSEs, and when the relay closes it)
async function raw(token) {
  const ws = new WebSocket(RELAY, { protocols: ["sagebrush-wisp.v1", "t." + token], headers: { Origin: ORIGIN } });
  ws.binaryType = "arraybuffer";
  const c = { ws, continues: [], closes: new Map(), closed: null };
  c.closed = new Promise((res) => ws.addEventListener("close", (e) => res(e.code)));
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); });
  ws.onmessage = (e) => { const m = new Uint8Array(e.data), id = new DataView(m.buffer).getUint32(1, true); if (m[0] === 3) c.continues.push(id); if (m[0] === 4) c.closes.set(id, m[5]); };
  return c;
}
const packet = (t, id, payload) => { const b = new Uint8Array(5 + payload.length); b[0] = t; new DataView(b.buffer).setUint32(1, id, true); b.set(payload, 5); return b; };
const connectPkt = (id, host, port) => { const h = new TextEncoder().encode(host), c = new Uint8Array(3 + h.length); c[0] = 1; new DataView(c.buffer).setUint16(1, port, true); c.set(h, 3); return packet(1, id, c); };
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => "still open")]);
const meter = (why) => child.logs.split("\n").filter((l) => l.includes('"relay":"use"') && l.includes(why)).map((l) => JSON.parse(l));
const K64 = new Uint8Array(64 * 1024);

if (!remote) {
  // (one stream, DNS pending, 256 x 64 KiB with no regard for credit)
  let c = await raw(mint("flood-1"));
  c.ws.send(connectPkt(1, "stall.test", 80));
  for (let i = 0; i < 256; i++) c.ws.send(packet(2, 1, K64));
  ok((await within(c.closed, 5000)) !== "still open", "256 x 64 KiB past the credit, DNS pending: the relay closes the connection");
  await sleep(300);
  let m = meter("ignored its credit").find((x) => x.account === "flood-1");
  ok(m && m.up <= 9 * 65536, "  ...after at most 9 packets counted (8 of credit), so it never held more than 512 KiB", m && { up: m.up, why: m.why });

  // (one that keeps to its credit, DNS pending: not closed; then the DNS timeout closes the stream, 0x42)
  c = await raw(mint("polite"));
  c.ws.send(connectPkt(1, "stall.test", 80));
  for (let i = 0; i < 8; i++) c.ws.send(packet(2, 1, K64));
  await sleep(2500);
  ok(c.ws.readyState === 1 && c.closes.get(1) === 0x42, "8 x 64 KiB within credit, DNS stalled: the connection stays; the stream ends at the DNS timeout (0x42)", { state: c.ws.readyState, reason: c.closes.get(1) });
  ok(!c.continues.includes(1), "  ...and no more credit was granted while DNS was pending");
  c.ws.close();

  // (too much pending across streams: 9 stalled streams x 512 KiB, all within credit, is over the 4 MiB per connection)
  c = await raw(mint("wide"));
  for (let id = 1; id <= 9; id++) { c.ws.send(connectPkt(id, "stall.test", 80)); for (let i = 0; i < 8; i++) c.ws.send(packet(2, id, K64)); }
  ok((await within(c.closed, 5000)) !== "still open", "9 stalled streams x 512 KiB: closed (over 4 MiB pending in the connection)");
  await sleep(300);
  ok(meter("too much pending in the connection").some((x) => x.account === "wide"), "  ...for that reason");

  // (post-connect, a target that doesn't read: a client keeping to its credit gets no more once the relay's writes
  //  return false, so the relay holds a bounded amount; when the target reads again, credit and data flow on)
  c = await raw(mint("sink-polite"));
  const sport = sink.address().port;
  c.ws.send(connectPkt(1, "sink.test", sport));
  let credit = 8, sent = 0, lastGrant = Date.now();
  c.ws.onmessage = ((prev) => (e) => { prev(e); const m = new Uint8Array(e.data); if (m[0] === 3 && new DataView(m.buffer).getUint32(1, true) === 1) { credit = new DataView(m.buffer).getUint32(5, true); lastGrant = Date.now(); } })(c.ws.onmessage);
  const pump = async (ms) => { const t = Date.now(); while (Date.now() - t < ms) { while (credit > 0) { c.ws.send(packet(2, 1, K64)); credit--; sent += K64.length; } await sleep(20); } };
  await pump(3000);
  const stuck = sent;
  ok(c.ws.readyState === 1 && Date.now() - lastGrant > 1000 && stuck < 32 << 20, "a target that doesn't read: credit stops (no grant for 1 s), the connection stays, the client stops", { sentMiB: +(stuck / 2 ** 20).toFixed(2) });
  for (const k of sink.conns) k.resume();
  await pump(2000);
  ok(sent > stuck && sink.got > stuck - (1 << 20), "  ...and once it reads, credit comes again and the data arrives", { sentMiB: +(sent / 2 ** 20).toFixed(2), gotMiB: +(sink.got / 2 ** 20).toFixed(2) });
  c.ws.close();
  for (const k of sink.conns) k.destroy();
  sink.conns.length = 0;

  // (post-connect, a target that doesn't read and a client that ignores credit: closed)
  c = await raw(mint("sink-flood"));
  c.ws.send(connectPkt(1, "sink.test", sport));
  await sleep(300);
  for (let i = 0; i < 256; i++) c.ws.send(packet(2, 1, K64));
  ok((await within(c.closed, 5000)) !== "still open", "a target that doesn't read, 256 x 64 KiB past the credit: closed");
  await sleep(300);
  m = meter("").find((x) => x.account === "sink-flood");
  ok(m && /credit|pending/.test(m.why) && m.up < 8 << 20, "  ...for the credit or the pending cap, before 8 MiB", m && { up: m.up, why: m.why });
  for (const k of sink.conns) k.destroy();

  // (a packet over 64 KiB: the WebSocket refuses it)
  c = await raw(mint("big"));
  c.ws.send(connectPkt(1, "stall.test", 80));
  c.ws.send(packet(2, 1, new Uint8Array(64 * 1024 + 1)));
  ok((await within(c.closed, 5000)) === 1009, "a DATA packet over 64 KiB: closed (1009, too big)");
} else {
  // (against the deployed relay: the same flood, to a listed host, must end the connection)
  const c = await raw(mint("flood-remote"));
  c.ws.send(connectPkt(1, "api.anthropic.com", 443));
  for (let i = 0; i < 256; i++) c.ws.send(packet(2, 1, K64));
  ok((await within(c.closed, 15000)) !== "still open", "256 x 64 KiB past the credit: the relay closes the connection");
}

// ---- admission: slots are held until the socket has really closed, for clients that never read
if (!remote) {
  // (a second relay, idle limit 1 s, so its connections end gracefully while the clients never answer)
  const second = await start({ RELAY_TEST: "1", KEY_FILE: join(dir, "key"), ORIGINS: ORIGIN, TEST_IDLE_S: "1",
    TEST_STALL_DNS: JSON.stringify(["stall.test"]), ALLOW_EXTRA: JSON.stringify({ "stall.test": [80] }) });
  const R2 = second.url;
  // (a client that reads nothing after the upgrade: it can't see or answer a close)
  const deaf = (token, relay = R2) => new Promise((res) => {
    const w = new WS(relay, ["sagebrush-wisp.v1", "t." + token], { headers: { Origin: ORIGIN } });
    w.on("error", () => {});
    w.once("open", () => { w._socket.pause(); res({ w, status: 101 }); });
    w.once("unexpected-response", (_, r) => res({ w, status: r.statusCode }));
  });
  // (whether the relay has closed this client's socket: resume it, and see whether the close arrives)
  const closedByRelay = (w) => new Promise((res) => { w._socket.once("close", () => res(true)); w._socket.resume(); setTimeout(() => res(false), 1500); });

  // per account: 4 deaf connections end at the 1 s idle limit; their slots stay taken until the relay destroys them (5 s)
  let held = [];
  for (let i = 0; i < 4; i++) held.push(await deaf(mint("deaf-account")));
  await sleep(2000);
  ok(held.every((x) => x.status === 101) && (await deaf(mint("deaf-account"))).status === 429,
    "4 deaf connections that ended (idle) but never answered the close: a 5th for the account is still refused (429)");
  await sleep(5000);
  const late = await deaf(mint("deaf-account"));
  ok(late.status === 101, "  ...and once the relay has destroyed them (5 s after the close), the account may connect again");
  late.w.terminate();
  for (const x of held) x.w.terminate();
  await sleep(300);

  // in all: 32 deaf connections (8 accounts x 4) end at the idle limit; a 33rd, a new account, is refused (503) meanwhile
  held = [];
  for (let a = 0; a < 8; a++) for (let i = 0; i < 4; i++) held.push(await deaf(mint("deaf-" + a)));
  await sleep(2000);
  ok(held.every((x) => x.status === 101) && (await deaf(mint("deaf-new"))).status === 503,
    "32 deaf connections that ended but never answered the close: a 33rd, for a new account, is refused (503)");
  for (const x of held) x.w.terminate();
  await sleep(300);

  // a resource failure destroys the socket at once: 40 deaf floods for one account in a row
  const floods = [];
  for (let i = 0; i < 40; i++) {
    const x = await deaf(mint("deaf-flood"), RELAY);
    if (x.status !== 101) { floods.push(x); continue; }
    x.w.send(connectPkt(1, "stall.test", 80));
    for (let j = 0; j < 9; j++) x.w.send(packet(2, 1, new Uint8Array(1)));
    floods.push(x);
    await sleep(15);
  }
  await sleep(300);
  const destroyed = await Promise.all(floods.filter((x) => x.status === 101).map((x) => closedByRelay(x.w)));
  ok(destroyed.length > 4 && destroyed.every(Boolean), "40 deaf floods for one account: each one past its credit had its socket destroyed by the relay at once (none left open)", { accepted: destroyed.length, destroyed: destroyed.filter(Boolean).length });
  second.child.kill("SIGKILL");
}

if (!remote) {
  const lines = child.logs.split("\n").filter((l) => l.includes('"relay":"use"'));
  ok(lines.length > 0 && lines.some((l) => l.includes('"account":"test-account"') && l.includes('"down"')), "the meter: one line per connection, by account", lines[0]);
  ok(!child.logs.includes(mint(acct).split(".")[2].slice(0, 20)) && !/\?t=/.test(child.logs), "no token or URL in the logs");
}

// ---- the prototype key (local only): bound to account "proto" and exactly its origin, with its own allow list and expiry
if (!remote) {
  ok((await door(mint("proto"), ORIGIN)) === 401, "proto: the MAIN key never admits account proto (401)");
  ok((await door(mint("proto", 600, PKEY), ORIGIN)) === 401, "proto: a proto-key token from our pages' origin is refused (401)");
  ok((await door(mint(acct, 600, PKEY), PORIGIN)) === 401, "proto: the proto key admits no other account (401)");
  ok((await door(mint(acct), PORIGIN)) === 401, "proto: a main-key token from the prototype origin is refused (401)");
  ok((await door(mint("proto", 600, PKEY), "https://evil.example")) === 403, "proto: a proto token from another origin is refused (403)");
  ok((await door(mint("proto", 600, PKEY), "http://localhost:41960")) === 403, "proto: a proto token from another port of localhost is refused (403)");
  ok((await door(mint("proto", 600, PKEY), PORIGIN)) === 101, "proto: a proto token from exactly its origin is accepted (101)");
  ok((await door(mint("proto", 600, PKEY), PORIGIN2)) === 101, "proto: a proto token from exactly the second listed origin is accepted (101)");
  for (const o of ["http://localhost:41961/", "http://localhost:4196", "http://localhost:419611", "https://localhost:41961", "http://127.0.0.1:41961", "http://LOCALHOST:41961", PORIGIN + "," + PORIGIN2, ""])
    ok((await door(mint("proto", 600, PKEY), o)) === 403, `proto: near-miss origin ${JSON.stringify(o)} is refused (403)`);
  ok((await door(mint(acct), PORIGIN2)) === 401, "proto: a main-key token from the second prototype origin is refused (401)");
  const pw = await wisp(mint("proto", 600, PKEY), PORIGIN);
  r = await pw.stream("deb.debian.org", 80, GET("deb.debian.org"));
  ok(r.reason === 0x48, "proto: deb.debian.org on port 80 is blocked (proto allows 443 only; apt must use https)", r);
  r = await pw.stream("nodejs.org", 443);
  ok(r.reason === 0x48, "proto: nodejs.org:443 (main list only) is blocked", r);
  r = await pw.stream("objects.githubusercontent.com", 443);
  ok(r.reason === 0x48, "proto: objects.githubusercontent.com:443 (main list only) is blocked", r);
  r = await pw.stream("api.openai.com", 80);
  ok(r.reason === 0x48, "proto: api.openai.com on port 80 is blocked (443 only)", r);
  r = await pw.stream("api.anthropic.com", 80);
  ok(r.reason === 0x48, "proto: a proto host on another port (api.anthropic.com:80) is blocked", r);
  for (const ip of ["169.254.169.254", "127.0.0.1"]) { r = await pw.stream(ip, 80, GET(ip)); ok(r.reason === 0x48, `proto: an IP literal (${ip}) is blocked`, r); }
  for (const host of ["meta.test", "loop.test"]) { r = await pw.stream(host, 80, GET(host)); ok(r.reason === 0x48, `proto: a proto-listed name resolving to a private address (${host}) is blocked by the egress guard`, r); }
  pw.close();
  // (expiry, on its own instance: a proto key whose PROTO_EXPIRES has passed admits nothing; more than 168 h (7 days) ahead won't start; 167 h ahead starts)
  const proto = (expires) => start({ KEY_FILE: join(dir, "key"), ORIGINS: ORIGIN, PROTO_KEY_FILE: join(dir, "proto.key"), PROTO_ORIGIN: PORIGIN, PROTO_EXPIRES: String(expires) });
  const c2 = await proto(nowS() + 3);
  const saved = RELAY; RELAY = c2.url;
  ok((await door(mint("proto", 600, PKEY), PORIGIN)) === 101, "proto expiry: before PROTO_EXPIRES, admitted (101)");
  const early = new WebSocket(RELAY, { protocols: ["sagebrush-wisp.v1", "t." + mint("proto", 600, PKEY)], headers: { Origin: PORIGIN } });
  const earlyClosed = new Promise((res) => { early.onclose = () => res(true); setTimeout(() => res(false), 6000); });
  ok(await earlyClosed, "proto expiry: a connection opened before PROTO_EXPIRES is closed at it");
  ok((await door(mint("proto", 600, PKEY), PORIGIN)) === 401, "proto expiry: after PROTO_EXPIRES, refused (401)");
  RELAY = saved; c2.child.kill("SIGKILL");
  const c3 = await proto(nowS() + 169 * 3600);
  ok(!c3.url && c3.exit === 1, "proto expiry: more than 168 h ahead refuses to start", c3.exit);
  const c4 = await proto(nowS() + 167 * 3600);
  ok(!!c4.url, "proto expiry: 167 h ahead (within the 7-day cap) starts");
  c4.child.kill("SIGKILL");
}

/** /ready's answer: its status and its word; why: and the reason that the log of relay s gives last, once it is this one */
const ready = async (s, why) => {
  const r = await fetch(`${s.url.replace("ws:", "http:")}ready`), said = `${r.status} ${(await r.text()).trim()}`, logged = () => [...s.logs.matchAll(/"ready":"([^"]*)"/g)].at(-1)?.[1];
  if (why) await until(() => logged() === why);
  return why ? `${said}, logged: ${logged()}` : said;
};
// ---- settings, resets, a client that doesn't read, daily limits and draining (local only)
if (!remote) {
  const base = { RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN };
  for (const [name, bad] of Object.entries({
    "no ORIGINS": { ORIGINS: "" }, "ORIGINS with a path": { ORIGINS: ORIGIN + "/x" }, "ORIGINS *": { ORIGINS: "*" },
    "a short key": { RELAY_KEY: "AAAA" }, "both KEY_FILE and RELAY_KEY": { KEY_FILE: join(dir, "key") },
    "INSTALL_HOSTS=yes": { INSTALL_HOSTS: "yes" }, "CONNECTIONS=0": { CONNECTIONS: "0" }, "CONNECTIONS=1e9": { CONNECTIONS: "1e9" }, "CONNECTIONS=101": { CONNECTIONS: "101" }, "CONNECTIONS=32x": { CONNECTIONS: "32x" },
    "MIB_PER_ACCOUNT_PER_DAY=0": { MIB_PER_ACCOUNT_PER_DAY: "0" }, "MIB_PER_DAY=-1": { MIB_PER_DAY: "-1" }, "DRAIN_S=soon": { DRAIN_S: "soon" },
  })) { const x = await start({ ...base, ...bad }); ok(!x.url && x.exit === 1, `settings: ${name} stops the start`, { exit: x.exit }); }
  // (the hooks: without RELAY_TEST=1 a listed test host is not listed, and a pin is not used)
  const plain = await start({ ...base, CONNECTIONS: "100", HOST: "127.0.0.1", ALLOW_EXTRA: JSON.stringify({ "web.test": [web.address().port] }), TEST_RESOLVE: JSON.stringify({ "web.test": "127.0.0.1" }) });
  ok(!!plain.url && !plain.logs.includes(base.RELAY_KEY), "settings: the key from RELAY_KEY works, and isn't logged");
  const at = async (url, f) => { const saved = RELAY; RELAY = url; try { return await f(); } finally { RELAY = saved; } };
  await at(plain.url, async () => {
    const c = await wisp(mint("a"));
    const x = await c.stream("web.test", web.address().port);
    ok(x.reason === 0x48, "settings: the test hooks do nothing without RELAY_TEST=1", x);
    ok(!plain.logs.includes("blockedNames"), "  ...and the names it blocks aren't logged");
    for (const h of INSTALL) { const y = await c.stream(h, 443); ok(y.reason === 0x48, `${h}: blocked unless INSTALL_HOSTS=1`, y); }
    const y = await c.stream("api.anthropic.com", 80);
    ok(y.reason === 0x48, "a listed host on port 80 (api.anthropic.com:80): blocked", y);
    c.close();
  });

  // (with INSTALL_HOSTS=1 the same ones are looked up: here, a lookup that never answers)
  const pk = await start({ ...base, INSTALL_HOSTS: "1", RELAY_TEST: "1", TEST_STALL_DNS: JSON.stringify(INSTALL), TEST_DNS_TIMEOUT_MS: "200" });
  await at(pk.url, async () => {
    const c = await wisp(mint("a"));
    for (const h of INSTALL) ok((await c.stream(h, 443)).reason === 0x42 && (await c.stream(h, 80)).reason === 0x48, `${h}: listed with INSTALL_HOSTS=1, on 443 only`);
    c.close();
  });
  pk.child.kill("SIGKILL");

  const std = await start({ ...base, RELAY_TEST: "1", TEST_STALL_DNS: JSON.stringify(AGENTS), TEST_DNS_TIMEOUT_MS: "200" });
  ok(std.logs.includes(`"hosts":${AGENTS.length},`), "the list without INSTALL_HOSTS: the agents' hosts and no other", std.logs);
  await at(std.url, async () => { const c = await wisp(mint("a")); for (const h of AGENTS) ok((await c.stream(h, 443)).reason === 0x42, `${h}: listed`); c.close(); });
  std.child.kill("SIGKILL");

  // a request target that is no URL, and clients that reset while they are refused: the relay stays up
  const rport = Number(new URL(plain.url).port), health = () => fetch(`http://127.0.0.1:${rport}/health`).then((x) => x.status, () => "down");
  const upgrade = (target) => `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n\r\n`;
  for (const target of ["//", "http://[", "/?t=%", "*"]) {
    const first = await new Promise((res) => { const k = net.connect(rport, "127.0.0.1", () => k.write(upgrade(target))); let got = ""; k.on("data", (b) => (got += b)); k.on("error", () => res(got)); k.on("close", () => res(got)); });
    ok(/^HTTP\/1\.1 4\d\d/.test(first) && (await health()) === 200, `a request target ${JSON.stringify(target)}: refused, and the relay stays up`, first.split("\r\n")[0]);
  }
  for (let i = 0; i < 300; i++) await new Promise((res) => { const k = net.connect(rport, "127.0.0.1"); k.on("error", res); k.on("close", res); k.on("connect", () => { k.write(upgrade("/") + "z".repeat(4000)); setTimeout(() => k.resetAndDestroy(), i % 3); }); });
  ok((await health()) === 200 && plain.exit === undefined, "300 clients that reset while refused: the relay stays up");
  // refused, and the client keeps its side open: the relay lets go of the socket (a write then meets a reset)
  const kept = await new Promise((res) => { const k = net.connect({ port: rport, host: "127.0.0.1", allowHalfOpen: true }, () => k.write(upgrade("/"))); k.resume(); k.on("error", (e) => res(e.code)); setTimeout(() => k.write("x"), 1500); setTimeout(() => k.write("x"), 1700); setTimeout(() => { k.destroy(); res("still held"); }, 2500); });
  ok(kept === "ECONNRESET" || kept === "EPIPE", "a refused client that keeps its side open: the relay lets go of its socket", kept);

  // a client that sends tiny packets and reads none of the answers: the relay stops reading from it, so what it holds is
  // bounded; and once the client reads, every answer comes
  await at(plain.url, async () => {
    const frame = (op, p) => Buffer.concat([Buffer.from([0x80 | op, 0x80 | p.length, 0, 0, 0, 0]), p]);
    for (const [what, op, unit] of [["streams that are refused", 2, connectPkt(7, "no.such.example", 443)], ["pings", 9, Buffer.alloc(1)]]) {
      const w = new WS(RELAY, ["sagebrush-wisp.v1", "t." + mint("flood")], { headers: { Origin: ORIGIN } });
      let answers = 0, code = "open", sent = 0;
      w.on("error", () => {}); w.on("close", (c) => (code = c)); w.on("pong", () => answers++); w.on("message", (m) => { if (m[0] === 4) answers++; });
      await new Promise((res) => w.once("open", res));
      const k = w._socket, block = Buffer.concat(Array(2000).fill(frame(op, unit)));
      k.pause();
      let more = true;
      const go = () => { while (more && !k.destroyed) { sent += 2000; if (!k.write(block)) break; } };
      k.on("drain", go); go();
      const gone = () => k.bytesWritten - k.writableLength;
      let was = -1, still = 0;
      for (let i = 0; i < 40 && still < 4; i++) { await sleep(250); still = gone() === was ? still + 1 : 0; was = gone(); }
      ok(still === 4 && code === "open", `a flood of ${what}, no answer read: the relay stops reading, and the connection stays`, { sent, code });
      more = false;
      k.resume();
      ok(await until(() => answers === sent, 20000), "  ...and when the client reads, every answer comes", { sent, answers });
      w.terminate();
    }
  });
  plain.child.kill("SIGKILL");

  // streams opened and closed again while their names are looked up: at most 32 lookups at once
  const slow = await start({ ...base, RELAY_TEST: "1", TEST_STALL_DNS: JSON.stringify(["stall.test"]), ALLOW_EXTRA: JSON.stringify({ "stall.test": [443] }) });
  await at(slow.url, async () => {
    const c = await raw(mint("a")), reasons = [];
    c.ws.addEventListener("message", (e) => { const m = new Uint8Array(e.data); if (m[0] === 4) reasons.push(m[5]); });
    for (let i = 1; i <= 40; i++) { c.ws.send(connectPkt(i, "stall.test", 443)); const x = Buffer.from([4, 0, 0, 0, 0, 2]); x.writeUInt32LE(i, 1); c.ws.send(x); }
    ok(await until(() => reasons.length === 8, 3000) && reasons.every((r) => r === 0x49), "40 streams opened and closed during their lookups: the last 8 are refused (throttled)", reasons);
    c.ws.close();
  });
  slow.child.kill("SIGKILL");

  // a stream's number used again: what comes late from the first one leaves the second alone
  const echo = net.createServer((k) => { k.on("error", () => {}); k.pipe(k); });
  await new Promise((res) => echo.listen(0, "127.0.0.1", res));
  const ep = echo.address().port;
  const reuse = await start({ ...base, RELAY_TEST: "1", TEST_IDLE_S: "2", TEST_FAIL_DNS_MS: "400", TEST_FAIL_DNS: JSON.stringify(["fails.test"]), TEST_RESOLVE: JSON.stringify({ "echo.test": "127.0.0.1" }), ALLOW_EXTRA: JSON.stringify({ "fails.test": [443], "echo.test": [ep] }) });
  await at(reuse.url, async () => {
    const c = await raw(mint("a")), closes = [];
    let got = "";
    c.ws.addEventListener("message", (e) => { const m = Buffer.from(e.data); if (m[0] === 4) closes.push([m.readUInt32LE(1), m[5]]); if (m[0] === 2 && m.readUInt32LE(1) === 1) got += m.subarray(5); });
    const data = (id, text) => { const x = Buffer.alloc(5); x[0] = 2; x.writeUInt32LE(id, 1); c.ws.send(Buffer.concat([x, Buffer.from(text)])); };
    c.ws.send(connectPkt(1, "fails.test", 443)); c.ws.send(Buffer.from([4, 1, 0, 0, 0, 2]));
    c.ws.send(connectPkt(1, "echo.test", ep)); data(1, "a");
    await until(() => got === "a", 2000);
    await sleep(700);
    data(1, "b");
    ok(await until(() => got === "ab", 2000) && closes.length === 0, "a closed stream's failed lookup doesn't close the next stream of that number", { got, closes });
    // (one stream idle, another busy: the idle one ends with Wisp's reason for a timeout)
    c.ws.send(connectPkt(2, "echo.test", ep));
    for (let i = 0; i < 12 && !closes.length; i++) { data(2, "x"); await sleep(300); }
    ok(closes.length === 1 && closes[0][0] === 1 && closes[0][1] === 0x47, "an idle stream ends with reason 0x47 while a busy one stays", closes);
    c.ws.close();
  });
  reuse.child.kill("SIGKILL"); echo.close();

  // stopping without DRAIN_S: nobody new gets in, and every connection leaves its line, a client that doesn't read too
  const stopped = await start({ ...base });
  await at(stopped.url, async () => {
    const o = await raw(mint("reads")), d = new WS(RELAY, ["sagebrush-wisp.v1", "t." + mint("deaf")], { headers: { Origin: ORIGIN } });
    d.on("error", () => {});
    await new Promise((res) => d.once("open", res));
    d._socket.pause();
    stopped.child.kill("SIGTERM");
    ok((await within(o.closed, 2000)) === 4503, "stopping without DRAIN_S: open connections are closed with 4503");
    const hp = new URL(RELAY).port, [h, n] = await Promise.all([fetch(`http://127.0.0.1:${hp}/health`).then((r) => r.status), raw(mint("late")).then((c) => within(c.closed, 1000))]);
    ok(h === 503 && n === 4503, "  ...meanwhile /health answers 503, and a new connection is closed with 4503", { h, n });
    await until(() => stopped.exit !== undefined);
    const lines = stopped.logs.split("\n").filter((l) => l.includes('"relay":"use"')).map((l) => JSON.parse(l));
    ok(lines.length === 2 && lines.every((l) => l.why === "the relay is restarting"), "  ...and each connection leaves its line, with that reason", lines);
    d.terminate();
  });

  // (a source that sends without end, and a client that reads nothing: the relay takes a bounded amount and goes on)
  const block = Buffer.alloc(1 << 20);
  const source = net.createServer((k) => { source.last = k; const more = () => { while (k.write(block)); }; k.on("drain", more); k.on("error", () => {}); more(); });
  await new Promise((res) => source.listen(0, "127.0.0.1", res));
  const file = join(dir, "usage.json"), sp = source.address().port;
  const hooks = { RELAY_TEST: "1", TEST_RESOLVE: JSON.stringify({ "source.test": "127.0.0.1", "web.test": "127.0.0.1" }), ALLOW_EXTRA: JSON.stringify({ "source.test": [sp], "web.test": [web.address().port] }) };
  const big = await start({ ...base, ...hooks, USAGE_FILE: file, MIB_PER_ACCOUNT_PER_DAY: "64", MIB_PER_DAY: "96", DRAIN_S: "3" });
  await at(big.url, async () => {
    const used = () => source.last?.bytesWritten ?? 0;
    const k = new WS(RELAY, ["sagebrush-wisp.v1", "t." + mint("deaf")], { headers: { Origin: ORIGIN } });
    k.on("error", () => {});
    await new Promise((res) => k.once("open", res));
    k._socket.pause();
    k.send(connectPkt(1, "source.test", sp));
    await sleep(1500);
    const one = used();
    await sleep(1000);
    ok(used() === one && one > 0 && one < 40 << 20 && big.exit === undefined, "a client that doesn't read an endless download: the source stops after a bounded amount", { MiB: +(one / 2 ** 20).toFixed(1) });
    k.terminate();

    // the daily limits: an account's, then everyone's together
    const eat = async (acct) => { const c = await raw(mint(acct)); c.ws.send(connectPkt(1, "source.test", sp)); const code = await within(c.closed, 8000); return code; };
    ok((await eat("hungry")) !== "still open" && await until(() => big.logs.includes("over the account's daily byte limit")), "an account over its daily bytes: its connection ends");
    ok((await door(mint("hungry"), ORIGIN)) === 429, "  ...and its next one is refused (429)");
    ok((await door(mint("other"), ORIGIN)) === 101, "  ...while another account may connect");
    await eat("other");
    ok(await until(() => big.logs.includes("over the daily byte limit of all accounts")) && (await door(mint("third"), ORIGIN)) === 503, "all accounts together over the day's limit: closed, and nobody new is let in (503)");
  });
  big.child.kill("SIGTERM");
  await until(() => big.exit !== undefined);
  ok(big.exit === 0 && JSON.parse(readFileSync(file, "utf8")).bytes.hungry > 64 << 20, "stopping writes the day's counts");
  const again = await start({ ...base, ...hooks, USAGE_FILE: file, MIB_PER_ACCOUNT_PER_DAY: "64", DRAIN_S: "3" });
  await at(again.url, async () => {
    ok((await door(mint("hungry"), ORIGIN)) === 429, "  ...and the next start remembers them (429)");
    // draining: an open connection still makes streams; a new one is let in and closed with 4503; then the end
    const c = await wisp(mint("drainer"));
    const o = await raw(mint("drainer"));
    again.child.kill("SIGTERM");
    await until(() => again.logs.includes('"draining"'));
    const x = await c.stream("web.test", web.address().port, GET("web.test"));
    ok(/^HTTP\/1\.1 200/.test(x.first ?? ""), "draining: an open connection can still open a stream", x);
    const hp = new URL(RELAY).port;
    ok((await fetch(`http://127.0.0.1:${hp}/health`)).status === 503, "draining: /health answers 503");
    ok((await ready(again, "draining")) === "503 not ready, logged: draining", "  ...and so does /ready, which leaves the reason to the log");
    const n = await raw(mint("newcomer"));
    ok((await within(n.closed, 2000)) === 4503, "draining: a new connection with a good token is closed with 4503 (dial again)");
    ok((await door("bad", ORIGIN)) === 401, "draining: one with a bad token is refused as ever (401)");
    ok(again.exit === undefined, "draining: the relay waits for the open ones");
    ok((await within(o.closed, 6000)) === 4503, "draining: those left at the end are closed with 4503");
    await until(() => again.exit !== undefined);
    ok(again.exit === 0, "draining: then it exits (0)");
  });
  const quick = await start({ ...base, DRAIN_S: "60" });
  await at(quick.url, async () => {
    const o = await raw(mint("a"));
    quick.child.kill("SIGTERM");
    await until(() => quick.logs.includes('"draining"'));
    o.ws.close();
    ok(await until(() => quick.exit === 0, 4000), "draining: it exits as soon as the last connection has ended");
  });
  // (LOG_BLOCKED=1: the names, each once, never one that isn't a host name, at most 50)
  const lb = await start({ ...base, LOG_BLOCKED: "1" });
  await at(lb.url, async () => {
    const c = await wisp(mint("a"));
    for (const h of ["one.example", "one.example", "Two.Example.", "a b\nc", ...Array.from({ length: 60 }, (_, i) => `n${i}.example`)]) await c.stream(h, 443);
    c.close();
    await until(() => lb.logs.includes('"relay":"use"'));
    const names = JSON.parse(lb.logs.split("\n").find((l) => l.includes('"relay":"use"'))).blockedNames;
    ok(names.length === 50 && names[0] === "one.example" && names[1] === "two.example" && names[2] === "n0.example", "LOG_BLOCKED=1: the blocked names, each once, 50 at most", names.slice(0, 4));
  });
  lb.child.kill("SIGKILL");

  // the accounts' file: who may connect, and the off switch
  const accounts = join(dir, "accounts"), set = (text) => writeFileSync(accounts, text);
  set("# two people\nann\n bob # the other\n\n");
  const two = { ...base, ACCOUNTS: "", ACCOUNTS_FILE: accounts };
  let sw = await start(two);
  const off = async (acct) => { const c = await raw(mint(acct)); return within(c.closed, 1500); };
  await at(sw.url, async () => {
    ok((await off("eve")) === 4403, "an account not on the list is let go at once (4403), though its token is good");
    ok((await door("bad", ORIGIN)) === 401, "  ...and a bad token is 401 as ever");
    const ann = await raw(mint("ann")), ann2 = await raw(mint("ann")), bob = await raw(mint("bob"));
    await sleep(2500);
    ok([ann, ann2, bob].every((c) => c.ws.readyState === 1), "the accounts on the list stay connected");
    set("bob\n");
    ok((await off("ann")) === 4403, "an account taken out: its next connection is turned away, at once");
    ok((await within(ann.closed, 3000)) === 4403 && (await within(ann2.closed, 500)) === 4403 && bob.ws.readyState === 1, "  ...its open ones close within seconds, and the other account's stays");
    set("");
    ok((await within(bob.closed, 3000)) === 4403 && (await off("bob")) === 4403, "an empty file: everybody off, open connections too");
  });
  sw.child.kill("SIGKILL");
  sw = await start(two);
  await at(sw.url, async () => {
    ok((await off("bob")) === 4403, "  ...and still off after a restart");
    set("ann\nb@d.example\n");
    ok((await off("ann")) === 4403, "a line that is no account id: nobody");
    set("*\n");
    ok((await off("ann")) === 4403, "a star: nobody");
    set("ann\n");
    const ann = await raw(mint("ann"));
    await sleep(300);
    ok(ann.ws.readyState === 1, "switched on again: the account may connect");
    ok((await ready(sw)) === "200 ok", "/ready: ok");
    rmSync(accounts);
    ok((await ready(sw, "switched off")) === "503 not ready, logged: switched off", "  ...and not without the file");
    ok((await within(ann.closed, 3000)) === 4403 && (await off("ann")) === 4403, "the file gone: everybody off");
  });
  sw.child.kill("SIGKILL");
  // ACCOUNTS=site: the site says who, at the door and while a connection is open; the file here shuts out
  {
    const may = new Set(["ann", "bob"]), blocked = join(dir, "blocked"), askKey = randomBytes(32).toString("base64");
    let down = false, questions = [];
    const site = http.createServer((req, res) => { let b = ""; req.on("data", (x) => (b += x)); req.on("end", () => {
      const { account } = JSON.parse(b);
      questions.push(account);
      const good = req.method === "POST" && req.url === "/api/relay/may" && req.headers.authorization === "Bearer " + askKey;
      if (down === "hangs") return;
      if (down === "moved") { res.writeHead(307, { location: "/api/relay/may" }); return res.end(); }
      res.writeHead(down === true ? 502 : good ? 200 : 401, { "content-type": "application/json" });
      res.end(down === "odd" ? '{"may":1}' : down === "long" ? '{"may":true}' + " ".repeat(2000) : JSON.stringify({ may: may.has(account) }));
    }); });
    await new Promise((res) => site.listen(0, "127.0.0.1", res));
    writeFileSync(join(dir, "ask"), askKey); writeFileSync(join(dir, "long"), randomBytes(1025).toString("base64")); writeFileSync(blocked, "");
    const by = { ...base, ACCOUNTS: "site", RELAY_TEST: "1", ASK_URL: `http://127.0.0.1:${site.address().port}`, ASK_KEY_FILE: join(dir, "ask"), BLOCKED_FILE: blocked, MIB_PER_DAY: "10", TEST_KEEP_MS: "200", TEST_ASKED_MS: "1000", TEST_AGAIN_MS: "400", TEST_TRUST_MS: "1500" };
    const s = await start(by);
    await at(s.url, async () => {
      ok((await off("eve")) === 4402, "ACCOUNTS=site: a good token for an account the site says no to: 4402");
      ok((await door("bad", ORIGIN)) === 401 && !questions.includes("bad"), "  ...a bad token is 401, and the site isn't asked");
      const ann = await raw(mint("ann")), bob = await raw(mint("bob"));
      await sleep(1000);
      ok(ann.ws.readyState === 1 && bob.ws.readyState === 1, "the ones it says yes to stay connected");
      may.delete("ann");
      ok((await within(ann.closed, 2000)) === 4402 && bob.ws.readyState === 1, "a plan that ends: its open connection is let go, the other's stays");
      ok((await off("ann")) === 4402, "  ...and a new one is turned away");
      may.add("ann");
      await sleep(250);
      writeFileSync(blocked, "ann # shut out\n");
      ok((await off("ann")) === 4403 && bob.ws.readyState === 1, "shut out here, whatever the site says");
      writeFileSync(blocked, "");
      questions = [];
      const few = await Promise.all([1, 2, 3].map(() => raw(mint("ann"))));
      ok(few.every((c) => c.ws.readyState === 1) && questions.filter((q) => q === "ann").length <= 2, "several at once: one question", questions);
      for (const c of few) c.ws.close();
      await sleep(250);
      for (const how of [true, "odd", "long", "moved"]) { down = how; ok((await door(mint("ann"), ORIGIN)) === 503, `the site's answer: ${how === true ? "502" : how}: nobody new (503)`); }
      ok((await ready(s, "no answer from the site")) === "503 not ready, logged: no answer from the site", "  ...and /ready is 503");
      ok(bob.ws.readyState === 1, "  ...while an open connection goes on");
      ok((await within(bob.closed, 4000)) === 4503, "  ...until the last yes is too old: dial again (4503)");
      await sleep(1300);
      ok((await ready(s, "ok")) === "200 ok, logged: ok", "  ...and a while after the last question /ready is 200, so that somebody is sent here again");
      down = "hangs";
      const t0 = Date.now();
      ok((await door(mint("ann"), ORIGIN)) === 503 && Date.now() - t0 < 5000, "the site never answers: 503 in seconds");
      // (the limit of 4 counts those that wait for the site too)
      const doors = await Promise.all(Array.from({ length: 6 }, () => door(mint("ann"), ORIGIN)));
      ok(doors.filter((c) => c === 429).length === 2 && doors.filter((c) => c === 503).length === 4, "six at once while the site is silent: four wait, two are refused at once (429)", doors);
      down = false;
      const again = await raw(mint("bob"));
      await sleep(300);
      ok(again.ws.readyState === 1, "the site is back: so are they");
      down = false;
      for (const text of ["a b\n", null]) {
        writeFileSync(blocked, ""); await sleep(300);
        if (text === null) rmSync(blocked); else writeFileSync(blocked, text);
        ok((await off("bob")) === 4403, `the file ${text === null ? "gone" : "with a bad line"}: nobody`);
      }
      ok(!s.logs.includes(askKey), "the key isn't in the log");
    });
    s.child.kill("SIGKILL");
    writeFileSync(blocked, "");
    // (the list is read every 2 s; here the last yes is good for longer than that, so that only the list can end a connection)
    const shut = await start({ ...by, TEST_TRUST_MS: "60000" });
    await at(shut.url, async () => {
      const bob = await raw(mint("bob"));
      down = true;
      writeFileSync(blocked, "everybody\n");
      ok((await within(bob.closed, 3000)) === 4403, "everybody shut out, with the site down: open connections too");
      ok((await ready(shut, "switched off")) === "503 not ready, logged: switched off", "  ...and /ready is 503");
      await ready(shut); await ready(shut); await sleep(100);
      ok(shut.logs.split('"ready":').length === 2, "  ...asked again and again, the log says it once");
    });
    down = false;
    shut.child.kill("SIGKILL");
    writeFileSync(blocked, "");
    // the site is asked again only by who dials (TEST_AGAIN_MS a minute), so that what a dial learns is seen alone
    const slow = await start({ ...by, TEST_KEEP_MS: "50", TEST_AGAIN_MS: "60000", TEST_TRUST_MS: "2000" });
    await at(slow.url, async () => {
      const t = Date.now(), first = await raw(mint("bob"));
      const ended = first.closed.then((code) => ({ code, ms: Date.now() - t }));
      await sleep(1200);
      const second = await raw(mint("bob"));
      await sleep(1200);
      ok(first.ws.readyState === 1 && second.ws.readyState === 1, "a new connection's yes counts for the open one too");
      const e = await within(ended, 3000);
      ok(e.code === 4503 && e.ms >= 3000 && e.ms < 3900, "  ...and without another, it ends when that yes is as old as it may be (3.2 s here), though the site isn't asked again before", e);
      const third = await raw(mint("ann"));
      await sleep(100);
      may.delete("ann");
      ok((await off("ann")) === 4402, "a new connection's no");
      down = true;
      ok((await within(third.closed, 1000)) === 4402, "  ...ends the open one with 4402 as well, though the site is down since");
      down = false;
      may.add("ann");
    });
    slow.child.kill("SIGKILL");
    // half of the day's bytes: one line, a restart in between or not
    const half = join(dir, "half.json"), MIB = 2 ** 20;
    writeFileSync(half, JSON.stringify({ day: new Date().toISOString().slice(0, 10), bytes: { zoe: 5 * MIB - 10 } }));
    let lines = 0;
    for (const go of [1, 2]) {
      const h = await start({ ...base, RELAY_TEST: "1", TEST_RESOLVE: '{"sink.test":"127.0.0.1"}', ALLOW_EXTRA: JSON.stringify({ "sink.test": [sink.address().port] }), MIB_PER_DAY: "10", USAGE_FILE: half });
      await at(h.url, async () => {
        const c = await raw(mint("ann"));
        c.ws.send(connectPkt(1, "sink.test", sink.address().port));
        c.ws.send(packet(2, 1, new Uint8Array(64)));
        await sleep(300);
        c.ws.close();
      });
      h.child.kill("SIGTERM");
      await until(() => h.exit !== undefined);
      lines += (h.logs.match(/halfOfTheDaysBytes/g) ?? []).length;
      if (go === 1) ok(lines === 1, "half of the day's bytes: the log says so", h.logs.slice(-300));
    }
    ok(lines === 1, "  ...once a day, after a restart too", lines);
    for (const [name, bad] of Object.entries({ "no ASK_URL": { ASK_URL: undefined }, "an http site": { ASK_URL: "http://site.example.com" }, "an http site on this machine outside a test": { RELAY_TEST: undefined }, "a path in ASK_URL": { ASK_URL: "https://site.example.com/x" }, "no ASK_KEY_FILE": { ASK_KEY_FILE: undefined }, "the tokens' own key": { ASK_KEY_FILE: join(dir, "key") }, "a key of 1,025 bytes": { ASK_KEY_FILE: join(dir, "long") }, "no BLOCKED_FILE": { BLOCKED_FILE: undefined }, "no MIB_PER_DAY": { MIB_PER_DAY: undefined }, "MIB_PER_DAY=0": { MIB_PER_DAY: "0" }, "ACCOUNTS_FILE too": { ACCOUNTS_FILE: file } })) {
      const x = await start(Object.fromEntries(Object.entries({ ...by, ...bad }).filter(([, v]) => v !== undefined)));
      ok(!x.url && x.exit === 1, `ACCOUNTS=site with ${name}: no start`, { exit: x.exit });
    }
    site.close(); site.closeAllConnections();
  }
  for (const [name, bad] of Object.entries({ "neither ACCOUNTS_FILE nor ACCOUNTS=any": { ACCOUNTS: "" }, "both": { ACCOUNTS_FILE: accounts }, "ACCOUNTS=ann": { ACCOUNTS: "ann" } })) {
    const x = await start({ ...base, ...bad }); ok(!x.url && x.exit === 1, `settings: ${name}: no start`, { exit: x.exit });
  }

  // PRODUCTION=1: with production's settings it gets as far as asking for systemd's socket; with any of these, not even there
  const prod = { PRODUCTION: "1", ACCOUNTS: undefined, KEY_FILE: join(dir, "key"), ACCOUNTS_FILE: file, USAGE_FILE: file, RELAY_NAME: "one.example.com", ORIGINS: "https://linux.example.com" };
  const says = async (more) => { const x = await start({ ...prod, ...more }); return x.url ? "listens" : x.logs; };
  ok(/systemd's socket only/.test(await says({})), "PRODUCTION: never on a port");
  writeFileSync(join(dir, "ask"), randomBytes(32).toString("base64"));
  const bySite = { ACCOUNTS: "site", ACCOUNTS_FILE: undefined, ASK_URL: "https://site.example.com", ASK_KEY_FILE: join(dir, "ask"), BLOCKED_FILE: file, MIB_PER_DAY: "10" };
  ok(/systemd's socket only/.test(await says(bySite)), "PRODUCTION with ACCOUNTS=site: as far as that too");
  for (const k of ["PROTO_KEY_FILE", "PROTO_ORIGIN", "RELAY_TEST", "TEST_RESOLVE", "INSTALL_HOSTS", "TOKEN_IN_URL", "LOG_BLOCKED", "ALLOW_EXTRA", "RELAY_KEY", "ACCOUNTS"])
    ok((await says({ [k]: k === "ACCOUNTS" ? "any" : "0" })).includes("not in production: " + k), `PRODUCTION with ${k}: no start, whatever its value`);
  for (const k of ["RELAY_NAME", "KEY_FILE", "ACCOUNTS_FILE", "USAGE_FILE"]) ok((await says({ [k]: undefined })).includes("production needs " + k), `PRODUCTION without ${k}: no start`);
  for (const o of ["http://linux.example.com", "https://localhost:41959", "https://dev.example.com", "https://linux-dev.example.com", "https://linux.example.com,http://localhost:41961"]) ok(/isn't production's/.test(await says({ ORIGINS: o })), `PRODUCTION with ORIGINS=${o}: no start`);

  symlinkSync(dir, join(dir, "current"));
  const direct = SERVER;
  SERVER = join(dir, "current", "server.mjs");
  const linked = await start(base);
  ok(!!linked.url, "started through a symbolic link, it listens");
  linked.child.kill("SIGKILL"); SERVER = direct;

  // a token is for one relay: its name is in the signed text
  const named = await start({ ...base, RELAY_NAME: "one.example.com" });
  await at(named.url, async () => {
    ok((await door(mint("a", 600, KEY, "one.example.com"), ORIGIN)) === 101, "RELAY_NAME: a token for this relay is taken");
    ok((await door(mint("a", 600, KEY, "two.example.com"), ORIGIN)) === 401 && (await door(mint("a"), ORIGIN)) === 401, "  ...one for another relay, or for none, is refused though the key is the same (401)");
  });
  named.child.kill("SIGKILL");

  // the token travels as a subprotocol; in the address only where DEV's older page needs it
  const url = await start({ ...base, TOKEN_IN_URL: "1" }), strict = await start(base);
  const inUrl = (r) => new Promise((res) => { const w = new WebSocket(`${r}?t=${encodeURIComponent(mint("a"))}`, { headers: { Origin: ORIGIN } }); w.onopen = () => { w.close(); res(true); }; w.onerror = () => res(false); });
  ok((await inUrl(strict.url)) === false && (await inUrl(url.url)) === true, "a token in the address is refused, but with TOKEN_IN_URL=1");
  const both = new WebSocket(strict.url, { protocols: ["sagebrush-wisp.v1", "t." + mint("a")], headers: { Origin: ORIGIN } });
  await new Promise((res) => (both.onopen = both.onerror = res));
  ok(both.readyState === 1 && both.protocol === "sagebrush-wisp.v1", "the relay's answer names the protocol, not the token", both.protocol);
  both.close();
  // (the header by hand: only one token, not too long, and with the protocol's name)
  const offer = (value) => new Promise((res) => { const k = net.connect(Number(new URL(strict.url).port), "127.0.0.1", () => k.write(`GET / HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nSec-WebSocket-Protocol: ${value}\r\n\r\n`)); k.once("data", (b) => { k.destroy(); res(b.toString("latin1")); }); k.on("error", () => res("")); });
  const good = mint("a"), secret = good.split(".")[2];
  const first = await offer(`sagebrush-wisp.v1, t.${good}`);
  ok(/^HTTP\/1\.1 101/.test(first) && !first.includes(secret), "one token: let in, and nothing in the answer has it");
  for (const [what, v] of Object.entries({ "two tokens": `sagebrush-wisp.v1, t.${good}, t.${good}`, "a token without the protocol's name": `t.${good}`, "an overlong header": `sagebrush-wisp.v1, t.${good}, ${"x".repeat(200)}`, "no token": "sagebrush-wisp.v1" }))
    { const a = await offer(v); ok(/^HTTP\/1\.1 401/.test(a) && !a.includes(secret), `${what}: refused (401)`, a.split("\r\n")[0]); }
  ok(!strict.logs.includes(secret), "no refusal leaves the token in the log");
  ok(![strict, url].some((x) => /\bt\.a\.|\?t=/.test(x.logs)), "no token in either log");
  strict.child.kill("SIGKILL"); url.child.kill("SIGKILL");

  for (const text of ["[1]", "null", "", '{"day":"typo","bytes":{"a":17}}', '{"day":"2026-01-01","bytes":[17]}', '{"day":"2026-01-01","bytes":{"a":-1}}']) {
    writeFileSync(file, text);
    const spoiled = await start({ ...base, USAGE_FILE: file });
    ok(!spoiled.url && spoiled.exit === 1, `a usage file with ${JSON.stringify(text)}: no start`);
  }
  source.close();
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
