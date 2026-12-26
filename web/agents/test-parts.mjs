// ci: none (imported by the suites that run in parts, not one itself)
// A suite whose parts don't need each other, run all at once: each part is this same file in a process of its own, with
// its own server, browser and host, so nothing is shared but the machine. Most of these suites' time is waiting (for a
// line to be given up, for something not to happen), which costs a machine nothing.
//
//   const mine = await inParts(import.meta.url, 3, 40);   (before anything is started; 40: how many checks it has)
//   if (mine(0)) { ... }  if (mine(1)) { ... }            (or mine(i) for the i-th case: any number, taken round)
// It fails if a check fails, a part ends badly or says nothing, a part is still running after five minutes (it's
// stopped then, with all it started), or another number of checks ran: a case that no part took, say.
// (test-parts-red.mjs: each of these)
//
// PARTS=1: all of it in one process, one after another. PART=2: that part alone. So is a run that names its cases.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { descendants } from "../test-port.mjs";

/** How long a part may take, and how long one that's been told to stop, or has ended, may still hold its output open. */
const LIMIT_S = Number(process.env.PART_LIMIT_S) > 0 ? Number(process.env.PART_LIMIT_S) : 300, GRACE_MS = 5000;

/** In the process started: starts the parts, prints what they print, ends with their result, and never comes back. In
 *  a part: gives whether the k-th thing is this one's. */
export async function inParts(url, n, expected) {
  const args = process.argv.slice(2), one = process.env.PART;
  if (one !== undefined && !(Number.isInteger(+one) && +one >= 0 && +one < n)) throw new Error(`PART=${one}: this suite has the parts 0 to ${n - 1}`);
  if (one !== undefined) return (k) => k % n === +one;
  if (process.env.PARTS === "1" || args.length) return () => true;
  const began = Date.now(), kids = [], seconds = () => Math.round((Date.now() - began) / 1000);
  let good = 0, bad = 0;
  // (stopped from outside: the parts are too)
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => { for (const k of kids) k.kill(s); process.exit(1); });
  const ends = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const kid = spawn(process.execPath, [fileURLToPath(url)], { env: { ...process.env, PART: String(i) }, stdio: ["ignore", "pipe", "pipe"] });
    kids.push(kid);
    let checks = 0, last = "", hung = false, gone;
    const ended = new Promise((r) => { gone = r; });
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
        // (asked first, so that it can tidy up; then it, if it can't hear, and whatever it had started are killed)
        const all = [kid.pid, ...descendants(kid.pid)];
        kid.kill("SIGTERM");
        await Promise.race([ended, new Promise((r) => setTimeout(r, GRACE_MS))]);
        for (const p of all) try { process.kill(p, "SIGKILL"); } catch {}
        r("stopped");
      }, LIMIT_S * 1000);
    });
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
