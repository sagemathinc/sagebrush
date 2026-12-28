// What `sb-keeper end` does (keeper/src/main.rs), for when that program can't be run: ends all that has an agent's mark in its
// environment, and asks none of it. Linux only: a Mac doesn't tell a host's own runtime what a process began with.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { statOf } from "../kernels/started.ts";
import { isAgentsCgroup } from "./whose.ts";

const has = (pid: number, mark: string) => { try { return readFileSync(`/proc/${pid}/environ`, "latin1").split("\0").includes(mark); } catch { return false; } };
/** One look: how many there were that live. */
function look(mark: string): number {
  let n = 0;
  for (const d of readdirSync("/proc")) {
    const pid = Number(d);
    if (!(pid > 1) || pid === process.pid) continue;
    // (looked at between two looks at when it began: the same one, then)
    const at = statOf(pid)?.started;
    if (!at || !has(pid, mark) || statOf(pid)?.started !== at) continue;
    n++;
    try { process.kill(pid, "SIGKILL"); } catch {}
  }
  return n;
}
/** Whether nothing with it is left: two looks in a row found nothing. */
export async function endMarked(mark: string, cgroup: string | null): Promise<boolean> {
  if (process.platform !== "linux" || !/^SB_KEEPER=[0-9a-f]{24}$/.test(mark)) return false;
  if (cgroup && isAgentsCgroup(cgroup)) try { writeFileSync(`${cgroup}/cgroup.kill`, "1"); } catch {}
  for (let i = 0, clean = 0; i < 100; i++) {
    try { clean = look(mark) ? 0 : clean + 1; } catch { return false; }
    if (clean === 2) return true;
    await Bun.sleep(i < 20 ? 5 : 50);
  }
  return false;
}
