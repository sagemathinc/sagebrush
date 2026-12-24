// When a process started: together with its id it tells one process from every other, also from a later one that was
// given the same id.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** When process `pid` started, as this system tells it (with the boot it was in, on Linux); null: no such process, or
 *  the system doesn't say. Two processes with the same id never have the same one. */
export function startedAt(pid: number): string | null {
  try {
    if (process.platform === "linux") {
      const s = readFileSync(`/proc/${pid}/stat`, "utf8");
      // (after the name, which may hold spaces and parentheses: the 22nd field, starttime, is the 20th from there)
      const t = s.slice(s.lastIndexOf(")") + 2).split(" ")[19];
      return t ? `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()} ${t}` : null;
    }
    const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", LC_ALL: "C" }, timeout: 5000 });
    return r.status === 0 ? r.stdout.trim() || null : null;
  } catch { return null; }
}
