// The relay under many clients at once: some that read and some that don't, each downloading without end.  It reports the
// relay's memory, whether the readers still got their bytes, and how late the relay answers /health meanwhile.
//
//   node load.mjs [--clients 200] [--deaf 0.5] [--streams 4] [--seconds 30]
//       starts server.mjs here, with a source of bytes on this machine
//   RELAY=wss://... KEY_FILE=... ORIGIN=https://... TARGET=host:port node load.mjs ...
//       against another address (through a proxy, say); TARGET must be on that relay's list and send bytes unasked, and its
//       memory must be watched there, and in its log whether clients that don't read were cut off (they can't see it).
//       Never point it at someone else's server
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i < 0 ? dflt : Number(process.argv[i + 1]); };
const CLIENTS = arg("clients", 200), DEAF = Math.round(CLIENTS * arg("deaf", 0.5)), STREAMS = arg("streams", 4), SECONDS = arg("seconds", 30);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MiB = (n) => +(n / 2 ** 20).toFixed(1);

const failed = {};
const no = (why) => (failed[why] = (failed[why] ?? 0) + 1);
let going = true;

let { RELAY, TARGET } = process.env, child, key, origin = process.env.ORIGIN;
if (RELAY) key = Buffer.from(readFileSync(process.env.KEY_FILE, "utf8").trim(), "base64");
else {
  const block = Buffer.alloc(256 * 1024);
  const source = net.createServer((k) => { const more = () => { while (!k.destroyed && k.write(block)); }; k.on("drain", more); k.on("error", () => {}); more(); });
  await new Promise((r) => source.listen(0, "127.0.0.1", r));
  TARGET = `source.test:${source.address().port}`;
  key = randomBytes(32); origin = "https://load.test";
  child = spawn(process.execPath, [fileURLToPath(new URL("server.mjs", import.meta.url))], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, RELAY_TEST: "1", ACCOUNTS: "any",
    PORT: "0", RELAY_KEY: key.toString("base64"), ORIGINS: origin, CONNECTIONS: String(CLIENTS), MIB_PER_ACCOUNT_PER_DAY: String(2 ** 30),
    TEST_RESOLVE: '{"source.test":"127.0.0.1"}', ALLOW_EXTRA: JSON.stringify({ "source.test": [source.address().port] }) } });
  process.on("exit", () => child.kill("SIGKILL"));
  let log = "";
  // (a client that doesn't read can't see that it was cut off, so the ends are counted from the relay's own lines)
  let rest = "";
  child.stdout.on("data", (b) => {
    if (log.length < 10_000) log += b;
    const lines = (rest + b).split("\n");
    rest = lines.pop();
    for (const l of lines) if (going && l.includes('"relay":"use"')) { const { account, why } = JSON.parse(l); no(`ended: ${why}${account.startsWith("deaf-") ? " (doesn't read)" : ""}`); }
  });
  while (!log.includes('"listening"')) { if (child.exitCode !== null) throw new Error("the relay didn't start"); await sleep(50); }
  RELAY = `ws://127.0.0.1:${/"listening":(\d+)/.exec(log)[1]}/`;
}
const rss = () => { try { return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, "utf8"))[1]) * 1024; } catch { return NaN; } };
const name = process.env.RELAY_NAME ? process.env.RELAY_NAME + "\n" : "";
const mint = (acct) => { const e = Math.floor(Date.now() / 1000) + 600; return `${acct}.${e}.${createHmac("sha256", key).update(`${name}${acct}.${e}`).digest("base64url")}`; };
const [host, port] = TARGET.split(":");
const connect = (id) => { const h = Buffer.from(host), b = Buffer.alloc(8 + h.length); b[0] = 1; b.writeUInt32LE(id, 1); b[5] = 1; b.writeUInt16LE(Number(port), 6); h.copy(b, 8); return b; };

const before = child ? rss() : NaN, got = [], clients = [];
await Promise.all(Array.from({ length: CLIENTS }, async (_, i) => {
  const deaf = i < DEAF, w = new WebSocket(RELAY, ["sagebrush-wisp.v1", "t." + mint((deaf ? "deaf-" : "load-") + (i >> 2))], { headers: { Origin: origin }, perMessageDeflate: false });
  clients.push(w);
  if (!deaf) got[i] = 0;
  await new Promise((r) => { w.once("open", r); w.once("error", (e) => { no(e.message); r(); }); });
  w.on("error", () => {});
  if (w.readyState !== 1) return;
  if (!child) w.on("close", (code) => { if (going) no(`closed ${code}`); });
  if (deaf) w._socket.pause(); else w.on("message", (m) => { if (m[0] === 2) got[i] += m.length - 5; });
  for (let s = 1; s <= STREAMS; s++) w.send(connect(s));
}));
const health = new URL("health", RELAY.replace(/^ws/, "http")).href;
let peak = 0, slowest = 0;
for (const t0 = Date.now(); Date.now() - t0 < SECONDS * 1000; await sleep(200)) {
  const t = Date.now();
  if (!(await fetch(health).then((r) => r.ok, () => false))) no("/health");
  slowest = Math.max(slowest, Date.now() - t);
  if (child) peak = Math.max(peak, rss());
}
going = false;
const readers = got.filter((n) => n !== undefined).sort((a, b) => a - b);
console.log(JSON.stringify({ clients: CLIENTS, dontRead: DEAF, streams: STREAMS, seconds: SECONDS,
  relayMiB: child ? { before: MiB(before), peak: MiB(peak), perClient: MiB((peak - before) / CLIENTS) } : "watch it there",
  readersMiB: readers.length ? { all: MiB(readers.reduce((a, b) => a + b, 0)), least: MiB(readers[0]), median: MiB(readers[readers.length >> 1]) } : null,
  slowestHealthMs: slowest, failed }));
for (const w of clients) w.terminate();
process.exit(0);
