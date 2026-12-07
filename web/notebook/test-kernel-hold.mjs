// ci: web-browser/board-unit.1 order=25 runner=bun
// A run whose interpreter's messages are held (WorkerKernel.holdMessages) for a save that never settles still finishes:
// the hold is bounded, and the run's done is delivered once it is given up, the stall said (#4894: cells that never
// finished in the course-notebook speed lane). The hold is the page's own, index.html's pinUsedPkgset (the package set
// pinned at its first use, then nb.saved()), against a fake notebook whose save never answers; the interpreter is a
// fake worker the test answers for.
//   bun web/notebook/test-kernel-hold.mjs
import { readFileSync } from "node:fs";
import { WorkerKernel } from "./worker-kernel.js";

let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.__sbHoldMs = 400;

// (index.html's notebookPkgset and pinUsedPkgset, as web/test-pkgset-pin.mjs takes them)
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = html.indexOf("let latestPkgset;"), end = html.indexOf("\nfunction makeKernel", start);
if (start < 0 || end < 0) throw new Error("pinUsedPkgset not found in index.html");
const S = "a".repeat(64);
let saves = 0;
const nb = { meta: {}, setMeta(x) { Object.assign(this.meta, x); }, saved() { saves++; return new Promise(() => {}); } };
const [pinUsedPkgset] = new Function("nb", "current", "LOCAL", "statusEl", "fetch", html.slice(start, end) + "\nreturn [pinUsedPkgset];")(nb, { id: "n" }, false, { textContent: "" }, async () => ({ ok: true, json: async () => ({ id: S }) }));

// a fake worker: what the kernel posts is kept; the test sends its answers
const posted = [];
let w;
const k = new WorkerKernel({ createWorker: () => (w = { postMessage(m) { posted.push(m); }, terminate() {}, onmessage: null, onerror: null }) });
const stalls = [];
k.on("holdStalled", (ms) => stalls.push(ms));
const warned = [];
const warn = console.warn;
console.warn = (...a) => warned.push(a.join(" "));
k.start();
w.onmessage({ data: { ready: true } });
const answer = (m) => w.onmessage({ data: m });
const runOne = (code) => {
  const t = { done: false, at: 0, info: null };
  const t0 = Date.now();
  k.execute(code, { mode: "python" }, { start() {}, out() {}, display() {}, interact() {}, clear() {}, stopped() {}, done(ms, info) { t.done = true; t.at = Date.now() - t0; t.info = info; } });
  t.id = posted.filter((m) => typeof m.code === "string").at(-1)?.id;
  return t;
};

// 1. the set's first use pins it and holds the messages; the save never answers; the run's done comes all the same,
//    after the bound, not before it (the hold still keeps them back while it can)
{
  const t = runOne("import seaborn");
  answer({ id: t.id, start: true });
  k.holdMessages(pinUsedPkgset("n", S)); // (index.html's onMessage, on {pkgsetUsed: S} from this worker)
  answer({ id: t.id, stream: "stdout", text: "x\n" });
  answer({ id: t.id, done: true, ms: 5 });
  await sleep(100);
  check(!t.done, "held while the save is pending (within the bound)");
  check(nb.meta.pkgset === S && saves === 1, "the set was pinned and its save asked for");
  await sleep(700);
  check(t.done && t.info && !t.info.error, `the run finished though the save never did (${t.at} ms)`);
  check(t.at >= 350 && t.at < 1500, "at the bound, not before it nor long after");
  check(stalls.length === 1 && stalls[0] === 400, "the stall is an event: " + JSON.stringify(stalls));
  check(warned.some((s) => /held 0.4 s for a save/.test(s)), "and said on the console");
  check(k.held === null && k.pending.size === 0, "nothing held or pending after");
}
// 2. after it, a run is delivered at once (no hold left behind)
{
  const t = runOne("1 + 1");
  answer({ id: t.id, start: true });
  answer({ id: t.id, done: true, ms: 1 });
  await sleep(20);
  check(t.done && t.at < 200, `the next run isn't held (${t.at} ms)`);
}
// 3. a hold that settles in time releases at once, with no stall said
{
  const t = runOne("2 + 2");
  answer({ id: t.id, start: true });
  k.holdMessages(sleep(50));
  answer({ id: t.id, done: true, ms: 1 });
  await sleep(20);
  check(!t.done, "held while a short hold is pending");
  await sleep(120);
  check(t.done && stalls.length === 1, "released when it settled, with no stall said");
}
console.warn = warn;
k.close?.();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
