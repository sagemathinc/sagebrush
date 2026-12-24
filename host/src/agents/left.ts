// The agents' programs running now (Claude Code, Codex), on disk, so that a host that was killed outright ends what it
// left at its next start: one left running still writes the conversation's session, and what its commands do nobody sees.
// A process is known by its id and when it started, so no other program that was given the same id is ever ended.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { startedAt } from "../kernels/started.ts";

type Run = { pid: number; started: string };
/** `by`: the host process they belong to. */
type Kept = { by: Run; runs: Run[] };
const isRun = (x: any): x is Run => Number.isSafeInteger(x?.pid) && x.pid > 1 && typeof x.started === "string" && !!x.started;

/** `pid` and every process under it. */
function family(pid: number): number[] {
  const under = new Map<number, number[]>();
  const add = (p: number, parent: number) => { under.set(parent, [...(under.get(parent) ?? []), p]); };
  if (process.platform === "linux") {
    for (const n of readdirSync("/proc")) if (/^\d+$/.test(n)) try { const s = readFileSync(`/proc/${n}/stat`, "utf8"); add(Number(n), Number(s.slice(s.lastIndexOf(")") + 2).split(" ")[1])); } catch {}
  } else {
    const r = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" }, timeout: 10_000 });
    for (const l of (r.stdout ?? "").split("\n")) { const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(l); if (m) add(Number(m[1]), Number(m[2])); }
  }
  const all = [pid];
  for (let i = 0; i < all.length; i++) for (const p of under.get(all[i]) ?? []) if (!all.includes(p)) all.push(p);
  return all;
}

/** Keeps the list in `file`. `endLeft`: the programs a killed host left there are ended (once, before anything runs). */
export function runningPrograms(file: string, log: (s: string) => void = () => {}) {
  const me: Run = { pid: process.pid, started: startedAt(process.pid) ?? "" }, runs = new Map<number, string>();
  // (not flushed to the disk: what a power cut loses, it ended too)
  const save = () => {
    const tmp = `${file}.${randomBytes(4).toString("hex")}.part`;
    try { writeFileSync(tmp, JSON.stringify({ by: me, runs: [...runs].map(([pid, started]) => ({ pid, started })) } satisfies Kept), { mode: 0o600 }); renameSync(tmp, file); }
    catch (e) { log(`[agents] the list of running programs wasn't written: ${(e as Error).message}`); }
  };
  return {
    endLeft() {
      let k: Kept;
      try { k = JSON.parse(readFileSync(file, "utf8")); } catch { return; }
      if (!Array.isArray(k?.runs)) return;
      // (another host running on this folder: they're its own)
      if (isRun(k.by) && startedAt(k.by.pid) === k.by.started) return;
      for (const r of k.runs) {
        if (!isRun(r) || startedAt(r.pid) !== r.started) continue;
        for (const pid of family(r.pid)) try { process.kill(pid, "SIGKILL"); } catch {}
        log(`[agents] ended a program left from before the host was killed (process ${r.pid})`);
      }
      save();
    },
    onProcess(pid: number, on: boolean) {
      if (on) { const at = startedAt(pid); if (!at) return; runs.set(pid, at); } else if (!runs.delete(pid)) return;
      save();
    },
  };
}
