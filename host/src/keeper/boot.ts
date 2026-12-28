// Which start of the computer this is: what ran before it has ended, whatever a file says, and a number of a process that
// was noted then may be another's now.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

let boot: string | undefined;
/** This start of the computer; "": it doesn't say. */
export function bootNow(): string {
  if (boot !== undefined) return boot;
  try {
    const id = process.platform === "linux" ? readFileSync("/proc/sys/kernel/random/boot_id", "utf8") : process.platform === "darwin" ? spawnSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", timeout: 5000 }).stdout ?? "" : "";
    boot = id.trim() ? createHash("sha256").update(id.trim()).digest("hex").slice(0, 16) : "";
  } catch { boot = ""; }
  return boot;
}
