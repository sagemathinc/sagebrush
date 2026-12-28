// Violence for as long as asked: many agents under one host's side, which is killed with -9 every few seconds and started
// again. Half of the agents have one turn that lasts all the time; the others have many short ones, and their keepers are
// killed now and then too. At the end each log must be what its agents wrote, each message given once.
//   bun violent.ts <minutes> [agents]        KEEPER=<program>; prints a line of JSON each minute
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { KEEPER, kit } from "./kill-kit.ts";
const [min, many] = [Number(process.argv[2] ?? 5), Number(process.argv[3] ?? 50)], ks = Array.from({ length: many }, () => kit()), t0 = Date.now(), end = t0 + min * 60_000;
let seed = Number(process.env.SEED ?? 1); const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), long = (i: number) => i % 2 === 0;
const ids: string[][] = ks.map(() => []), say = (i: number, m: object) => { const id = `m${ids[i].length + 1}`; ids[i].push(id); ks[i].say({ id, ...m }); };
ks.forEach((_, i) => { if (long(i)) { const ms = Math.floor((20 + rnd() * 60) * Math.max(1, min / 6)); say(i, { ms, lines: Math.floor((min * 60_000 * 0.97) / (ms + 0.6)) }); } });
let host: ChildProcess | null = null, starts = 0, keepers = 0, crash = "", over = false, down = 0, most = 0;
const start = () => { starts++; const h = (host = spawn(process.execPath, [new URL("host-side.ts", import.meta.url).pathname, ks.map((k) => k.dir).join(","), KEEPER], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, OPTS: "--segment=200000" } as any })); let e = ""; h.stderr!.on("data", (b) => (e += b)); h.on("exit", (c, s) => { if (s !== "SIGKILL") crash += `${c} ${s} ${e.slice(0, 500)}\n`; }); };
start();
const nap = async (ms: number) => { const to = Math.min(Date.now() + ms, end); while (Date.now() < to) await Bun.sleep(Math.min(50, to - Date.now())); };
const kills = (async () => { while (Date.now() < end) { await nap(300 + rnd() * (rnd() < 0.3 ? 700 : 7000)); host!.kill("SIGKILL"); const d = rnd() < 0.1 ? 3000 : rnd() * 400; down += d; await Bun.sleep(d); start(); } })();
const talk = (async () => { while (Date.now() < end) { await nap(100 + rnd() * 400); const i = Math.floor(rnd() * many); if (!long(i)) say(i, { lines: 1 + Math.floor(rnd() * 12), ms: Math.floor(rnd() * 200), ...(rnd() < 0.1 ? { big: Math.floor(rnd() * 900_000) } : {}), ...(rnd() < 0.1 ? { pad: "p".repeat(rnd() * 200_000) } : {}) }); } })();
const dies = (async () => { while (Date.now() < end) { await nap(4000 + rnd() * 16_000); const i = 1 + 2 * Math.floor((rnd() * many) / 2); if (i >= many) continue; const p = ks[i].keeperPid(); if (p) try { if (readFileSync(`/proc/${p}/cmdline`, "utf8").includes(ks[i].dir)) { process.kill(p, "SIGKILL"); keepers++; } } catch {} } })();
const rss = () => { const l: number[] = []; for (const k of ks) { const p = k.keeperPid(); try { l.push(Number(/^VmRSS:\s+(\d+)/m.exec(readFileSync(`/proc/${p}/status`, "utf8"))![1])); } catch {} } l.sort((a, b) => a - b); return { middle: l[l.length >> 1], most: l.at(-1), n: l.length }; };
const running = () => { let n = 0; for (const p of readdirSync("/proc")) if (/^\d+$/.test(p)) try { const c = readFileSync(`/proc/${p}/cmdline`, "utf8"); if (c.includes("stand-in-agent.mjs") && !c.includes("sb-keeper") && ks.some((k) => c.includes(k.dir))) n++; } catch {} return n; };
const tell = (async () => { while (Date.now() < end) { await nap(60_000); const r = running(); most = Math.max(most, r); console.log(JSON.stringify({ min: Math.round((Date.now() - t0) / 60_000), hostKilled: starts - 1, keepersKilled: keepers, messages: ids.flat().length, agents: r, keeperKB: rss(), crash: crash.slice(0, 200) })); } })();
await Promise.all([kills, talk, dies, tell]); over = true;
// (what's still queued may take its time)
const wrong: string[] = [];
for (let i = 0; i < many; i++) {
  if (!(await ks[i].until(() => ks[i].done(ids[i]), 240_000))) wrong.push(`${i}: never came to an end`);
  let left = ks[i].wrong(ids[i]); for (let n = 0; left.length && n < 20; n++) { await Bun.sleep(100); left = ks[i].wrong(ids[i]); }
  wrong.push(...left.map((w) => `${i}: ${w.slice(0, 300)}`));
  if (long(i) && ks[i].log().some((e) => e.t === "over")) wrong.push(`${i}: a long turn was cut off`);
}
const lines = ks.reduce((n, k) => n + k.log().filter((e) => e.t === "line").length, 0), bytes = ks.reduce((n, k) => n + statSync(`${k.dir}/log`).size, 0), kb = rss();
console.log(JSON.stringify({ minutes: min, agents: many, hostKilled: starts - 1, keepersKilled: keepers, messages: ids.flat().length, linesInLogs: lines, logMB: Math.round(bytes / 1e6), mostAgents: most, keeperKB: kb, crash, wrong: wrong.length, what: wrong.slice(0, 20) }));
host!.kill("SIGKILL"); if (!wrong.length || !process.env.KEEP) for (const k of ks) k.end();
process.exit(wrong.length || crash ? 1 : 0);
