// ci: web-sync.11 order=76
// Many tiny frames from one client (pings, pongs, empty packets, streams that are refused, a message in pieces): it alone is
// slowed, or ended, while others are served; and what an ordinary client sends never meets that bound.
//   node web/cloud/wisp/test-floods.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// (ws: this folder's own when installed, else the site's, which CI installs)
const wsDir = (() => {
  for (const at of [join(here, "package.json"), join(here, "../site/package.json")])
    try { return dirname(createRequire(at).resolve("ws/package.json")); } catch {}
  throw new Error("ws isn't installed: npm ci --ignore-scripts, here or in web/cloud/site");
})();
const WS = createRequire(import.meta.url)(wsDir);
let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30_000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(10); return !!f(); };

const dir = mkdtempSync(join(tmpdir(), "relay-held-"));
let child;
process.on("exit", () => { child?.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) if (existsSync(join(here, f))) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));

// (a host that sends 30 MB and its end; the byte at i says where it is)
const PATTERN = Buffer.alloc(251 * 4096, Buffer.from(Array.from({ length: 251 }, (_, i) => i))), SIZE = PATTERN.length * 30;
const listen = async (f) => { const s = net.createServer((k) => { k.on("error", () => {}); f(k); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s.address().port; };
const whole = await listen((k) => { for (let i = 0; i < 30; i++) k.write(PATTERN); k.end(); });

const KEY = randomBytes(32), ORIGIN = "https://test.page";
let logs, url;
async function start(more = {}) {
  logs = "";
  child = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN,
  MIB_PER_ACCOUNT_PER_DAY: "1000000", ALLOW_EXTRA: JSON.stringify({ "whole.test": [whole], ...Object.fromEntries(Object.entries(more).map(([h, p]) => [h, [p]])) }), TEST_RESOLVE: JSON.stringify(Object.fromEntries(["whole.test", ...Object.keys(more)].map((h) => [h, "127.0.0.1"]))) } });
  for (const o of [child.stdout, child.stderr]) o.on("data", (x) => (logs += x));
  await until(() => logs.includes('"listening"') || child.exitCode !== null);
  if (!logs.includes('"listening"')) throw new Error("the relay didn't start: " + logs.slice(-500));
  url = `ws://127.0.0.1:${/"listening":(\d+)/.exec(logs)[1]}/`;
}
await start();
/** a client; good: the bytes of each stream so far, or -1 once one was out of place */
async function dial(acct) {
  const m = `${acct}.${Math.floor(Date.now() / 1000) + 600}`, ws = new WS(url, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", KEY).update(m).digest("base64url")], { origin: ORIGIN, perMessageDeflate: false });
  const c = { ws, good: {}, ends: {}, closed: null };
  ws.on("message", (b) => {
    const id = b.readUInt32LE(1), at = c.good[id] ?? 0;
    if (b[0] === 4) c.ends[id] = b[5];
    if (b[0] !== 2 || at < 0) return;
    const p = b.subarray(5), from = at % 251;
    c.good[id] = p.equals(PATTERN.subarray(from, from + p.length)) ? at + p.length : -1;
  });
  ws.on("error", () => {}); ws.on("close", (code) => (c.closed = code));
  await until(() => ws.readyState === 1 || c.closed !== null);
  c.connect = (id, host, port) => { const h = Buffer.from(host), p = Buffer.alloc(8 + h.length); p[0] = 1; p.writeUInt32LE(id, 1); p[5] = 1; p.writeUInt16LE(port, 6); h.copy(p, 8); ws.send(p); };
  return c;
}

// ---- a client that has had its turn is left alone for a while, so what the relay takes from it in a time is bounded
const refused = Buffer.concat([Buffer.from([1, 7, 0, 0, 0, 1, 0xbb, 1]), Buffer.from("no.example")]), masked = (op, p) => Buffer.concat([Buffer.from([op, 0x80 | p.length, 0, 0, 0, 0]), p]);
const flood = async (unit, ms, first) => {
  const c = await dial("flood"), k = c.ws._socket, many = Buffer.alloc(unit.length * Math.floor(65_536 / unit.length), unit);
  k.removeAllListeners("data"); let back = 0; k.on("data", (b) => { back += b.length; });
  // (the relay's write calls so far)
  const calls = () => Number(/syscw: (\d+)/.exec(readFileSync(`/proc/${child.pid}/io`, "utf8"))[1]), before = calls();
  let out = 0; const go = () => { while (!k.destroyed && k.write(many, () => (out += many.length))); }; k.on("drain", go); if (first) k.write(first); go();
  const t = Date.now(); await until(() => Date.now() - t > ms || c.closed !== null || k.destroyed);
  const r = { packets: out / unit.length, back, writes: calls() - before, ms: Date.now() - t, gone: k.destroyed }; k.destroy(); return r;
};
for (const [what, unit, answer, first] of [["pings", masked(0x89, Buffer.alloc(0)), 2], ["pongs nobody asked for", masked(0x8a, Buffer.alloc(0)), 0], ["hosts that aren't listed", masked(0x82, refused), 8],
  ["empty data packets", masked(0x82, Buffer.from([2, 9, 0, 0, 0])), 0], ["pings between the pieces of a message", masked(0x89, Buffer.alloc(0)), 2, masked(0x02, Buffer.alloc(0))],
  ["messages of a thousand empty pieces", Buffer.concat([masked(0x02, Buffer.from([2, 9, 0, 0, 0])), Buffer.alloc(6 * 1000, masked(0x00, Buffer.alloc(0))), masked(0x80, Buffer.alloc(0))]), 0]]) {
  const f = await flood(unit, 1200, first);
  // (at most a few reads of 64 KiB for each rest of 50 ms, and what the system keeps for the socket)
  const most = (f.ms / 50 + 1) * 3 * 65_536 / unit.length + (8 << 20) / unit.length;
  ok(!f.gone && f.packets < most, `1 a flood of ${what}: each time it has had its turn it rests, and it isn't closed`, { ...f, most });
  if (answer) ok(f.back > 0 && f.writes < f.back / answer / 20, `1 ...and ${what} are answered, many in one write`, f);
}
const c = await dial("pieces"), k = c.ws._socket;
k.write(masked(0x02, Buffer.alloc(0)));
const beside = await dial("beside"), many = Buffer.alloc(6 * 10_000, masked(0x00, Buffer.alloc(0)));
for (let i = 0; i < 20; i++) k.write(many);
ok(await until(() => c.closed !== null && logs.includes('"why":"frames without content"'), 10_000), "2 a message in empty pieces without end: closed", c.closed);
beside.connect(1, "whole.test", whole);
ok(await until(() => beside.ends[1] !== undefined || beside.closed !== null) && beside.good[1] === SIZE, "2 ...it alone: another client's download comes whole", { got: beside.good[1], closed: beside.closed });
// ---- an upload whose packets come in pieces, all with content: whole, however it is cut
{
  const HEAD = Buffer.from([2, 1, 0, 0, 0]);
  /** the largest packet, in pieces of `size` bytes, each with a header of 6 bytes or (long) of 14, and a ping after every `ping` of them */
  const packet = (size, { ping = 0, long = false } = {}) => {
    const all = Buffer.concat([HEAD, PATTERN.subarray(0, 65_536)]), parts = [];
    for (let at = 0, n = 1; at < all.length; at += size, n++) {
      const p = all.subarray(at, at + size), last = at + size >= all.length, op = (at ? 0 : 2) | (last ? 0x80 : 0);
      const h = Buffer.alloc(long ? 14 : p.length < 126 ? 6 : 8); h[0] = op;
      if (long) { h[1] = 0xff; h.writeUInt32BE(p.length, 6); } else if (p.length < 126) h[1] = 0x80 | p.length; else { h[1] = 0xfe; h.writeUInt16BE(p.length, 2); }
      parts.push(h, p);
      if (ping && n % ping === 0) parts.push(masked(0x89, Buffer.alloc(100)));
    }
    return Buffer.concat(parts);
  };
  for (const [what, bytes, times, cut] of [["550 packets of 32 pieces", packet(2049), 550, 65_536], ["the same, cut at odd places", packet(2049), 550, 40_009], ["packets in pieces of one byte", packet(1), 6, 65_536],
    ["packets in pieces of one byte with the longest header, cut at odd places", packet(1, { long: true }), 3, 40_009], ["pings between pieces of one byte", packet(1, { long: true, ping: 2 }), 2, 65_536]]) {
    let got = 0, wrong = false;
    const sink = await listen((s) => { s.on("data", (b) => { for (let at = 0; at < b.length;) { const from = got % 65_536, n = Math.min(b.length - at, 65_536 - from); if (!b.subarray(at, at + n).equals(PATTERN.subarray(from, from + n))) wrong = true; at += n; got += n; } }); });
    child.kill("SIGKILL"); await start({ "sink.test": sink });
    const u = await dial("upload"), k = u.ws._socket; let credit = 8; u.ws.on("message", (b) => { if (b[0] === 3 && b.readUInt32LE(1) === 1) credit += b.readUInt32LE(5); });
    u.connect(1, "sink.test", sink);
    // (by the relay's credit, 8 packets and then what it adds, as a client does; cut: how many bytes go in one write)
    const t = Date.now();
    for (let i = 0; i < times && u.closed === null; i++) {
      if (!(await until(() => credit > 0 || u.closed !== null))) break;
      credit--; for (let at = 0; at < bytes.length && !k.destroyed; at += cut) k.write(bytes.subarray(at, at + cut));
    }
    ok(await until(() => got === times * 65_536 || u.closed !== null) && got === times * 65_536 && !wrong && u.closed === null, `5 ${what}: the upload comes whole`, { got: got / 65_536, of: times, closed: u.closed, wrong, ms: Date.now() - t });
    if (process.env.TIMES) console.log(what, Date.now() - t, "ms");
    u.ws.terminate();
  }
  child.kill("SIGKILL"); await start();
}
// (what an ordinary client does: big packets, small ones, a packet in a few pieces)
const o = await dial("ordinary"); let pongs = 0; o.ws.on("pong", () => pongs++);
const big = Buffer.alloc(5 + 65_536), oneByte = Buffer.alloc(6); big[0] = oneByte[0] = 2; big[1] = oneByte[1] = 9;
for (let i = 0; i < 100; i++) { o.ws.ping(); o.ws.send(big); o.ws.send(oneByte); for (let j = 0; j < 8; j++) o.ws.send(big.subarray(j * 8192, j === 7 ? undefined : (j + 1) * 8192), { fin: j === 7, binary: true }); }
o.connect(1, "whole.test", whole);
ok(await until(() => o.ends[1] !== undefined || o.closed !== null) && o.good[1] === SIZE && pongs === 100, "3 many big packets, small ones, some in pieces, and a hundred keep-alive pings: each is answered, nothing is closed, and a download comes whole", { closed: o.closed, got: o.good[1], pongs });
// ---- others meanwhile: four clients with pings, four that ask for hosts that aren't listed
{
  const other = await dial("other"), busy = await Promise.all(Array.from({ length: 8 }, (_, i) => dial("busy" + (i >> 2)))), all = [];
  for (const [i, f] of busy.entries()) {
    const k = f.ws._socket, unit = masked(i < 4 ? 0x89 : 0x82, i < 4 ? Buffer.alloc(0) : refused), many = Buffer.alloc(unit.length * Math.floor(65_536 / unit.length), unit);
    k.removeAllListeners("data"); k.on("data", () => {}); const go = () => { while (!k.destroyed && k.write(many)); }; k.on("drain", go); go();
    all.push(k);
  }
  other.connect(1, "whole.test", whole);
  const health = url.replace("ws:", "http:") + "health", took = [];
  for (let i = 0; i < 30; i++) { const t = performance.now(); await fetch(health, { signal: AbortSignal.timeout(1000) }).then((r) => r.text(), () => {}); took.push(performance.now() - t); await sleep(20); }
  took.sort((a, b) => a - b);
  // (a few ms on a quiet computer; the bound leaves room for a very busy one)
  ok(took[15] < 500, "4 /health answers meanwhile, at once", { median: took[15], slowest: took[29] });
  ok(await until(() => other.ends[1] !== undefined || other.closed !== null) && other.good[1] === SIZE, "4 ...somebody else's download comes whole", { got: other.good[1], closed: other.closed });
  ok(all.every((k) => !k.destroyed), "4 ...and those eight are slowed, not closed");
  for (const k of all) k.destroy();
}
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of many tiny frames passed`);
process.exit(failures ? 1 : 0);
