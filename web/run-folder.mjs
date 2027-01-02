// One folder in the system's temporary one for everything that a run of our tests makes there: /tmp/sb-run-PID-xx. runFolder()
// makes it and points $TMPDIR at it, so a suite's own folders, its browsers' and its programs' lie in it, and it goes with the
// run's end. A run that was killed can't do that: the next one does, for each such folder whose process has ended.
//   - By process, never by age. It stays if there's any doubt: no note in it, or one that can't be read; a note of another
//     computer or container, whose processes aren't seen from here; another person's folder; a program that still uses it.
//   - KEEP=1: it stays, also for the runs that come after.
//   - What a run starts is part of that run (SB_TEST_TMP): it has no folder of its own here, and $TMPDIR stays as it was given.
//   - Its name is short: a socket's path has at most 103 bytes.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, join } from "node:path";

const NAME = /^sb-run-(\d+)-[0-9a-z]{2}$/, GONE = /^sb-run-gone-\d+-[0-9a-z]{2}$/, NOTE = ".sb-run.json", linux = process.platform === "linux";
const first = (f) => { try { return f(); } catch { return null; } };
/** When process `pid` began, in the computer's own count (Linux); null: not known */
const startOf = (pid) => (linux ? first(() => { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); return s.slice(s.lastIndexOf(")") + 2).split(" ")[19]; }) : null);
/** Where process numbers mean the same: this computer, or this container; and since when it runs */
const place = () => ({ host: hostname(), space: linux ? first(() => readlinkSync("/proc/self/ns/pid")) : process.platform, boot: linux ? first(() => readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()) : null });

/** Whether the process that a note names has ended, for sure */
function ended(n, here) {
  if (n.host !== here.host || !n.space || n.space !== here.space) return false;
  if (n.boot && here.boot && n.boot !== here.boot) return true;
  try { process.kill(n.pid, 0); } catch (e) { return e.code === "ESRCH"; }
  // (the number may be another's by now)
  const start = startOf(n.pid);
  return !!n.start && !!start && start !== n.start;
}
/** The folders among `dirs` that a program of ours still names or has open; null: not known */
function inUse(dirs) {
  const has = (text, out) => { for (const d of dirs) if (text.includes(d)) out.add(d); };
  const out = new Set();
  if (!linux) {
    const r = spawnSync("ps", ["axeww", "-o", "command="], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status !== 0 || !r.stdout) return null;
    has(r.stdout, out);
    return out;
  }
  const me = process.getuid();
  for (const pid of readdirSync("/proc")) {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
    const at = `/proc/${pid}`;
    try {
      if (lstatSync(at).uid !== me || / [ZX] /.test(readFileSync(`${at}/stat`, "utf8").replace(/^.*\)/s, "").slice(0, 3))) continue;
      for (const f of ["cmdline", "environ", "maps"]) has(readFileSync(`${at}/${f}`, "latin1"), out);
      for (const l of [`${at}/cwd`, ...readdirSync(`${at}/fd`).map((f) => `${at}/fd/${f}`)]) has(first(() => readlinkSync(l)) ?? "", out);
    } catch (e) { if (!["ENOENT", "ESRCH"].includes(e.code)) return null; }
  }
  return out;
}
/** Removes a run's folder, under another name first: what's half removed has no note, and is known by that name */
function remove(dir) {
  const gone = GONE.test(basename(dir)) ? dir : join(dir, "..", basename(dir).replace("sb-run-", "sb-run-gone-"));
  try {
    if (gone !== dir) renameSync(dir, gone);
    for (const again of [true, false]) {
      try { rmSync(gone, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); return; }
      // (a folder that a test had made read-only)
      catch (e) { if (!again) throw e; spawnSync("chmod", ["-R", "u+rwx", gone]); }
    }
  } catch { /* (the next run tries again) */ }
}
/** Removes the folders in `base` that runs left which were killed; says which */
export function sweep(base) {
  if (process.platform === "win32") return [];
  const here = place(), me = process.getuid(), may = [];
  for (const name of first(() => readdirSync(base)) ?? []) {
    const m = NAME.exec(name), dir = join(base, name);
    if (!m && !GONE.test(name)) continue;
    const ok = first(() => {
      const s = lstatSync(dir);
      if (!s.isDirectory() || s.uid !== me) return false;
      if (!m) return true;
      const n = JSON.parse(readFileSync(join(dir, NOTE), "utf8"));
      return n.v === 1 && n.pid === Number(m[1]) && n.keep === false && ended(n, here);
    });
    if (ok) may.push(dir);
  }
  const used = may.length ? inUse(may) : null;
  if (!used) return [];
  const out = may.filter((d) => !used.has(d));
  out.forEach(remove);
  return out;
}
/** This run's folder, made now; null if this process is part of a run that has one */
export function runFolder(env = process.env) {
  if (env.SB_TEST_TMP) return null;
  const base = tmpdir();
  sweep(base);
  let dir;
  for (let i = 0; ; i++) {
    dir = join(base, `sb-run-${process.pid}-${Math.floor(Math.random() * 1296).toString(36).padStart(2, "0")}`);
    try { mkdirSync(dir, { mode: 0o700 }); break; } catch (e) { if (e.code !== "EEXIST" || i > 50) throw e; }
  }
  const keep = env.KEEP === "1";
  writeFileSync(join(dir, NOTE), JSON.stringify({ v: 1, pid: process.pid, start: startOf(process.pid), ...place(), suite: basename(process.argv[1] ?? ""), keep }));
  env.SB_TEST_TMP = dir;
  for (const k of process.platform === "win32" ? ["TEMP", "TMP"] : ["TMPDIR"]) env[k] = dir;
  if (!keep) process.on("exit", () => remove(dir));
  return dir;
}
