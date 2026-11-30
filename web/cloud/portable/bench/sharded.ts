// An upper bound for sharding one box by owner: K independent portable servers (processes), each with its own data
// directory and its own N/K users, on the same disk, at the same time.  It shares nothing a real sharded server would
// share (sign-in and sharing's database, one listening port, a router), so it is labelled an approximation, never a
// measured web/cloud/design.  Prints each shard's summary and the aggregate: batches/s summed, and the worst shard's p99, which
// is at least the p99 of all the users together, so the pass rule applied to it is conservative.  Fails (exit 1) if
// any shard's step fails or the users don't add up.
//   bun web/cloud/portable/bench/sharded.ts --dir /mnt/nvme/sh --shards 4 --users 400 --profile heavy [--duration 60]

import { spawn } from "node:child_process";
import { join } from "node:path";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const dir = arg("dir", "/tmp/sh"), K = Number(arg("shards", "4")), N = Number(arg("users", "400")), profile = arg("profile", "heavy");
const duration = arg("duration", "60"), warmup = arg("warmup", "15"), interval = arg("interval", "20");
const per = Math.ceil(N / K);
const runs = Array.from({ length: K }, (_, k) => {
  const p = spawn(process.execPath, [join(import.meta.dir, "run.ts"), join(dir, `shard-${k}`), "--users", String(per), "--profile", profile, "--duration", duration, "--warmup", warmup, "--interval", interval, "--shards", per >= 400 ? "2" : "1"], { env: { ...process.env, PORTABLE_GROUP_COMMIT: arg("group", "1") }, stdio: ["ignore", "pipe", "inherit"] });
  let buf = "";
  p.stdout!.on("data", (d) => (buf += String(d)));
  return new Promise<{ k: number; code: number | null; summary: Record<string, any> | undefined; intervals: Record<string, any>[] }>((r) =>
    p.once("exit", (code) => {
      const lines = buf.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
      r({ k, code, summary: lines.find((l) => l.phase === "summary"), intervals: lines.filter((l) => l.phase === "interval") });
    }),
  );
});
const results = await Promise.all(runs);
const usersReported = results.reduce((a, r) => a + (r.summary?.users ?? 0), 0);
const ok = results.every((r) => r.code === 0 && r.summary) && usersReported === per * K;
console.log(JSON.stringify({
  phase: "sharded",
  profile,
  shards: K,
  users: per * K,
  usersReported,
  ok,
  batchesPerSec: ok ? +results.reduce((a, r) => a + r.summary!.batchesPerSec, 0).toFixed(1) : null,
  p99Worst: ok ? Math.max(...results.map((r) => r.summary!.p99.worst)) : null,
  errors: ok ? results.reduce((a, r) => a + r.summary!.errors, 0) : null,
  perShard: results.map((r) => ({ k: r.k, summary: r.summary, server: r.intervals.at(-1)?.server })),
}));
if (!ok) process.exit(1);
