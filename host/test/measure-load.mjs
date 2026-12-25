// How a host holds up while its agents' own programs keep the machine busy: how long a call and a message take to be
// answered, how late a turn starts, and what becomes of the host when one of those programs takes all the memory. The
// host runs in a box of its own (a systemd user unit: 2 cores, 2 GB by default), so the machine around it stays free;
// what loads the box is started by an agent on the host, as it would be. Linux with a systemd user manager only.
//   bun host/test/measure-load.mjs [--tree <another checkout's folder>] [--cpus 2] [--mem 2G] [--plain] [--busy 64]
//   --tree: measure that checkout's host (to compare); --plain: a unit as an older install wrote it (no Delegate)
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { newDevice, pairedClient } from "./client.mjs";
import { cleanup, freePort, tempHome, until } from "./kit.mjs";

const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const tree = opt("tree", new URL("../..", import.meta.url).pathname), cpus = Number(opt("cpus", 2)), mem = opt("mem", "2G"), busy = Number(opt("busy", 64)), plain = process.argv.includes("--plain");
// (the machine's last ones, for the box and nothing of ours outside it)
const cores = `${availableParallelism() - cpus}-${availableParallelism() - 1}`;
const home = tempHome(), dir = join(home, "state"), work = join(home, "work"), unit = `sb-load-${process.pid}`, port = await freePort();
const STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(work, { recursive: true });
const ctl = (...a) => spawnSync("systemctl", ["--user", ...a], { encoding: "utf8" }).stdout?.trim();
const journal = () => spawnSync("journalctl", ["--user", "-u", unit, "-n", "60", "--no-pager", "-o", "cat"], { encoding: "utf8" }).stdout ?? "";
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };
const line = (what, xs) => console.log(`${what}: median ${pct(xs, 0.5)} ms, 95% ${pct(xs, 0.95)} ms, worst ${pct(xs, 1)} ms (${xs.length})`);

// a program that keeps `share` of what memory it may have, and goes on touching it (0: as much as it can get)
const EATER = join(home, "eat.mjs");
writeFileSync(EATER, `import { readFileSync, writeFileSync } from "node:fs";
const share = Number(process.argv[2]), base = "/sys/fs/cgroup" + readFileSync("/proc/self/cgroup", "utf8").trim().split("::")[1];
const num = (f) => { try { return Number(readFileSync(f, "utf8")); } catch { return NaN; } };
let at = base, tops = [];
while (at.length > "/sys/fs/cgroup".length) { if (num(at + "/memory.max") > 0) tops.push(at); at = at.slice(0, at.lastIndexOf("/")); }
const full = () => share > 0 && tops.some((t) => num(t + "/memory.current") >= share * num(t + "/memory.max"));
const held = [];
let told = false;
for (;;) { if (!full()) held.push(Buffer.alloc(8 << 20, 1)); else { if (!told) { told = true; writeFileSync(process.argv[3], ""); } for (const b of held) for (let i = 0; i < b.length; i += 4096) b[i]++; await new Promise((r) => setTimeout(r, 50)); } }
`);

const env = { SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_HOST_SERVICE: "1", PATH: process.env.PATH, HOME: home };
const args = ["--user", "-q", `--unit=${unit}`, "-p", `MemoryMax=${mem}`, "-p", "MemorySwapMax=0", "-p", "Restart=always", "-p", "RestartSec=2", "-p", "RuntimeMaxSec=600"];
// (as service.ts writes the unit)
if (!plain) { args.push("-p", "Delegate=yes", "-p", "OOMPolicy=continue"); env.SB_HOST_CGROUP = "1"; }
for (const [k, v] of Object.entries(env)) args.push(`--setenv=${k}=${v}`);
const up = spawnSync("systemd-run", [...args, "taskset", "-c", cores, process.execPath, join(tree, "host/src/cli.ts"), "run", "--dir", dir, "--work", work, "--port", String(port), "--name", "load"], { encoding: "utf8" });
if (up.status !== 0) { console.error(up.stderr); process.exit(2); }
process.on("exit", () => { spawnSync("systemctl", ["--user", "stop", unit]); spawnSync("systemctl", ["--user", "reset-failed", unit]); });

const { adminCall } = await import("../src/release/ask.ts");
const link = await until(() => adminCall(dir, "pair").catch(() => null), 30_000);
if (!link) { console.error("no host", journal().slice(-1200)); process.exit(2); }
const q = new URLSearchParams(link.link.split("#")[1]), device = newDevice();
const at = { url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device };
let c = (await pairedClient(at, { code: q.get("pair") })).client;
const call = (m, p = {}, ms = 60_000) => c.call(m, p, ms);
const pid = () => Number(ctl("show", unit, "-p", "MainPID", "--value"));
const started = pid();

async function round(what) {
  const calls = [], sends = [], starts = [];
  for (let i = 0; i < 8; i++) {
    const chat = (await call("chat.create", { agent: "claude" })).result?.conversation?.id;
    for (let j = 0; j < 8; j++) { const t = performance.now(); const r = await call("chat.list", {}); calls.push(r.result ? performance.now() - t : 60_000); await sleep(40); }
    const t = performance.now(), r = await call("chat.send", { conversation: chat, id: `m${i}-${what}`, text: "hello" });
    sends.push(r.result ? performance.now() - t : 60_000);
    const done = await until(() => c.notes.find((n) => n.method === "chat.event" && JSON.stringify(n).includes(chat) && JSON.stringify(n).includes("turn_finished")), 60_000, 20);
    starts.push(done ? performance.now() - t : 60_000);
    if (done && !JSON.stringify(done).includes('"completed"')) console.log(`  a turn failed: ${JSON.stringify(done).slice(0, 300)}`);
  }
  line(`${what}: a call`, calls); line(`${what}: message taken`, sends); line(`${what}: turn done`, starts);
}
await round("idle");
const hog = (await call("chat.create", { agent: "claude" })).result.conversation.id;
await call("chat.send", { conversation: hog, id: "hog", text: `sh ${process.execPath} ${EATER} 0.95 ${home}/full & until [ -e ${home}/full ]; do sleep 0.1; done; i=0; while [ $i -lt ${busy} ]; do (while :; do :; done) & i=$((i+1)); done; wait` });
await until(() => existsSync(join(home, "full")), 60_000); await sleep(2000);
const cg = `/sys/fs/cgroup${ctl("show", unit, "-p", "ControlGroup", "--value")}`;
const num = (f) => { try { return Number(readFileSync(f, "utf8")); } catch { return NaN; } };
console.log(`busy: ${busy} processes; memory ${Math.round((100 * num(join(cg, "memory.current"))) / num(join(cg, "memory.max")))}% of ${mem}`);
await round("busy");
await call("chat.interrupt", { conversation: hog }); await sleep(1500);

// one program that takes all the memory there is
await call("chat.send", { conversation: hog, id: "all", text: `sh exec ${process.execPath} ${EATER} 0` });
const over = () => c.notes.some((n) => n.method === "chat.event" && n.params.event.params?.conversation === hog && n.params.event.t > since && /tool_call_finished|turn_finished/.test(JSON.stringify(n)));
const since = Date.now();
await until(() => c.closeInfo || pid() !== started || over(), 60_000); await sleep(1000);
const lost = !!c.closeInfo;
console.log(`a program takes all the memory: the host ${lost || pid() !== started ? "was stopped with it" : "stayed up"}`);
const events = c.notes.filter((n) => n.method === "chat.event" && JSON.stringify(n).includes(hog)).slice(-6);
for (const e of events) console.log("   ", JSON.stringify(e.params.event).slice(0, 260));
if (process.env.SHOW) console.log(journal().slice(-3000));
cleanup();
process.exit(0);
