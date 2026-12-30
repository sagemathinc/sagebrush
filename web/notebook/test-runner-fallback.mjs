// ci: web-browser/board-unit.1 order=40 runner=bun
// The runner's fallback (web/notebook/runner-worker.js) is made only when the
// runner's page can't be had, and never runs by itself what was waiting for
// the runner (the correctness review's CORR-CAP-4): a run or a question sent
// before is answered as not run, saying so, and never posted to the plain
// worker; what isn't code (files) is given to it; what is asked after that,
// as the person runs it again, runs there.  With handOver (the Agents page)
// what waited is given to it whole, and runs there once.  Once the runner's page is there
// no fallback is made: an error before its interpreter's first word is said
// and what waits answered as not run, and one that says nothing is waited
// for.  Through WorkerKernel too: the run's sink is told, nothing waits for
// good, and a sink that can be skipped (a cell's) is, with the reason.
//   bun web/notebook/test-runner-fallback.mjs
let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };

// (a page as RunnerWorker sees it: a frame loaded by hand (load()), timers fired by hand, what the frame says to the page
// (hello()), and whether the runner's page can be had when this page asks for it)
let ch, timers = [], reach = true, frame, listeners = new Set();
globalThis.addEventListener = (t, f) => t === "message" && listeners.add(f);
globalThis.removeEventListener = (t, f) => t === "message" && listeners.delete(f);
globalThis.MessageChannel = class { constructor() { ch = this; this.port1 = { close() {}, postMessage: (m) => this.port1.sent.push(m), sent: [] }; this.port2 = {}; } };
globalThis.location = { href: "https://sagebrush.test/" };
globalThis.fetch = async () => { if (!reach) throw new TypeError("Failed to fetch"); return { ok: true, text: async () => "" }; };
globalThis.document = { createElement: () => (frame = { setAttribute() {}, style: {}, addEventListener(t, f) { this[t] = f; }, remove() { this.gone = true; }, contentWindow: { postMessage() {} } }), body: { appendChild() {}, append() {} } };
const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
globalThis.setTimeout = (f, ms) => { const t = { f, ms, on: true }; timers.push(t); return t; };
globalThis.clearTimeout = (t) => { if (t && typeof t === "object") t.on = false; };
const fire = (ms) => { for (const t of timers.splice(0)) if (t.on && (ms === undefined || t.ms === ms)) t.f(); else timers.push(t); };

const settle = () => new Promise((r) => realSet(r, 0));
const hello = (source = frame.contentWindow) => { for (const f of [...listeners]) f({ source, data: { sagebrushRunnerHere: 1 } }); };
const everyTimer = async () => { for (let i = 0; i < 5; i++) { fire(); await settle(); } };

const { RunnerWorker, NOT_RUN } = await import("./runner-worker.js");

/** A RunnerWorker with a fallback whose worker records what it is given. */
function make(o = {}) {
  timers = [];
  listeners.clear();
  const plain = [];
  let made = 0;
  const w = new RunnerWorker("runner/", { fallback: () => { made++; return { postMessage: (m) => plain.push(m), terminate() {} }; }, ...o });
  const said = [];
  w.onmessage = (e) => said.push(e.data);
  const errors = [];
  w.onerror = (e) => errors.push(e);
  return { w, plain, said, errors, frame, port: ch.port1, made: () => made };
}
const run = (id, code = "print('RAN')") => ({ id, code, sage: false, magma: false, matlab: false });
const notRun = (said, id) => said.some((d) => d.id === id && d.stream === "stderr" && d.text === NOT_RUN) && said.some((d) => d.id === id && d.done && d.error);

// 1. the frame doesn't load and its page can't be had (offline, say): given up; the run queued before isn't run
for (const loads of [false, true]) {
  reach = loads; // (an error page in its place loads, in Chromium: the interpreter's script is had, kept by the service worker)
  const t = make();
  t.w.postMessage({ files: [["/data.csv", "x"]] });
  t.w.postMessage(run(1));
  t.w.postMessage({ id: 2, complete: "pri" });
  if (loads) await t.frame.load();
  fire();
  await settle();
  check(t.made() === 1, `the frame's page can't be had (${loads ? "an error page loaded" : "nothing loaded"}): a fallback made`);
  check(!t.plain.some((m) => m.id !== undefined), "…no run or question queued before is posted to it");
  check(t.plain.some((m) => m.files), "…what isn't code (files) given to it");
  check(notRun(t.said, 1), "…the queued run answered as not run, saying why");
  check(t.said.some((d) => d.id === 2 && d.skipped), "…the queued question answered as skipped");
  t.w.postMessage(run(3));
  check(t.plain.some((m) => m.id === 3 && m.code), "…a run asked for after that, as the person runs it again, runs in it");
}

// 1a. the same with handOver: what waited, a run and a question too, goes to the fallback as it was, once and in its order,
// and is answered there; but only where the frame's page can't be had
for (const loads of [false, true]) {
  reach = loads;
  const t = make({ handOver: true }), all = [{ files: [["/data.csv", "x"]] }, run(1), { id: 2, complete: "pri" }];
  for (const m of all) t.w.postMessage(m);
  if (loads) await t.frame.load();
  check(t.made() === 0 && !t.plain.length, "handOver: nothing runs before the frame is given up");
  fire();
  await settle();
  check(t.made() === 1 && JSON.stringify(t.plain) === JSON.stringify(all) && !t.said.length, `handOver, ${loads ? "an error page loaded" : "nothing loaded"}: what waited goes to the fallback once, in its order: ` + JSON.stringify(t.plain));
}
for (const there of [(t) => hello(), (t) => t.port.onmessage({ data: { runnerReady: 1 } })]) {
  const t = make({ handOver: true });
  t.w.postMessage(run(1));
  there(t);
  t.port.onmessage({ data: { runnerError: "the worker could not start" } });
  await everyTimer();
  check(t.made() === 0 && t.said.some((d) => d.id === 1 && d.notRun), "handOver, the runner's page there and its interpreter failing: said, no fallback");
}

// 1b. slow, or refused by something in the browser: the frame hasn't loaded, but its page can be had: waited for, and
// said long after, never a fallback
{
  const t = make();
  t.w.postMessage(run(1));
  fire(5000);
  await settle();
  check(t.made() === 0 && !t.errors.length && !t.said.length, "a frame not loaded yet whose page can be had: waited for");
  await everyTimer();
  check(t.made() === 0 && t.errors.length === 1 && t.said.some((d) => d.id === 1 && d.notRun && /its page didn't load/.test(d.text)), "…and one that never loads is said: no fallback");
}

// 1c. its page there (it says so first), then slow: the interpreter's script never comes, no timer gives it up; the same
// word from another window is not its
{
  const fetched = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {});
  const t = make();
  t.w.postMessage(run(1));
  hello({});
  check(listeners.size === 1, "another window's word isn't the frame's");
  hello();
  void t.frame.load();
  await everyTimer();
  check(t.made() === 0 && !t.errors.length && !t.said.length, "the runner's page there, its interpreter's script slow: waited for, no fallback");
  globalThis.fetch = fetched;
}

// 1d. its page there, and the interpreter's script can't be had: said, no fallback
{
  reach = false;
  const t = make();
  t.w.postMessage(run(1));
  hello();
  await t.frame.load();
  await everyTimer();
  check(t.made() === 0 && t.errors.length === 1 && t.said.some((d) => d.id === 1 && d.notRun), "the runner's page there, its interpreter's script not to be had: said, no fallback");
  reach = true;
}

// 2. the frame says its interpreter failed (an error before it said anything): said, no fallback, and nothing runs, neither
// the run queued before nor one asked later
for (const answered of [true, false]) {
  const t = make();
  if (answered) t.port.onmessage({ data: { runnerReady: 1 } });
  t.w.postMessage(run(1));
  if (answered) check(t.port.sent.some((m) => m.id === 1), "(the run sent to the runner, kept until it answers)");
  t.port.onmessage({ data: { runnerError: "the worker could not start" } });
  t.w.postMessage(run(2));
  await everyTimer();
  check(t.made() === 0 && t.errors.length === 1 && /couldn't start in its sandbox \(the worker could not start\)/.test(t.errors[0].message) && t.frame.gone, "an error from the runner before its interpreter's first word: said, no fallback");
  for (const id of [1, 2]) check(t.said.some((d) => d.id === id && d.stream === "stderr" && /^This code wasn't run: .*the worker could not start/.test(d.text)) && t.said.some((d) => d.id === id && d.done && d.error), "…and each run answered as not run, with the error");
}

// 3. the runner answered, but its interpreter says nothing once it has a run (slow): waited for, never a fallback
{
  const t = make();
  t.port.onmessage({ data: { runnerReady: 1 } });
  t.w.postMessage(run(1));
  await everyTimer();
  check(t.made() === 0 && !t.errors.length && !t.said.length, "the runner's interpreter silent after a run was queued: waited for, no fallback");
}

// 4. the runner's interpreter answered: nothing is held for a fallback, and none is made
{
  const t = make();
  t.port.onmessage({ data: { runnerReady: 1 } });
  t.w.postMessage(run(1));
  t.port.onmessage({ data: { ready: true } });
  fire();
  check(t.made() === 0, "a runner that answered: never given up");
}

// 5. through WorkerKernel: the run's sink is told it wasn't run, and is done (nothing waits for good)
{
  const { WorkerKernel } = await import("./worker-kernel.js");
  reach = false;
  let t;
  const k = new WorkerKernel({ createWorker: () => (t = make()).w });
  k.start?.();
  const out = [];
  let done = null;
  k.execute("print('RAN')", { mode: "python" }, { out: (s, err) => out.push([s, err]), display() {}, interact() {}, clear() {}, start() {}, done: (ms, r) => (done = r), stopped: (s) => (done = { stopped: s }) });
  fire(5000);
  await settle();
  check(t && !t.plain.some((m) => m.code), "WorkerKernel: the run queued before the runner was given up isn't posted to the fallback");
  check(out.some(([s, err]) => err && s === NOT_RUN), "…its output says it wasn't run, and why");
  check(done?.error === true, "…and it is done, as failed: " + JSON.stringify(done));
  reach = true;
  const k2 = new WorkerKernel({ createWorker: () => (t = make()).w });
  k2.start();
  let skipped = null;
  k2.execute("1", { mode: "python" }, { out() {}, start() {}, done() {}, stopped() {}, skipped: (info) => (skipped = info) });
  t.port.onmessage({ data: { runnerError: "no shared memory" } });
  check(skipped?.notRun === "unstarted" && /no shared memory/.test(skipped.note) && k2.pending.size === 0 && k2.generation === 1, "…a cell's sink is skipped, with the reason, and the interpreter isn't started over and over");
  k.close(); k2.close();
}

// 6. through WorkerKernel, a run that waits for the kernel's own start (a project's files, say) when the runner is given up:
// not run once the start is done, and its question skipped; asked again, before the start is done too, it runs
{
  const { WorkerKernel } = await import("./worker-kernel.js");
  for (const early of [false, true]) {
    reach = false;
    let t, started;
    const k = new WorkerKernel({ createWorker: () => (t = make()).w, onStart: () => new Promise((r) => (started = r)) });
    k.start();
    let skipped = null, asked;
    k.execute("print('RAN')", { mode: "python" }, { out() {}, start() {}, done() {}, stopped() {}, skipped: (info) => (skipped = info) });
    void k.ask({ complete: "pri" }, "python", null).then((r) => (asked = r));
    fire(5000);
    await settle();
    check(t.made() === 1 && skipped?.notRun === "unstarted" && skipped.note === NOT_RUN && asked?.skipped && k.pending.size === 0, "a run and a question held for the kernel's start when the runner is given up: answered as not run");
    const again = () => k.execute("print('AGAIN')", { mode: "python" }, { out() {}, start() {}, done() {}, stopped() {} });
    if (early) again();
    started();
    await settle();
    if (!early) again();
    const ran = t.plain.filter((m) => m.id !== undefined).map((m) => m.code);
    check(JSON.stringify(ran) === JSON.stringify(["print('AGAIN')"]), `…and only what is asked after that${early ? ", still before the start is done," : ""} runs in the fallback: ` + JSON.stringify(ran));
    k.close();
  }
  reach = true;
}

// 7. the same with handOver: the run that waits for the kernel's own start runs in the fallback once the start is done, once
{
  const { WorkerKernel } = await import("./worker-kernel.js");
  reach = false;
  let t, started, skipped = null;
  const k = new WorkerKernel({ createWorker: () => (t = make({ handOver: true })).w, onStart: () => new Promise((r) => (started = r)) });
  k.start();
  k.execute("print('RAN')", { mode: "python" }, { out() {}, start() {}, done() {}, stopped() {}, skipped: (info) => (skipped = info) });
  fire(5000);
  await settle();
  check(t.made() === 1 && !skipped && !t.plain.some((m) => m.code), "handOver: a run held for the kernel's start still waits for it");
  started();
  await settle();
  check(!skipped && JSON.stringify(t.plain.filter((m) => m.id !== undefined).map((m) => m.code)) === JSON.stringify(["print('RAN')"]), "…and then runs in the fallback, once");
  k.close();
  reach = true;
}

globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear;
if (fails.length) {
  console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`ok: the runner's fallback, ${checks} checks`);
