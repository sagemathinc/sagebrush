// The scrypt envelope, measured: one verifier (version 1: N = 2^17, r = 8, p = 1) at 1 and 2 concurrent derivations
// (straight node:crypto, no gate: what two at once would cost), after the process's gate (one at a time, queue 16,
// 5 s wait) with a full queue first: who is served, who is refused at once, who times out.  Peak RSS from
// /proc/self/status (VmHWM), reset between phases where the kernel allows it (/proc/self/clear_refs 5).
//   bun web/cloud/portable/bench/scrypt.ts [rounds]
import { readFileSync, writeFileSync } from "node:fs";
import { makeVerifier, SCRYPT_GATE, verify } from "../auth/password.ts";
import { Gate } from "../auth/limits.ts";

const rounds = Number(process.argv[2] ?? 10);
const hwm = () => Number(/VmHWM:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"))![1]) * 1024;
const resetHwm = () => {
  try {
    writeFileSync("/proc/self/clear_refs", "5");
    return true;
  } catch {
    return false;
  }
};
const free = new Gate(1_000, 0, 1);
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];
const v = await makeVerifier("a measured password!!", free);
const out: Record<string, unknown> = { bun: Bun.version, platform: `${process.platform} ${process.arch}`, cpus: navigator.hardwareConcurrency, rounds };
// (the gate itself first, in a fresh process (RSS freed later isn't returned): 1 + 16 + 3 asked at once)
{
  const reset = resetHwm();
  const t0 = performance.now();
  const asks = Array.from({ length: 20 }, async () => {
    const r = await verify("a measured password!!", v, SCRYPT_GATE);
    return { r, at: performance.now() - t0 };
  });
  const res = await Promise.all(asks);
  const served = res.filter((x) => x.r !== null), refused = res.filter((x) => x.r === null);
  out.gate_full_queue = {
    asked: 20, served: served.length, busy: refused.length,
    busy_answered_ms: refused.map((x) => +x.at.toFixed(1)),
    last_served_ms: +Math.max(...served.map((x) => x.at)).toFixed(1),
    peak_rss_mib: +(hwm() / 2 ** 20).toFixed(1), hwm_reset: reset,
  };
}
// (the wait running out: the same 17 at once on a gate with a 2 s wait, so the queue's tail times out (busy, nothing
// computed) and the work served stops at about 2 s)
{
  const g = new Gate(1, 16, 2000);
  const t0 = performance.now();
  const res = await Promise.all(Array.from({ length: 17 }, async () => ({ r: await verify("a measured password!!", v, g), at: performance.now() - t0 })));
  const served = res.filter((x) => x.r !== null), timedOut = res.filter((x) => x.r === null);
  out.gate_wait_2s = { asked: 17, served: served.length, timed_out: timedOut.length, timed_out_at_ms: [Math.min(...timedOut.map((x) => x.at)), Math.max(...timedOut.map((x) => x.at))].map((x) => +x.toFixed(0)), last_served_ms: +Math.max(...served.map((x) => x.at)).toFixed(0) };
}
for (const k of [1, 2]) {
  const reset = resetHwm();
  const base = hwm();
  const ms: number[] = [];
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now();
    await Promise.all(Array.from({ length: k }, () => verify("a measured password!!", v, free)));
    ms.push(performance.now() - t0);
  }
  out[`contenders_${k}`] = { wall_ms_p50: +pct(ms, 50).toFixed(1), wall_ms_max: +Math.max(...ms).toFixed(1), peak_rss_mib: +(hwm() / 2 ** 20).toFixed(1), rss_before_mib: +(base / 2 ** 20).toFixed(1), hwm_reset: reset };
}
console.log(JSON.stringify(out, null, 2));
