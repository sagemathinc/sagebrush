// ci: web-sync.11 order=77
// More than 1,024 busy streams at once: the relay's event loop goes on to others in between, and every stream comes whole.
// It counts the events of a turn, not time, so a busy computer changes nothing.
//   node web/cloud/wisp/test-many.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
const until = async (f, ms = 60_000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(10); return !!f(); };

const CLIENTS = 320, STREAMS = 4, ALL = CLIENTS * STREAMS, SIZE = 251 * 4096;
const dir = mkdtempSync(join(tmpdir(), "relay-many-"));
let child;
process.on("exit", () => { child?.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) if (existsSync(join(here, f))) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));
// (in the relay: the most events one turn of its loop has handled, by libuv's own count, said when it rises)
writeFileSync(join(dir, "turns.mjs"), `import { performance } from "node:perf_hooks";
let before = 0, most = 0;
const turn = () => { const n = performance.nodeTiming.uvMetricsInfo.events; if (n - before > most) console.log("most events " + (most = n - before)); before = n; setTimeout(() => setImmediate(turn), 0); };
turn();`);

// (each host waits until all are connected, then sends 1 MB and its end; the byte at i says where it is)
const PATTERN = Buffer.alloc(SIZE, Buffer.from(Array.from({ length: 251 }, (_, i) => i))), hosts = [];
const host = net.createServer((k) => { k.on("error", () => {}); hosts.push(k); });
await new Promise((r) => host.listen(0, "127.0.0.1", 4096, r));
const port = host.address().port, KEY = randomBytes(32), ORIGIN = "https://test.page";
let logs = "";
child = spawn(process.execPath, ["--import", join(dir, "turns.mjs"), join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN,
  CONNECTIONS: "1000", MIB_PER_ACCOUNT_PER_DAY: "1000000", ALLOW_EXTRA: JSON.stringify({ "many.test": [port] }), TEST_RESOLVE: '{"many.test":"127.0.0.1"}' } });
for (const o of [child.stdout, child.stderr]) o.on("data", (x) => (logs += x));
await until(() => logs.includes('"listening"') || child.exitCode !== null);
if (!logs.includes('"listening"')) throw new Error("the relay didn't start: " + logs.slice(-500));
const url = `ws://127.0.0.1:${/"listening":(\d+)/.exec(logs)[1]}/`;

let whole = 0, wrong = 0, ended = 0, closed = 0;
const name = Buffer.from("many.test");
const clients = await Promise.all(Array.from({ length: CLIENTS }, async (_, i) => {
  const m = `u${i >> 2}.${Math.floor(Date.now() / 1000) + 600}`, w = new WS(url, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", KEY).update(m).digest("base64url")], { origin: ORIGIN, perMessageDeflate: false }), at = {};
  w.on("error", () => {}); w.on("close", () => closed++);
  w.on("message", (b) => {
    const id = b.readUInt32LE(1), from = at[id] ?? 0;
    if (b[0] === 2) { const p = b.subarray(5); if (!p.equals(PATTERN.subarray(from, from + p.length))) wrong++; at[id] = from + p.length; }
    if (b[0] === 4) { ended++; if (from === SIZE) whole++; }
  });
  await until(() => w.readyState === 1 || w.readyState === 3);
  for (let id = 1; id <= STREAMS; id++) { const p = Buffer.alloc(8 + name.length); p[0] = 1; p.writeUInt32LE(id, 1); p[5] = 1; p.writeUInt16LE(port, 6); name.copy(p, 8); w.send(p); }
  return w;
}));
ok(await until(() => hosts.length === ALL || closed), "all streams are open", { open: hosts.length, of: ALL, closed });
// (a quarter of the clients don't read at first, so their streams wait for that as well as for their turn)
const later = clients.slice(0, CLIENTS / 4);
for (const w of later) w.pause();
// (the relay stands still until every host has sent what the system takes, so that all are ready at once)
child.kill("SIGSTOP");
for (const k of hosts) k.end(PATTERN);
await sleep(300);
child.kill("SIGCONT");
await until(() => ended === ALL * 3 / 4 || closed);
ok(whole === ALL * 3 / 4, "the streams of those who read come whole", { whole, ended, closed });
for (const w of later) w.resume();
ok(await until(() => ended === ALL || closed) && whole === ALL && !wrong && !closed, "and then all others, in order, with nobody closed", { whole, ended, wrong, closed });
const most = Math.max(...[...logs.matchAll(/most events (\d+)/g)].map((m) => +m[1]));
// (a few rounds of 1,024)
ok(most > 0 && most < 7 * 1024, "one turn of the event loop handles a few thousand events at most", { most });
if (process.env.SHOW) console.log({ most });
for (const w of clients) w.terminate();
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of many busy streams passed`);
process.exit(failures ? 1 : 0);
