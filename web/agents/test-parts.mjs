// ci: none (imported by the suites that run in parts, not one itself)
// A suite whose parts don't need each other, run all at once: each part is this same file in a process of its own, with
// its own server, browser and host, so nothing is shared but the machine. Most of these suites' time is waiting (for a
// line to be given up, for something not to happen), which costs a machine nothing.
//
//   const mine = await inParts(import.meta.url, 3, 40);   (before anything is started; 40: how many checks it has)
//   if (mine(0)) { ... }  if (mine(1)) { ... }            (or mine(i) for the i-th case: any number, taken round)
// It fails if a check fails, a part ends badly or says nothing, a part is still running after five minutes (it's
// stopped then), or another number of checks ran: a case that no part took, say.
// Whatever a part started ends with it, however it ends: by itself, killed, still running, or the suite stopped from
// outside.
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

/** The processes that carry a part's mark, which all it starts inherit: they're found so when the part itself is gone
 *  and they're no one's children any more (Linux's /proc; none elsewhere). */
function marked(mark) {
  let all; try { all = readdirSync("/proc").filter((d) => /^\d+$/.test(d)); } catch { return []; }
  return all.filter((d) => { try { return readFileSync(`/proc/${d}/environ`, "utf8").split("\0").includes(mark); } catch { return false; } }).map(Number);
}
/** When process `p` began, which with its number is that process and no later one; undefined: it's gone (or dead, and
 *  only not collected yet). */
function began(p) {
  try { const s = readFileSync(`/proc/${p}/stat`, "utf8"), f = s.slice(s.lastIndexOf(")") + 2).split(" "); return f[0] === "Z" ? undefined : f[19]; } catch { return undefined; }
}
/** What a part has started, as far as it's seen: looked at every now and then, for when the part is gone its children are
 *  no one's, and a browser's mark can't be read (Chrome 159 clears its own environment). */
function look({ kid, seen }) {
  for (const p of [kid.pid, ...seen.keys()]) for (const c of p && (p === kid.pid ? alive(kid) : began(p) === seen.get(p)) ? descendants(p) : []) if (!seen.has(c)) { const b = began(c); if (b) seen.set(c, b); }
}
const alive = (kid) => !!kid.pid && kid.exitCode === null && kid.signalCode === null;
/** Kills all that's left of a part: itself, what it was seen to start and what carries its mark, with what those started.
 *  Again until there's none: one may be starting another. */
function clear(part) {
  const { kid, mark, seen } = part;
  look(part);
  if (alive(kid)) kid.kill("SIGKILL");
  for (let i = 0; i < 20; i++) {
    const left = new Set([...[...seen].filter(([p, b]) => began(p) === b).map(([p]) => p), ...marked(mark)].flatMap((p) => [p, ...descendants(p)]));
    if (!left.size) return;
    for (const p of left) try { process.kill(p, "SIGKILL"); } catch {}
  }
}
/** Stops a part: asked first, so that it can tidy up; then it, if it can't hear, and all it had started are killed. */
async function stop(part) {
  look(part);
  if (alive(part.kid)) {
    part.kid.kill("SIGTERM");
    await Promise.race([part.ended, new Promise((r) => setTimeout(r, GRACE_MS))]);
  }
  clear(part);
}

/** In the process started: starts the parts, prints what they print, ends with their result, and never comes back. In
 *  a part: gives whether the k-th thing is this one's. */
export async function inParts(url, n, expected) {
  const args = process.argv.slice(2), one = process.env.PART;
  if (one !== undefined && args.length) throw new Error(`PART=${one} and ${args.join(" ")}: a part, or cases by name, not both`);
  if (one !== undefined && !(one.trim() && Number.isInteger(+one) && +one >= 0 && +one < n)) throw new Error(`PART=${one}: this suite has the parts 0 to ${n - 1}`);
  if (one !== undefined) return (k) => k % n === +one;
  if (process.env.PARTS === "1" || args.length) return () => true;
  const since = Date.now(), parts = [], run = randomUUID(), seconds = () => Math.round((Date.now() - since) / 1000);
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
    const kid = spawn(process.execPath, [fileURLToPath(url)], { env: { ...process.env, PART: String(i), SB_TEST_PART: id }, stdio: ["ignore", "pipe", "pipe"] });
    let checks = 0, last = "", hung = false, gone;
    const ended = new Promise((r) => { gone = r; }), part = { kid, mark, ended, seen: new Map() }, looks = setInterval(() => look(part), 500);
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
    clearInterval(looks);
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
