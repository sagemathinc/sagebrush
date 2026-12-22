// One capacity ramp: N users doubling from --start, each step a fresh server (bench/run.ts) on --dir, until the
// worst interval's p99 ack latency passes --p99 ms, or errors appear, or --max.  Every interval and each step's
// summary go to --out (JSON lines), with iostat -dxm samples of the step alongside.
//   bun web/cloud/portable/bench/matrix.ts --dir /mnt/nvme/bench --label nvme --profile heavy --group 1 --out results.jsonl
//     [--start 50] [--max 6400] [--duration 60] [--warmup 15] [--interval 20] [--p99 250]

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const dir = arg("dir", "/tmp/bench"), label = arg("label", "disk"), profile = arg("profile", "heavy"), group = arg("group", "1");
const out = arg("out", "results.jsonl");
const start = Number(arg("start", "50")), max = Number(arg("max", "6400")), limit = Number(arg("p99", "250"));
const duration = arg("duration", "60"), warmup = arg("warmup", "15"), interval = arg("interval", "20");
const keepLast = arg("keep", "0") === "1";
const write = (o: object) => appendFileSync(out, JSON.stringify({ label, profile, groupCommit: group === "1", ...o }) + "\n");

// (only a step directory run.ts made and marked is ever removed)
const drop = (d: string) => existsSync(join(d, ".portable-bench-scratch")) && rmSync(d, { recursive: true, force: true });
let last = "";
for (let n = start; n <= max; n *= 2) {
  const stepDir = join(dir, `step-${profile}-${group}-${n}`);
  const shards = n >= 1600 ? 6 : n >= 400 ? 3 : 1;
  const iostat = spawn("iostat", ["-dxm", "10"], { stdio: ["ignore", "pipe", "ignore"] });
  let io = "";
  iostat.stdout!.on("data", (d) => (io += String(d)));
  const p = spawn(process.execPath, [join(import.meta.dir, "run.ts"), stepDir, "--users", String(n), "--profile", profile, "--duration", duration, "--warmup", warmup, "--interval", interval, "--shards", String(shards)], { env: { ...process.env, PORTABLE_GROUP_COMMIT: group }, stdio: ["ignore", "pipe", "inherit"] });
  let buf = "";
  p.stdout!.on("data", (d) => (buf += String(d)));
  const code = await new Promise<number | null>((r) => p.once("exit", (c) => r(c)));
  iostat.kill();
  const lines = buf.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  const summary = lines.find((l) => l.phase === "summary");
  const setup = lines.find((l) => l.phase === "setup");
  for (const l of lines.filter((l) => l.phase === "interval")) write({ step: n, ...l });
  write({ step: n, phase: "step", exit: code, setup, summary, shards, iostat: io.split("\n").filter((l) => /^(sd|nvme|vd)/.test(l)).slice(-60) });
  console.log(JSON.stringify({ label, profile, group, n, summary }));
  if (last && !keepLast) drop(last);
  last = stepDir;
  if (!summary || code !== 0 || summary.errors > 0 || summary.p99.worst > limit) break;
}
if (!keepLast && last) drop(last);
