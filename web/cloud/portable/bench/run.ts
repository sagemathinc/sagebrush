// One capacity step: a fresh bench server (its own process, its own data directory), then the load generator in
// `shards` processes against it, then the server stopped.
//
// Every shard's output counts: the shards set up, then all start their warm-up together (--sync), so their intervals
// line up; each interval's lines are merged across shards (every acknowledgement latency pooled, counts summed,
// errors merged); the server's metrics come from shard 0, which reads them at the interval's end.  The step fails
// (exit 1, no summary) if any shard exits non-zero, if a shard is missing an interval, or if the users the shards
// report don't add up to the users asked for, or if the server exits before the driver stops it (then at once: the
// shards are killed, nothing waits).  The data directory is refused unless it is new, empty or an earlier bench
// scratch directory (marked), and never one that holds the bench's code, the working directory or the home.
//   bun web/cloud/portable/bench/run.ts <data dir> --users N --profile typical|active|heavy [--duration s] [--warmup s]
//     [--interval s] [--shards k] [--ready-timeout s]

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Row = Record<string, any>;
const dir = resolve(process.argv[2] ?? "");
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const users = Number(arg("users", "100"));
const shards = Number(arg("shards", "1"));
const pass = ["users", "profile", "duration", "warmup", "interval", "second", "setup"].flatMap((k) => (process.argv.includes(`--${k}`) ? [`--${k}`, arg(k, "")] : []));
// (every failure first kills what this driver started: the server and the load shards, so nothing outlives a step)
const started: { kill: (s: NodeJS.Signals) => void }[] = [];
const fail = (why: string): never => {
  for (const k of started) k.kill("SIGKILL");
  console.log(JSON.stringify({ phase: "failed", why }));
  process.exit(1);
};
const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(2);
};

// (the data directory is the bench's own scratch: made here, marked, and only ever emptied again if it has the mark;
// anything else that isn't empty is refused)
const MARK = ".portable-bench-scratch";
const contains = (outer: string, inner: string) => inner === outer || inner.startsWith(outer.endsWith("/") ? outer : outer + "/");
if (!process.argv[2] || [import.meta.dir, process.cwd(), process.env.HOME ?? "/"].some((p) => contains(dir, resolve(p)))) fail(`${dir} holds the bench, the working directory or the home`);
if (existsSync(dir) && readdirSync(dir).length > 0 && !existsSync(join(dir, MARK))) fail(`${dir} is not empty and not a bench scratch directory`);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, MARK), "");
const here = import.meta.dir;
const server = spawn(process.execPath, [join(here, "server.ts"), dir, arg("port", "0")], { stdio: ["ignore", "pipe", "inherit"] });
started.push(server);
// (one exit promise, made at spawn: an exit before the driver stops the server fails the step at once)
let stopping = false;
const serverExit = new Promise<{ code: number | null; signal: string | null }>((r) => server.once("exit", (code, signal) => r({ code, signal })));
serverExit.then((e) => {
  if (stopping) return;
  fail(`server exited ${e.code ?? e.signal} before the step ended`);
});
const readyTimeout = Number(arg("ready-timeout", "120"));
const ready = await new Promise<{ url: string; token: string }>((resolve) => {
  let buf = "";
  // (cleared once ready, or when the server exits first: a long run never trips it)
  const timer = setTimeout(() => fail(`server not ready in ${readyTimeout} s`), readyTimeout * 1000);
  serverExit.then(() => clearTimeout(timer));
  server.stdout!.on("data", (d) => {
    buf += String(d);
    const line = buf.split("\n").find((l) => l.includes('"ready"'));
    if (line) {
      clearTimeout(timer);
      resolve(JSON.parse(line));
    }
  });
});
type Shard = { k: number; lines: Row[]; code: number | null; setup: Promise<void> };
const children = Array.from({ length: shards }, (_, k) => {
  const p = spawn(process.execPath, [join(here, "load.ts"), "--url", ready.url, "--token", ready.token, "--shard", String(k), "--shards", String(shards), "--sync", ...pass], { stdio: ["pipe", "pipe", "inherit"] });
  started.push(p);
  const sh: Shard = { k, lines: [], code: null, setup: Promise.resolve() };
  let buf = "";
  let setUp!: () => void;
  sh.setup = new Promise<void>((r) => (setUp = r));
  p.stdout!.on("data", (d) => {
    buf += String(d);
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.startsWith("{")) continue;
      const m = JSON.parse(line) as Row;
      sh.lines.push(m);
      if (m.phase === "setup") setUp();
    }
  });
  const exited = new Promise<void>((r) => p.once("exit", (c) => ((sh.code = c), setUp(), r())));
  return { p, sh, exited };
});
// (all set up, or one gone: then go, together)
await Promise.all(children.map((c) => c.sh.setup));
for (const c of children) c.p.stdin!.end("go\n");
// (this driver's own CPU and RSS, sampled each interval from the end of warm-up, beside the shards': it holds every
// shard's raw samples until the end.  Its intervals line up with the shards' only by time)
const IV = Number(arg("interval", "10")) * 1000, WU = Number(arg("warmup", "15")) * 1000;
const parentUse: { cpuPct: number; rssMB: number }[] = [];
let pc = process.cpuUsage(), pt = performance.now(), tick: ReturnType<typeof setInterval> | undefined;
const sampleParent = () => {
  const c = process.cpuUsage(), t = performance.now();
  parentUse.push({ cpuPct: +(((c.user + c.system - pc.user - pc.system) / 1000 / (t - pt)) * 100).toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 2 ** 20) });
  pc = c;
  pt = t;
};
const warm = setTimeout(() => {
  pc = process.cpuUsage();
  pt = performance.now();
  tick = setInterval(sampleParent, IV);
}, WU);
await Promise.all(children.map((c) => c.exited));
clearTimeout(warm);
clearInterval(tick);
const mergeFrom = process.cpuUsage();
stopping = true;
if (server.exitCode !== null || server.signalCode !== null) fail(`server exited ${server.exitCode ?? server.signalCode} before the step ended`);
server.kill("SIGTERM");
const stopped = await serverExit;
if (!(stopped.signal === "SIGTERM" || stopped.code === 0)) fail(`server stopped with ${stopped.code ?? stopped.signal}`);

for (const { sh } of children) if (sh.code !== 0) fail(`load shard ${sh.k} exited ${sh.code}`);
const setups = children.map((c) => c.sh.lines.find((l) => l.phase === "setup"));
const reported = setups.reduce((a, s) => a + (s?.users ?? 0), 0);
// (the self-check: every user asked for is in some shard's report, once)
if (reported !== users) fail(`users reported ${reported}, asked for ${users}`);
const per = children.map((c) => c.sh.lines.filter((l) => l.phase === "interval"));
const n = per[0].length;
if (per.some((xs) => xs.length !== n) || n === 0) fail(`shards measured ${per.map((x) => x.length).join("/")} intervals`);
console.log(JSON.stringify({ phase: "setup", users: reported, devices: setups.reduce((a, s) => a + (s?.devices ?? 0), 0), shards, ms: Math.max(...setups.map((s) => s?.ms ?? 0)) }));
const intervals: Row[] = [];
for (let i = 0; i < n; i++) {
  const xs = per.map((p) => p[i]);
  const lat = xs.flatMap((x) => x.lat as number[]);
  const errors: Record<string, number> = {};
  for (const x of xs) for (const [k, v] of Object.entries(x.errors as Record<string, number>)) errors[k] = (errors[k] ?? 0) + v;
  const sum = (k: string) => xs.reduce((a, x) => a + Number(x[k] ?? 0), 0);
  const row: Row = {
    phase: "interval",
    profile: xs[0].profile,
    shards,
    users: sum("users"),
    active: sum("active"),
    batchesPerSec: +sum("batchesPerSec").toFixed(1),
    ackMs: { p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), max: pct(lat, 100), n: lat.length },
    sent: sum("sent"),
    skipped: sum("skipped"),
    ops: sum("ops"),
    pulls: sum("pulls"),
    errors,
    closed: sum("closed"),
    // (offered: batches due (sent, or skipped with one still unanswered); achieved: acknowledged)
    offeredPerSec: +(xs.reduce((a, x) => a + Number(x.sent) + Number(x.skipped), 0) / (Number(arg("interval", "10")))).toFixed(1),
    server: xs[0].server,
    driver: { shards, cpuPct: xs.map((x) => x.driver?.cpuPct), rssMB: xs.map((x) => x.driver?.rssMB), parent: parentUse[i] ?? null },
  };
  intervals.push(row);
  console.log(JSON.stringify(row));
}
const merged = process.cpuUsage(mergeFrom);
const p99s = intervals.map((r) => r.ackMs.p99).filter((x) => x !== null) as number[];
console.log(JSON.stringify({
  phase: "summary",
  profile: intervals[0].profile,
  users: reported,
  shards,
  intervals: n,
  batchesPerSec: +(intervals.reduce((a, r) => a + r.batchesPerSec, 0) / n).toFixed(1),
  offeredPerSec: +(intervals.reduce((a, r) => a + r.offeredPerSec, 0) / n).toFixed(1),
  skipped: intervals.reduce((a, r) => a + r.skipped, 0),
  driverMaxCpuPct: Math.max(...intervals.flatMap((r) => r.driver.cpuPct)),
  driverMaxRssMB: Math.max(...intervals.flatMap((r) => r.driver.rssMB)),
  // (the parent driver: its CPU in the measured intervals, the CPU it spent merging afterwards, and its peak RSS)
  parentDriver: {
    maxCpuPct: parentUse.length ? Math.max(...parentUse.map((u) => u.cpuPct)) : null,
    mergeCpuMs: Math.round((merged.user + merged.system) / 1000),
    peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
  },
  p99: { worst: Math.max(...p99s), median: pct(p99s, 50) },
  errors: intervals.reduce((a, r) => a + Object.values(r.errors as Record<string, number>).reduce((x, y) => x + y, 0), 0) + intervals.reduce((a, r) => a + r.closed, 0),
}));
