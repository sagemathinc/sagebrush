// What this host starts carries a mark in its environment, SAGEBRUSH_STARTED: this host's own, and which of its terminals
// or notebooks it's from. "Stop everything" (freeze.ts) finds by it also what let go of the program that started it
// (setsid, nohup, a server that goes on by itself): that's under the host no more, and in none of its lists.
// A program that takes the mark out of its environment isn't found so, nor one whose environment this system doesn't show.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { endAll, family } from "./left.ts";

export const MARK = "SAGEBRUSH_STARTED";
let host = "";
const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
/** What this host started before, it knows again by its folder. */
export function markBy(dir: string) { host = short(`host ${dir}`); }
/** Its environment entry: for an agent, a job, a script; or, with `key`, for a terminal or a notebook of that browser. */
export const mark = (key?: string): Record<string, string> => (host ? { [MARK]: key === undefined ? `${host}-` : `${host}-${short(key)}-${randomBytes(6).toString("hex")}` } : {});
/** Whether a mark was made with this key. */
export const isOf = (m: string, key: string) => m.startsWith(`${host}-${short(key)}-`);

/** Each process that carries this host's mark, with the mark. */
export function marked(): Map<number, string> {
  const out = new Map<number, string>();
  if (!host) return out;
  const re = new RegExp(`(?:^|[\\0\\s])${MARK}=(${host}-[0-9a-f-]*)(?=[\\0\\s]|$)`);
  if (process.platform === "linux") {
    for (const n of readdirSync("/proc")) if (/^\d+$/.test(n)) {
      // (another person's can't be read, and one may be gone by now)
      try { const m = re.exec(readFileSync(`/proc/${n}/environ`, "latin1")); if (m) out.set(Number(n), m[1]); } catch {}
    }
  } else {
    // (a system that doesn't tell: none)
    const r = spawnSync("ps", ["-A", "-E", "-ww", "-o", "pid=,command="], { encoding: "latin1", env: { PATH: "/usr/bin:/bin", LC_ALL: "C" }, timeout: 10_000, maxBuffer: 64 << 20 });
    for (const l of (r.stdout ?? "").split("\n")) { const p = /^\s*(\d+)\s/.exec(l), m = p && Number(p[1]) !== r.pid ? re.exec(l) : null; if (m) out.set(Number(p![1]), m[1]); }
  }
  return out;
}

/** What's under these processes, and all that has a mark for which `its` is so, ends now: held first, till nothing new is
 *  found, so that nothing is woken by the end of another. Whether each could be ended. */
export function endMarked(under: number[], its: (mark: string) => boolean) {
  return endAll((t) => {
    const all = new Set(under.flatMap((p) => (t.started.has(p) ? [...family(t, p)] : [])));
    for (const [p, m] of marked()) if (its(m) && t.started.has(p) && !family(t, p).has(process.pid)) for (const x of family(t, p)) all.add(x);
    return all;
  });
}
