// When a process started: together with its id it tells one process from every other, also from a later one that was
// given the same id.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

let boot = "";
type Stat = { parent: number; session: number; started: string; /** it was stopped (Ctrl+Z, a debugger), or is frozen (agents/freeze.ts) */ halted?: true };
/** Linux: process `pid`'s parent, its session (the process that leads it), and when it started (with the boot it was in);
 *  null: no such process, or one that has ended and only waits to be collected. `sure`: throws where it couldn't be told
 *  (no file could be opened, say), for a list that must not miss one; "kept": this system doesn't tell about that one. */
export function statOf(pid: number): Stat | null;
export function statOf(pid: number, sure: true): Stat | "kept" | null;
export function statOf(pid: number, sure = false): Stat | "kept" | null {
  try {
    const s = readFileSync(`/proc/${pid}/stat`, "utf8");
    // (after the name, which may hold spaces and parentheses: state, parent, group, session, …; the 22nd field, starttime, is the 20th)
    const f = s.slice(s.lastIndexOf(")") + 2).split(" ");
    if (!f[19] || f[0] === "Z" || f[0] === "X") return null;
    boot ||= readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    return { parent: Number(f[1]), session: Number(f[3]), started: `${boot} ${f[19]}`, ...(f[0] === "T" || f[0] === "t" ? { halted: true as const } : {}) };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? "";
    if (!sure || code === "ENOENT" || code === "ESRCH") return null; // (not there any more)
    if (code === "EACCES" || code === "EPERM") return "kept"; // (another person's, mostly)
    throw e;
  }
}
/** When process `pid` started, as this system tells it (with the boot it was in, on Linux); null: no such process, one
 *  that has ended, or the system doesn't say. Two processes with the same id never have the same one. */
export function startedAt(pid: number): string | null {
  if (process.platform === "linux") return statOf(pid)?.started ?? null;
  try {
    const r = spawnSync("ps", ["-o", "stat=,lstart=", "-p", String(pid)], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", LC_ALL: "C" }, timeout: 5000 });
    const m = r.status === 0 ? /^\s*(\S+)\s+(\S.*?)\s*$/.exec(r.stdout.trim()) : null;
    return m && !m[1].startsWith("Z") ? m[2] : null;
  } catch { return null; }
}
