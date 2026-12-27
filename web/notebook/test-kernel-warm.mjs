// ci: web-browser/board-unit.1 order=30 runner=bun
// X1 (design r3): WorkerKernel's per-language state, with a fake worker
// that answers when told.  One warm-up per language and interpreter while
// it is pending or ready, whatever the number of triggers; the next trigger
// tries again after an interrupted, failed or lost one, never on its own;
// an old interpreter's late answer changes nothing; a run's start isn't
// readiness; a warm-up is never a run (no journal events).
//   bun web/notebook/test-kernel-warm.mjs
import { WorkerKernel } from "./worker-kernel.js";

let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };

const workers = [];
const make = () => {
  const w = { sent: [], postMessage(m) { this.sent.push(m); }, terminate() { this.dead = true; }, onmessage: null, onerror: null };
  workers.push(w);
  return w;
};
const answer = (w, m) => w.onmessage({ data: m });
const warms = (w) => w.sent.filter((m) => m.warm);

const k = new WorkerKernel({ createWorker: make });
const events = [];
k.on("execute", (r) => events.push(["execute", r]));
k.on("run", (r) => events.push(["run", r]));
k.start();
let w = workers.at(-1);

// 1. a storm of triggers while the first warm-up is pending: one warm-up
const first = k.warm("sage");
for (let i = 0; i < 50; i++) k.warm("sage");
check(warms(w).length === 1, `50 triggers while pending: one warm-up sent (${warms(w).length})`);
check(k.warm("python") instanceof Promise && warms(w).length === 1, "Python: nothing sent");
const wid = warms(w)[0].id;
answer(w, { id: wid, warmed: "sage", ms: 5, mode: "sage", modeReady: true });
check((await first)?.warmed === "sage", "its answer resolves the warm-up");
check(k.modeState.get("sage")?.state === "ready", "ready after a warmed answer");
k.warm("sage");
check(warms(w).length === 1, "ready: no more warm-ups");
check(events.length === 0, "no journal events for a warm-up: " + JSON.stringify(events));

// 2. an interrupted, a failed and a lost (restart) warm-up: the next trigger tries once, nothing tries by itself
for (const [what, mode, reply] of [["interrupted", "magma", { warmed: null, interrupted: true, modeReady: false }], ["failed", "matlab", { warmed: null, error: "the matlab environment didn't load: x", modeReady: false }]]) {
  const before = warms(w).length;
  const p = k.warm(mode);
  const id = warms(w).at(-1).id;
  answer(w, { id, mode, ...reply });
  await p;
  check(!k.modeState.has(mode), `${what}: the entry is gone`);
  await new Promise((r) => setTimeout(r, 20));
  check(warms(w).length === before + 1, `${what}: nothing sent by itself`);
  k.warm(mode);
  k.warm(mode);
  check(warms(w).length === before + 2, `${what}: the next trigger sends exactly one`);
  answer(w, { id: warms(w).at(-1).id, warmed: mode, mode, modeReady: true });
  check(k.modeState.get(mode)?.state === "ready", `${what}: ready after its retry`);
}

// 3. an old interpreter's late answer can't touch the new one's entry
k.restart();
w = workers.at(-1);
const pOld = k.warm("matlab");
const oldW = w, oldId = warms(oldW).at(-1).id;
k.restart();
w = workers.at(-1);
check(k.modeState.size === 0, "a new interpreter starts with no entries");
check((await pOld)?.warmed === null, "the old interpreter's pending warm-up answered null");
k.warm("matlab");
check(warms(w).length === 1, "the new interpreter's trigger sends its own warm-up");
const newEntry = k.modeState.get("matlab");
answer(oldW, { id: oldId, warmed: "matlab", mode: "matlab", modeReady: true }); // (late, from the old worker: not even routed)
check(k.modeState.get("matlab") === newEntry && newEntry.state === "pending", "the old interpreter's late answer changes nothing");
answer(w, { id: warms(w)[0].id, warmed: "matlab", mode: "matlab", modeReady: true });
check(newEntry.state === "ready", "the new interpreter's own answer settles it");

// 4. runs: the start isn't readiness; done settles the run's own entry, and never a newer one
const sink = () => ({ start() {}, out() {}, display() {}, interact() {}, clear() {}, done() {}, stopped() {}, skipped() {} });
k.warm("sage");
answer(w, { id: warms(w).at(-1).id, warmed: "sage", mode: "sage", modeReady: true });
k.execute("1", { mode: "sage" }, sink()); // (sage is ready: no new entry)
check(k.modeState.get("sage").state === "ready", "a run in a ready language leaves it ready");
k.restart();
w = workers.at(-1);
k.execute("1", { mode: "sage" }, sink());
const run = w.sent.find((m) => m.code === "1");
check(k.modeState.get("sage")?.state === "pending", "a run makes its language pending");
answer(w, { id: run.id, start: true });
check(k.modeState.get("sage").state === "pending", "its start isn't readiness");
answer(w, { id: run.id, done: true, ms: 1, error: true, mode: "sage", modeReady: true });
check(k.modeState.get("sage").state === "ready", "a run whose code failed after its load succeeded: ready (modeReady)");
k.restart();
w = workers.at(-1);
k.execute("2", { mode: "sage" }, sink());
const run2 = w.sent.find((m) => m.code === "2");
answer(w, { id: run2.id, skipped: true });
check(!k.modeState.has("sage"), "a skipped run clears its own pending entry");
k.warm("sage");
const e2 = k.modeState.get("sage");
check(e2?.state === "pending" && warms(w).length === 1, "the next trigger makes a new entry");

// 5. a complete with no entry makes one; a complete during a pending warm-up shares it
k.restart();
w = workers.at(-1);
const pc = k.ask({ complete: "graphs." }, "sage", {});
check(k.modeState.get("sage")?.state === "pending", "Tab in Sage with no entry: pending");
k.warm("sage");
check(warms(w).length === 0, "a warm-up while Tab's load is pending: none sent");
const comp = w.sent.find((m) => m.complete !== undefined);
answer(w, { id: comp.id, matches: ["graphs.PetersenGraph"], prefix: "graphs.", mode: "sage", modeReady: true });
check((await pc).matches.length === 1 && k.modeState.get("sage").state === "ready", "Tab's answer: ready");
check(events.filter(([e]) => e === "execute").length === 3, "the journal saw only the three runs");

// 6. a start that fails (onStart rejects, e.g. the package set): the queued
// warm-up and run are stopped, their entries and claims gone, nothing asked
// by itself; the next user warm-up, even in a storm, makes exactly one
// request in the new interpreter, ready on its answer; the failed one's late
// messages settle nothing (the correctness review's X1-CODE-START)
{
  let reject = null;
  const starts = [];
  const k2 = new WorkerKernel({ createWorker: make, onStart: () => new Promise((res, rej) => { starts.push(res); reject = rej; }) });
  k2.start();
  const w1 = workers.at(-1);
  const pw = k2.warm("sage");
  k2.execute("1", { mode: "sage" }, sink());
  check(w1.sent.filter((m) => m.warm || m.code).length === 0 && k2.modeState.get("sage")?.state === "pending", "start held: the warm-up and run queued, pending");
  reject(new Error("the package set could not be resolved"));
  check((await pw)?.warmed === null, "the failed start answers the queued warm-up with its fallback");
  check(k2.modeState.size === 0 && k2.modeClaims.size === 0, "its entries and claims are gone");
  await new Promise((r) => setTimeout(r, 20));
  check(workers.at(-1) === w1, "nothing restarts or asks by itself");
  for (let i = 0; i < 50; i++) k2.warm("sage");
  const w2 = workers.at(-1);
  check(w2 !== w1, "the next user warm-up starts a new interpreter");
  check(k2.modeState.get("sage")?.gen === k2.generation, "its entry is the new interpreter's");
  starts.at(-1)();
  await new Promise((r) => setTimeout(r, 0));
  check(warms(w2).length === 1 && warms(w1).length === 0, `a storm of 50 after it: exactly one warm-up, in the new interpreter (${warms(w2).length})`);
  answer(w1, { id: 1, warmed: "sage", mode: "sage", modeReady: true });
  check(k2.modeState.get("sage").state === "pending", "the failed interpreter's late message settles nothing");
  answer(w2, { id: warms(w2)[0].id, warmed: "sage", mode: "sage", modeReady: true });
  check(k2.modeState.get("sage").state === "ready", "its answer: ready");
}

// 7. reading ahead (Magma's later modules): only after a Magma run, a step at a time, never while anything is in
// flight or soon after it was asked; none on a device with little memory; an end is the end for that interpreter
{
  const nav0 = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const device = (o) => Object.defineProperty(globalThis, "navigator", { value: o, configurable: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  globalThis.__sbAheadMs = 40;
  const open = () => { const k = new WorkerKernel({ createWorker: make }); k.start(); return [k, workers.at(-1)]; };
  const aheads = (w) => w.sent.filter((m) => m.ahead);
  const ran = (k, w, mode) => { k.execute("1", { mode }, sink()); const id = w.sent.at(-1).id; return () => answer(w, { id, done: true, ms: 1, mode, modeReady: true }); };
  const step = (w, ahead) => answer(w, { id: aheads(w).at(-1).id, warmed: "magma", ahead, mode: "magma", modeReady: true });

  device({ deviceMemory: 8 });
  let [k, w] = open();
  k.warm("magma");
  answer(w, { id: warms(w)[0].id, warmed: "magma", mode: "magma", modeReady: true });
  await wait(120);
  check(aheads(w).length === 0, "Magma warmed up and nothing run yet: nothing is read ahead");
  let finish = ran(k, w, "magma");
  await wait(120);
  check(aheads(w).length === 0, "nor while the first cell runs");
  finish();
  check(aheads(w).length === 0, "nor at once after it");
  await wait(120);
  check(aheads(w).length === 1 && aheads(w)[0].magma === true, `idle after it: one step (${aheads(w).length})`);
  await wait(120);
  check(aheads(w).length === 1, "the next waits for its answer");
  finish = ran(k, w, "python"); // (a cell run during a step)
  step(w, 2);
  await wait(120);
  check(aheads(w).length === 1, "a cell in flight: no step");
  finish();
  await wait(200);
  check(aheads(w).length === 2, `idle again: the next step (${aheads(w).length})`);
  step(w, 0);
  ran(k, w, "magma")();
  await wait(120);
  check(aheads(w).length === 2, "nothing left: no more in this interpreter");
  k.restart();
  w = workers.at(-1);
  await wait(120);
  check(aheads(w).length === 0, "a new interpreter: nothing before its own first run");
  ran(k, w, "magma")();
  await wait(120);
  check(aheads(w).length === 1, "and again after it");
  k.close();
  // a Stop while a step's download is on its way: the step is over for the page, and the cell's own answer is enough
  [k, w] = open();
  w.interrupt = () => {}; // (a worker that can be told of a Stop)
  ran(k, w, "magma")();
  await wait(120);
  const gen = k.generation, late = aheads(w).at(-1).id;
  let ended = ran(k, w, "python");
  k.interrupt();
  check(k.pending.size === 1, "Stop: only the cell is waited for");
  ended();
  await wait(2200);
  check(k.generation === gen, "the interpreter is kept past the 2 s a Stop allows");
  check(aheads(w).length === 1, "and nothing is read ahead after the Stop");
  answer(w, { id: late, warmed: "magma", ahead: 3, mode: "magma", modeReady: true });
  ran(k, w, "python")();
  await wait(120);
  check(aheads(w).length === 1, "nor once the download arrives, nor after a Python cell");
  ended = ran(k, w, "magma");
  k.interrupt();
  ended();
  await wait(120);
  check(aheads(w).length === 1, "nor after the Magma cell a Stop reached");
  ran(k, w, "magma")();
  await wait(120);
  check(aheads(w).length === 2, "but after the next Magma cell");
  // (a Stop between two steps, a cell running)
  step(w, 2);
  ended = ran(k, w, "python");
  k.interrupt();
  ended();
  await wait(120);
  check(aheads(w).length === 2, "a Stop between two steps ends it too");
  k.close();
  // (the runner: a step's files are named, the page has them when that answer comes, and the next request says so; a
  // Stop in between forgets it)
  [k, w] = open();
  w.interrupt = () => {};
  ran(k, w, "magma")();
  await wait(120);
  check(aheads(w).at(-1).got === undefined, "a step's first request doesn't say its files are here");
  answer(w, { id: aheads(w).at(-1).id, warmed: "magma", ahead: 1, need: ["u"], mode: "magma", modeReady: true });
  await wait(120);
  check(aheads(w).length === 2 && aheads(w)[1].got === true, "after an answer naming them, the next does");
  step(w, 1);
  await wait(120);
  check(aheads(w).length === 3 && aheads(w)[2].got === undefined, "and the one after it doesn't");
  k.close();
  // whatever ends during a step starts the whole wait again (600 ms here; between steps it is 250)
  for (const mode of ["magma", "python"]) {
    [k, w] = open();
    globalThis.__sbAheadMs = 600;
    ran(k, w, "magma")();
    await wait(700);
    check(aheads(w).length === 1, `${mode}: a step`);
    ended = ran(k, w, mode);
    ended();
    await wait(50);
    step(w, 3);
    await wait(400);
    check(aheads(w).length === 1, `${mode}: a cell that ended during it: not again after the short wait`);
    await wait(300);
    check(aheads(w).length === 2, `${mode}: but after the whole one`);
    step(w, 3);
    await wait(400);
    check(aheads(w).length === 3, `${mode}: and with nothing in between after the short one`);
    k.close();
  }
  globalThis.__sbAheadMs = 40;
  for (const [what, nav, mode, n] of [
    ["2 GB of memory", { deviceMemory: 2 }, "magma", 0],
    ["4 GB of memory", { deviceMemory: 4, maxTouchPoints: 5 }, "magma", 1],
    ["a phone that doesn't say its memory", { maxTouchPoints: 5 }, "magma", 0],
    ["a computer that doesn't say its memory", { maxTouchPoints: 0 }, "magma", 1],
    ["Save-Data", { deviceMemory: 8, connection: { saveData: true } }, "magma", 0],
    ["a slow connection", { deviceMemory: 8, connection: { effectiveType: "3g" } }, "magma", 0],
    ["a Sage run", { deviceMemory: 8 }, "sage", 0],
  ]) {
    device(nav);
    const [k, w] = open();
    ran(k, w, mode)();
    await wait(120);
    check(aheads(w).length === n, `${what}: ${n ? "a step" : "none"} (${aheads(w).length})`);
    k.close();
  }
  delete globalThis.__sbAheadMs;
  if (nav0) Object.defineProperty(globalThis, "navigator", nav0);
}

k.close?.();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
