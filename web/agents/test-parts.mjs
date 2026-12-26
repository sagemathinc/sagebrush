// ci: none (imported by the suites that run in parts, not one itself)
// A suite whose parts don't need each other, run all at once: each part is this same file in a process of its own, with
// its own server, browser and host, so nothing is shared but the machine. Most of these suites' time is waiting (for a
// line to be given up, for something not to happen), which costs a machine nothing.
//
//   const mine = await inParts(import.meta.url, 3, 40);   (before anything is started; 40: how many checks it has)
//   if (mine(0)) { ... }  if (mine(1)) { ... }            (or mine(i) for the i-th case: any number, taken round)
// It fails if a check fails, a part ends badly or says nothing, or another number of checks ran: a case that no part
// took, say.
//
// PARTS=1: all of it in one process, one after another. PART=2: that part alone. So is a run that names its cases.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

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
    let checks = 0;
    const lines = [kid.stdout, kid.stderr].map(async (from) => { for await (const l of createInterface({ input: from })) { if (/^ok\b/.test(l)) good++, checks++; else if (/^FAIL\b/.test(l)) bad++, checks++; console.log(l); } });
    const code = await new Promise((r) => { kid.on("error", (e) => { console.log(String(e)); r(1); }); kid.on("close", (c, signal) => r(signal ?? c)); });
    await Promise.all(lines);
    console.log(`  (part ${i} of ${n}: ${checks} checks, ${seconds()} s${code ? `, ended with ${code}` : ""})`);
    // (one that says nothing has tested nothing)
    return code === 0 && checks > 0;
  }));
  const ran = good + bad, all = ends.every(Boolean) && !bad && ran === expected;
  if (ran !== expected) console.log(`FAIL (parts): ${ran} checks ran, and this suite has ${expected} (the number it gives inParts)`);
  console.log(`${good}/${good + bad} passed in ${n} parts at once${all ? ", all passed" : ", failed"}`);
  process.exit(all ? 0 : 1);
}
