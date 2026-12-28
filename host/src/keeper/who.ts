// Who has a number that a keeper wrote down, `began` (its own) and `agent` (its program's): it may be another's by now.
// (Little is imported here: the release's tools have it too, in plain Node)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { statOf } from "../kernels/started.ts";

export type Who = { pid: number; /** when it began, as its system counts that, in the keeper's words (keeper/src/sys.rs began) */ at: string; /** it's still that one; null: that can't be told */ is: boolean | null };
export const ask = (keeper: string, what: "is" | "kill", pid: number, at: string) => { const { status } = spawnSync(keeper, [what, String(pid), at], { stdio: "ignore", timeout: 5000 }); return status === 0 ? true : status === 1 ? false : null; };
/** The process a file of a keeper's names ("[keeper <version>] <pid> <start>"), and whether that's still who has the number.
 *  (Linux says it in /proc. What a Mac's ps says is whole seconds, and other words: there the keeper's own program looks) */
export function who(keeper: string, path: string): Who | null {
  let w: string[];
  try { w = readFileSync(path, "utf8").trim().split(" "); } catch { return null; }
  if (w[0] === "keeper") w = w.slice(2);
  const pid = /^[1-9]\d{0,9}$/.test(w[0]) ? Number(w[0]) : 0, at = w[1] ?? "";
  if (pid < 2) return null;
  // (a start of 0: the keeper couldn't tell it)
  if (!/^[1-9]\d{0,19}$/.test(at)) return { pid, at, is: null };
  if (process.platform !== "linux") return { pid, at, is: ask(keeper, "is", pid, at) };
  try { const now = statOf(pid, true); return { pid, at, is: now === "kept" ? null : now?.started.split(" ")[1] === at }; } catch { return { pid, at, is: null }; }
}
/** …its number, if it's still that one; else 0. */
export const living = (keeper: string, path: string): number => { const x = who(keeper, path); return x?.is ? x.pid : 0; };
/** Whether an agent of which only its folder's numbers are known (its `about` can't be read, so not its mark) may still live:
 *  its keeper or its program has its number still, or that can't be told. Not where neither was ever written, or by nobody any more. */
export function mayLive(keeper: string, dir: string): boolean {
  const there = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code !== "ESRCH"; } };
  return ["began", "agent"].some((f) => {
    const path = join(dir, f), x = who(keeper, path);
    if (x) return x.is ?? there(x.pid);
    try { readFileSync(path); return false; } catch (e) { return (e as NodeJS.ErrnoException).code !== "ENOENT"; }
  });
}
