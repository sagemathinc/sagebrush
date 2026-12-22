// The disk gate's cost on a read-heavy load (disk-gate.ts): what each statement pays through the gate, and what the
// record's arm and clear cost (one fsynced record write each, made only at the first statement after 2 s idle and at
// the next 2 s idle).
//   bun web/cloud/portable/bench/disk-gate-churn.ts DIR
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DiskGate, freshSite, writeRecord } from "../disk-gate";

const dir = process.argv[2] ?? "/tmp/sagebrush-disk-gate-churn";
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const state = join(dir, "state");
freshSite(state);
const setup = new Database(join(dir, "r.sqlite"), { create: true });
setup.run("PRAGMA journal_mode=WAL");
setup.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
setup.transaction(() => { for (let i = 0; i < 10_000; i++) setup.query("INSERT INTO t VALUES (?, ?)").run(i, "v" + i); })();
setup.close();

const N = 300_000, ROUNDS = 5;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
function reads(db: Database): number {
  const q = db.query("SELECT v FROM t WHERE id = ?");
  const t0 = performance.now();
  for (let i = 0; i < N; i++) q.get(i % 10_000);
  return ((performance.now() - t0) * 1e6) / N;
}
const raw = new Database(join(dir, "r.sqlite"));
const g = new DiskGate(state);
const gated = g.open(join(dir, "r.sqlite"));
const rawNs: number[] = [], gatedNs: number[] = [];
for (let r = 0; r < ROUNDS; r++) {
  rawNs.push(reads(raw));
  gatedNs.push(reads(gated));
}
// (one arm and one clear: the record written whole, fsynced, renamed, its directory fsynced)
const recMs: number[] = [];
for (let i = 0; i < 40; i++) {
  const t0 = performance.now();
  writeRecord(state, { state: i % 2 ? "clean" : "armed", boot_id: "bench", at: new Date().toISOString() });
  recMs.push(performance.now() - t0);
}
const out = {
  bun: Bun.version,
  reads_per_round: N,
  rounds: ROUNDS,
  raw_ns_per_read: +median(rawNs).toFixed(1),
  gated_ns_per_read: +median(gatedNs).toFixed(1),
  gate_overhead_ns_per_read: +(median(gatedNs) - median(rawNs)).toFixed(1),
  arms_during_reads: g.metrics.arms,
  record_write_ms_median: +median(recMs).toFixed(3),
  record_write_ms_max: +Math.max(...recMs).toFixed(3),
};
console.log(JSON.stringify(out, null, 2));
process.exit(0);
