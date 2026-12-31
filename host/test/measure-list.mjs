// What a host sends its open windows while agents work, and what that costs it: the chat list (whole, at each change) and
// every chat's events (to every window), with 10, 100 and 500 chats. The host runs in a process of its own, its agents are
// the stubs; a turn is as a real one here was on average (20 tool calls, 4 KB each).
//   bun host/test/measure-list.mjs [--chats 10,100,500] [--windows 4] [--turns 24] [--tree <another checkout>]
//   --as changes: the windows ask for the list's changes, and the events of one chat each (hosts that know that; --brief: those in short)
import "../../web/own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { newDevice, pairedClient } from "./client.mjs";
import { cleanup, tempHome, until } from "./kit.mjs";
import { chatId, synthChat } from "./synth-chats.mjs";

const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const tree = opt("tree", new URL("../..", import.meta.url).pathname), STUBS = new URL("./stubs/", import.meta.url).pathname;
const windows = Number(opt("windows", 4)), turns = Number(opt("turns", 24)), changes = opt("as", "") === "changes";
const kb = (n) => (n / 1000).toFixed(0).padStart(7) + " KB";
const cpu = (pid) => { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); const f = s.slice(s.lastIndexOf(")") + 2).split(" "); return (Number(f[11]) + Number(f[12])) * 10; };

for (const n of opt("chats", "10,100,500").split(",").map(Number)) {
  const home = tempHome(), dir = join(home, "state"), work = join(home, "work");
  mkdirSync(work, { recursive: true });
  for (let k = 1; k <= n; k++) synthChat(join(dir, "chats"), { id: chatId(k), title: `The work on part ${k} of the project`, turns: 4, at: Date.now() - k * 3_600_000 });
  const given = `{ claude: ${JSON.stringify(join(STUBS, "claude"))}, codex: ${JSON.stringify(join(STUBS, "codex"))} }`;
  const code = `const { startHost } = await import(${JSON.stringify(join(tree, "host/src/main.ts"))});
    const H = startHost({ dir: ${JSON.stringify(dir)}, name: "t", work: ${JSON.stringify(work)}, port: 0, origins: [], site: "https://sagebrush.space/", given: ${given}, log: () => {} });
    console.log("UP " + JSON.stringify({ port: H.transport.loopbackPort, id: H.transport.keys.id, key: Buffer.from(H.transport.keys.noise.raw).toString("hex") }));
    process.stdin.on("data", () => console.log("CODE " + H.pairingLink().code + " ."));`;
  const p = spawn(process.execPath, ["-e", code], { env: { ...process.env, HOME: home, STUB_LOG: join(home, "stub.log") }, stdio: ["pipe", "pipe", "inherit"] });
  let out = ""; p.stdout.on("data", (d) => { out += d; });
  if (!(await until(() => /UP .*\n/.test(out), 60_000))) { console.error("no host", out.slice(-800)); process.exit(2); }
  const up = JSON.parse(/UP (.*)\n/.exec(out)[1]);
  const window = async () => {
    out = ""; p.stdin.write("x"); await until(() => / \.\n/.test(out), 5000, 5);
    const r = await pairedClient({ url: `ws://127.0.0.1:${up.port}/sagebrush`, hostId: up.id, hostKey: new Uint8Array(Buffer.from(up.key, "hex")), device: newDevice() }, { kind: "browser", code: /CODE (\S+)/.exec(out)[1] });
    if (!r.client) { console.error("no window", r); process.exit(2); }
    return r.client;
  };
  const first = await window(), atWork = Math.min(n, 10);
  const whole = (await first.call("chat.list", {}, 30_000)).result;
  const t0 = performance.now(); for (let i = 0; i < 50; i++) await first.call("ping"); const ping = (performance.now() - t0) / 50;
  const t1 = performance.now(); for (let i = 0; i < 50; i++) await first.call("chat.list", {}); const list = (performance.now() - t1) / 50;
  console.log(`\n${n} chats: the whole list ${(JSON.stringify(whole).length / 1000).toFixed(0)} KB, ${list.toFixed(1)} ms to ask for (a ping ${ping.toFixed(1)} ms)`);
  const all = [first];
  let id = 0;
  for (const w of [1, windows]) {
    while (all.length < w) all.push(await window());
    if (changes) for (const [i, c] of all.entries()) { await c.call("chat.list", { changes: true }); await c.call("chat.follow", { conversations: [chatId(i + 1)], brief: process.argv.includes("--brief") }); }
    await until(async () => (await first.call("chat.list", {}, 30_000)).result.chats.every((c) => !c.running && !c.queued), 60_000);
    for (const c of all) c.notes.length = 0;
    const c0 = cpu(p.pid), began = performance.now();
    for (let i = 0; i < turns; i++) await first.call("chat.send", { conversation: chatId(1 + (i % atWork)), id: `m${++id}`, text: "do:20xrun-30" }, 30_000);
    await until(async () => (await first.call("chat.list", {}, 30_000)).result.chats.every((c) => !c.running && !c.queued), 300_000, 500);
    const spent = cpu(p.pid) - c0, took = performance.now() - began, by = new Map();
    for (const m of all.at(-1).notes) { const b = by.get(m.method) ?? { n: 0, bytes: 0 }; b.n++; b.bytes += JSON.stringify(m).length; by.set(m.method, b); }
    console.log(`  ${w} window${w > 1 ? "s" : ""}, ${turns} turns in ${atWork} chats, ${(took / 1000).toFixed(0)} s: the host's processor ${spent} ms (${(spent / turns).toFixed(0)} a turn)`);
    if (w === windows) for (const [k, v] of [...by].sort((a, b) => b[1].bytes - a[1].bytes)) console.log(`     to one window: ${k.padEnd(16)} ${String(v.n).padStart(5)} ${kb(v.bytes)}  (${(v.n / turns).toFixed(1)} and ${kb(v.bytes / turns).trim()} a turn)`);
  }
  for (const c of all) c.close();
  p.kill(); await until(() => p.exitCode !== null || p.signalCode, 5000);
}
cleanup();
process.exit(0);
