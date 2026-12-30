// ci: web-sync.11 order=75
// Many clients that don't read, all at once: what the relay keeps for all of them together stays within HELD_MIB, none of them
// is closed for it, somebody who reads gets everything meanwhile, and one that reads again goes on where it was.  And a client
// that sends pings and never reads the answers.
//   node web/cloud/wisp/test-held.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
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
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));

// (hosts: one sends without end, one 30 MB and its end; the byte at i says where it is)
const PATTERN = Buffer.alloc(251 * 4096, Buffer.from(Array.from({ length: 251 }, (_, i) => i))), SIZE = PATTERN.length * 30;
const listen = async (f) => { const s = net.createServer((k) => { k.on("error", () => {}); f(k); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s.address().port; };
let sent = 0;
const endless = await listen((k) => { const more = () => { while (!k.destroyed && k.write(PATTERN)) sent++; sent++; }; k.on("drain", more); more(); });
const whole = await listen((k) => { for (let i = 0; i < 30; i++) k.write(PATTERN); k.end(); });

const KEY = randomBytes(32), ORIGIN = "https://test.page", HELD = 16, DEAF = 24;
let logs, url;
async function start() {
  logs = "";
  child = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN, HELD_MIB: String(HELD),
  MIB_PER_ACCOUNT_PER_DAY: "1000000", ALLOW_EXTRA: JSON.stringify({ "endless.test": [endless], "whole.test": [whole] }), TEST_RESOLVE: '{"endless.test":"127.0.0.1","whole.test":"127.0.0.1"}' } });
  for (const o of [child.stdout, child.stderr]) o.on("data", (x) => (logs += x));
  await until(() => logs.includes('"listening"') || child.exitCode !== null);
  if (!logs.includes('"listening"')) throw new Error("the relay didn't start: " + logs.slice(-500));
  url = `ws://127.0.0.1:${/"listening":(\d+)/.exec(logs)[1]}/`;
}
/** ends the relay; the most that ever waited in it, in MiB */
async function stop() {
  child.kill("SIGTERM");
  await until(() => child.exitCode !== null);
  return Number(/"mostWaitingMiB":([\d.]+)/.exec(logs)?.[1]);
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
const deaf = await Promise.all(Array.from({ length: DEAF }, async (_, i) => { const c = await dial("deaf" + (i >> 2)); c.ws._socket.pause(); for (const id of [1, 2]) c.connect(id, "endless.test", endless); return c; }));
// (until the hosts can send no more)
let was = -1; while (was !== sent) { was = sent; await sleep(500); }
ok(logs.includes('"manyDontRead"'), "1a many clients that don't read: the log says so", logs.slice(-300));

const reader = await dial("reader");
reader.connect(1, "whole.test", whole);
await until(() => reader.ends[1] !== undefined || reader.closed !== null);
ok(reader.good[1] === SIZE, "1b somebody who reads gets a whole download meanwhile", { got: reader.good[1], of: SIZE, closed: reader.closed });

const one = deaf[0], had = one.good[1] ?? 0;
one.ws._socket.resume();
ok(await until(() => one.good[1] > had + SIZE && one.good[2] > SIZE), "1c one that reads again goes on, with every byte in its place", one.good);
one.ws._socket.pause();
ok(!logs.includes('"relay":"use"'), "1d nobody was closed", logs.slice(-300));

// (all of them go, and as many come again)
for (const c of deaf) c.ws.terminate();
await until(() => logs.split('"relay":"use"').length > DEAF);
const said = () => logs.split('"manyDontRead"').length - 1, before = said();
await Promise.all(Array.from({ length: DEAF }, async (_, i) => { const c = await dial("again" + (i >> 2)); c.ws._socket.pause(); for (const id of [1, 2]) c.connect(id, "endless.test", endless); }));
ok(await until(() => said() > before, 10_000), "1f what waited for those who have gone is given back: there was room again, until it is tight once more", { before, now: said() });
const most = await stop();
// (64 KiB is allowed in any case, and one more read may be under way: for each connection)
ok(most > HELD / 2 && most <= HELD + (DEAF + 1) * 0.13, `1e what waited for all of them: at most ${HELD} MiB, where 4 MiB each would be ${DEAF * 4}`, most);
// ---- a client that sends pings without end and reads nothing: the answers wait, and then its pings aren't read any more
for (const size of [125, 0]) {
  await start();
  const c = await dial("pings"), k = c.ws._socket, ping = Buffer.concat([Buffer.from([0x89, 0x80 | size, 0, 0, 0, 0]), Buffer.alloc(size)]), many = Buffer.alloc(ping.length * Math.floor(65_536 / ping.length), ping);
  k.pause();
  let out = 0, still = Date.now();
  // (64 MiB of them, unless nothing has gone out for a second: then the relay reads no more)
  while (out < 64 << 20 && Date.now() - still < 1000) {
    if (k.writableLength < 1 << 20) { k.write(many, () => { out += many.length; still = Date.now(); }); }
    await sleep(0);
  }
  const what = `2 pings of ${size} bytes: `;
  ok(out < 32 << 20 && c.closed === null, what + "the relay stops reading them, and closes nobody", { sentMiB: out / 2 ** 20, closed: c.closed });
  // (once it is stopped while the client is still deaf, so that only pings have been answered; once the client reads again)
  if (size) {
    const waited = await stop();
    ok(waited > 0 && waited <= 1, what + "the answers that wait are counted, and few", waited);
  } else {
    k.resume();
    c.connect(1, "whole.test", whole);
    ok(await until(() => c.ends[1] !== undefined) && c.good[1] === SIZE, what + "when the client reads again it goes on", c.good[1]);
    await stop();
  }
}
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of many clients that don't read passed`);
process.exit(failures ? 1 : 0);
