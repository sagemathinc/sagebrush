// ci: none (imported by the suites that run in parts, not one itself)
// A suite whose parts don't need each other, run all at once: each part is this same file in a process of its own, with
// its own server, browser and host, so nothing is shared but the machine. Most of these suites' time is waiting (for a
// line to be given up, for something not to happen), which costs a machine nothing.
//
//   const mine = await inParts(import.meta.url, 3, 40);   (before anything is started; 40: how many checks it has)
//   if (mine(0)) { ... }  if (mine(1)) { ... }            (or mine(i) for the i-th case: any number, taken round)
// It fails if a check fails, a part ends badly or says nothing, a part is still running after five minutes (it's
// stopped then), or another number of checks ran: a case that no part took, say.
// Whatever a part started ends with it, however it ends: by itself, killed, still running, or the suite stopped or
// killed from outside. (Not found: what both began a session of its own and cleared its environment, its parent gone.)
// (test-parts-red.mjs: each of these)
//
// PARTS=1: all of it in one process, one after another; so is a run that names its cases. PART=2: that part alone.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { descendants } from "../test-port.mjs";

/** How long a part may take, and how long one that's been told to stop, or has ended, may still hold its output open. */
const LIMIT_S = Number(process.env.PART_LIMIT_S) > 0 ? Number(process.env.PART_LIMIT_S) : 300, GRACE_MS = 5000;

/** What /proc says of a process: state, parent, group, session, ... */
const statOf = (d) => { const s = readFileSync(`/proc/${d}/stat`, "utf8"); return s.slice(s.lastIndexOf(")") + 2).split(" "); };
const nap = new Int32Array(new SharedArrayBuffer(4));
/** Whether a process carries the mark. One just begun has no environment to read yet, up to a tenth of a second on a busy
 *  machine (it has memory by then, and nowhere the environment ends): what it has is waited for. */
function carries(d, mark) {
  for (const began = Date.now(); ; Atomics.wait(nap, 0, 0, 2)) {
    const f = statOf(d), env = readFileSync(`/proc/${d}/environ`, "utf8");
    if (env || f[0] === "Z" || f[20] === "0" || f[48] !== "0" || Date.now() - began > GRACE_MS) return env.split("\0").includes(mark);
  }
}
/** What's left of a part, dead ones not counted: all of its session, which what it starts is in and stays in when the part
 *  is gone and it's no one's child any more, whatever became of its environment (Chrome 159 clears its own); what
 *  carries its mark, if it began a session of its own; and what those started. (Linux's /proc; none elsewhere.) */
function leftOf({ kid, mark }) {
  let all; try { all = readdirSync("/proc").filter((d) => /^\d+$/.test(d)); } catch { return []; }
  const its = all.filter((d) => {
    try { const f = statOf(d); return f[0] !== "Z" && (+f[3] === kid.pid || carries(d, mark)); } catch { return false; }
  }).map(Number);
  return [...new Set(its.flatMap((p) => [p, ...descendants(p)]))];
}
/** Kills all that's left of a part. Again until there's none: one may be starting another. Once only: its number may be
 *  another process's later. */
function clear(part) {
  if (!part.kid.pid || part.cleared) return;
  part.cleared = true;
  for (let i = 0, left = [-part.kid.pid, ...leftOf(part)]; left.length && i < 20; i++, left = leftOf(part))
    for (const p of left) try { process.kill(p, "SIGKILL"); } catch {}
}
/** Stops a part: asked first, so that it can tidy up; then it, if it can't hear, and all it had started are killed. */
async function stop(part) {
  if (part.kid.exitCode === null && part.kid.signalCode === null) {
    part.kid.kill("SIGTERM");
    await Promise.race([part.ended, new Promise((r) => setTimeout(r, GRACE_MS))]);
  }
  clear(part);
}
/** In a part: if the suite is killed, nothing can stop its parts any more, so each ends itself, with what it started:
 *  within a second, or at once when it prints (nobody reads that now) or ends. */
function endWithSuite() {
  const suite = Number(process.env.SB_TEST_SUITE);
  if (!suite) return;
  const end = () => { try { process.kill(-process.pid, "SIGKILL"); } catch { process.exit(1); } };
  const look = () => { if (process.ppid !== suite) return end(); try { process.kill(suite, 0); } catch { end(); } };
  setInterval(look, 1000).unref();
  process.on("exit", look);
  for (const s of [process.stdout, process.stderr]) s.on("error", end);
}

/** In the process started: starts the parts, prints what they print, ends with their result, and never comes back. In
 *  a part: gives whether the k-th thing is this one's. */
export async function inParts(url, n, expected) {
  const args = process.argv.slice(2), one = process.env.PART;
  if (one !== undefined && args.length) throw new Error(`PART=${one} and ${args.join(" ")}: a part, or cases by name, not both`);
  if (one !== undefined && !(one.trim() && Number.isInteger(+one) && +one >= 0 && +one < n)) throw new Error(`PART=${one}: this suite has the parts 0 to ${n - 1}`);
  if (one !== undefined) { endWithSuite(); return (k) => k % n === +one; }
  if (process.env.PARTS === "1" || args.length) return () => true;
  const began = Date.now(), parts = [], run = randomUUID(), seconds = () => Math.round((Date.now() - began) / 1000);
  let good = 0, bad = 0, stopping = false;
  // (stopped from outside: the parts are too, with all they started; a second signal changes nothing)
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, async () => {
    if (stopping) return;
    stopping = true;
    await Promise.all(parts.map(stop));
    console.log(`FAIL (parts): stopped from outside (${s}) after ${seconds()} s`);
    process.exit(1);
  });
  const ends = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const id = `${run}-${i}`, mark = `SB_TEST_PART=${id}`;
    const kid = spawn(process.execPath, [fileURLToPath(url)], { env: { ...process.env, PART: String(i), SB_TEST_PART: id, SB_TEST_SUITE: String(process.pid) }, stdio: ["ignore", "pipe", "pipe"], detached: true }); // (a session of its own)
    let checks = 0, last = "", hung = false, gone;
    const ended = new Promise((r) => { gone = r; }), part = { kid, mark, ended };
    parts.push(part);
    const readers = [kid.stdout, kid.stderr].map((input) => createInterface({ input }));
    for (const from of readers) from.on("line", (l) => { if (/^ok\b/.test(l)) good++, checks++; else if (/^FAIL\b/.test(l)) bad++, checks++; last = l; console.log(l); });
    const code = await new Promise((r) => {
      kid.on("error", (e) => { console.log(String(e)); r(1); });
      kid.on("close", (c, signal) => { if (!hung) r(signal ?? c); });
      // (ended, but something it started has its output still: what it said by then is what counts)
      kid.on("exit", (c, signal) => { gone(); setTimeout(() => { if (!hung) r(signal ?? c); }, GRACE_MS); });
      setTimeout(async () => {
        if (kid.exitCode !== null || kid.signalCode !== null) return;
        hung = true;
        await stop(part);
        r("stopped");
      }, LIMIT_S * 1000);
    });
    if (stopping) await new Promise(() => {}); // (the signal's own end, above)
    clear(part);
    for (const from of readers) from.close();
    if (hung) console.log(`FAIL (parts): part ${i} was still running after ${LIMIT_S} s, and was stopped; the last it said: ${last || "nothing"}`);
    console.log(`  (part ${i} of ${n}: ${checks} checks, ${seconds()} s${code ? `, ended with ${code}` : ""})`);
    // (one that says nothing has tested nothing)
    return code === 0 && checks > 0 && !hung;
  }));
  const ran = good + bad, all = ends.every(Boolean) && !bad && ran === expected;
  if (ran !== expected) console.log(`FAIL (parts): ${ran} checks ran, and this suite has ${expected} (the number it gives inParts)`);
  console.log(`${good}/${good + bad} passed in ${n} parts at once${all ? ", all passed" : ", failed"}`);
  process.exit(all ? 0 : 1);
}
