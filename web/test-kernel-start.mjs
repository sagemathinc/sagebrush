// ci: web-browser/notebook order=170
// The kernel's start barrier (web/notebook/worker-kernel.js; the correctness review's
// CORR-PR68-3): nothing reaches a worker, no run, interact, question or check,
// until its onStart is done (the page's: the notebook's package set resolved
// and durably pinned, then sent); they go in the order asked.  A start that
// fails stops what waits, and the next run starts a new worker; nothing runs
// in the one whose start failed.  With a fake worker, no browser.
//   node web/test-kernel-start.mjs
import { readFileSync } from "node:fs";

// (an ES module in a CommonJS package: loaded from its text)
const source = readFileSync(new URL("./notebook/worker-kernel.js", import.meta.url), "utf8");
const { WorkerKernel } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

const ok = (c, msg) => {
  console.log((c ? "ok   " : "FAIL ") + msg);
  if (!c) process.exitCode = 1;
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const sink = (log, name) => ({ start() {}, out() {}, display() {}, interact() {}, clear() {}, done: () => log.push(`${name}:done`), stopped: (m) => log.push(`${name}:stopped:${m.trim()}`) });

// a held start: everything waits for it, then goes in order, after what onStart sent
{
  const sent = [], log = [], inits = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const workers = [];
  const k = new WorkerKernel({
    createWorker: () => {
      // (the init message, the worker's limits, goes first and at once:
      // web/worker.ts runs nothing before it; kept apart from what is asked)
      const w = { n: workers.length, postMessage: (m) => (m.init ? inits : sent).push({ w: w.n, ...m }), terminate() {} };
      workers.push(w);
      return w;
    },
    onStart: async (w) => {
      await gate;
      w.postMessage({ pkgset: "S" });
    },
  });
  k.on("execute", () => log.push("execute"));
  k.start();
  k.execute("a = 1", { mode: "python" }, sink(log, "a"));
  k.interact(7, { x: 1 }, sink(log, "i"));
  const asked = k.ask({ complete: "a" }, "python", "none");
  k.execute("b = 2", { mode: "python" }, sink(log, "b"));
  await tick();
  ok(sent.length === 0, `while the start is held nothing is sent to the worker (${JSON.stringify(sent)})`);
  ok(inits.length === 1 && inits[0].w === 0 && inits[0].init.limits === null, `but its limits, at once (the defaults: null) (${JSON.stringify(inits)})`);
  release();
  await k.started;
  await tick();
  ok(JSON.stringify(sent.map((m) => (m.pkgset ? "pkgset" : m.interact ? "interact" : m.complete ? "ask" : m.code))) === JSON.stringify(["pkgset", "a = 1", "interact", "ask", "b = 2"]), `then the package set first, and the rest in the order asked (${JSON.stringify(sent)})`);
  ok(sent.every((m) => m.w === 0), "all to the one worker");
  void asked;
}

// a failed start: what waits is stopped; the next run starts a new worker
{
  const sent = [], log = [];
  let fail = true, made = 0;
  const k = new WorkerKernel({
    createWorker: () => {
      const n = made++;
      return { postMessage: (m) => !m.init && sent.push({ w: n, ...m }), terminate: () => log.push(`terminate:${n}`) };
    },
    onStart: async (w) => {
      await tick();
      if (fail) throw new Error("its notebook was left before its package set was pinned");
      w.postMessage({ pkgset: "S" });
    },
  });
  const statuses = [];
  k.on("status", (s) => statuses.push(s));
  k.start();
  k.execute("a = 1", { mode: "python" }, sink(log, "a"));
  const checked = k.evaluate("answer == 1", 1, "python", 1000);
  await k.started;
  await tick();
  ok(sent.length === 0, `a start that fails sends nothing to its worker (${JSON.stringify(sent)})`);
  ok(log.some((l) => l.startsWith("a:stopped:The interpreter did not start: its notebook was left")), `the waiting run is stopped, saying why (${JSON.stringify(log)})`);
  ok((await checked).ok === false, "the waiting check is answered, not left waiting");
  ok(statuses.some((s) => s.includes("did not start")), "the status says so");
  fail = false;
  k.execute("b = 2", { mode: "python" }, sink(log, "b"));
  await k.started;
  await tick();
  ok(log.includes("terminate:0") && sent.length === 2 && sent.every((m) => m.w === 1) && sent[0].pkgset === "S" && sent[1].code === "b = 2", `the next run starts a new worker, its package set before its code (${JSON.stringify(sent)})`);
}

// a restart while a start is held: what was asked of the old worker never reaches either
{
  const sent = [], log = [];
  let release, made = 0;
  const k = new WorkerKernel({
    createWorker: () => {
      const n = made++;
      return { postMessage: (m) => !m.init && sent.push({ w: n, ...m }), terminate() {} };
    },
    onStart: async (w) => {
      if (made === 1) await new Promise((r) => (release = r));
      w.postMessage({ pkgset: "S" });
    },
  });
  k.start();
  k.execute("old = 1", { mode: "python" }, sink(log, "old"));
  await tick();
  k.restart();
  release();
  await tick();
  await tick();
  ok(!sent.some((m) => m.code === "old = 1"), `a run asked of a worker restarted before its start was done never runs (${JSON.stringify(sent)})`);
  ok(log.some((l) => l.startsWith("old:stopped")), "it is told it stopped");
}

// the limits each worker is given first: omitted or null, the defaults (null);
// anything else supplied passes on as it is, for the worker to refuse, never
// turned into the defaults (the correctness review CORR-FF93-1); one postMessage can't copy, as
// an object, refused all the same
{
  const initOf = (limits, cloneable = true) => {
    const inits = [];
    const o = { createWorker: () => ({ postMessage: (m) => { if (!cloneable && typeof m.init?.limits === "function") throw new Error("DataCloneError"); if (m.init) inits.push(m.init); }, terminate() {} }) };
    if (limits !== "omitted") o.limits = limits;
    new WorkerKernel(o).start();
    return inits;
  };
  ok(JSON.stringify(initOf("omitted")) === '[{"limits":null}]', "limits omitted: {limits: null}, the defaults");
  ok(JSON.stringify(initOf(null)) === '[{"limits":null}]', "limits null: the defaults");
  ok(JSON.stringify(initOf('{"ff.work": 100000}')) === '[{"limits":"{\\"ff.work\\": 100000}"}]', "a JSON text: passed on");
  for (const bad of [{ "ff.work": 100000 }, 42, false, [1], ""]) {
    const got = initOf(bad);
    ok(got.length === 1 && JSON.stringify(got[0].limits) === JSON.stringify(bad), `supplied ${JSON.stringify(bad)}: passed on as it is, not the defaults (${JSON.stringify(got)})`);
  }
  const fn = initOf(() => 1, false);
  ok(fn.length === 1 && fn[0].limits && typeof fn[0].limits === "object" && fn[0].limits.uncloneable === "function", `a function postMessage can't copy: an object the worker refuses (${JSON.stringify(fn)})`);
}

// a Stop while an interpreter starts after another that shared its flag: that flag is no way to stop this one, which is
// ended, and what waited for it is never asked of any
{
  const sent = [], made = [], log = [];
  let open = [];
  const k = new WorkerKernel({
    createWorker: () => { const w = { n: made.length, over: false, postMessage: (m) => { if (!m.init) sent.push([w.n, m.code]); }, terminate() { w.over = true; } }; made.push(w); return w; },
    onStart: () => new Promise((r) => open.push(r)),
  });
  const ready = async () => { for (const go of open.splice(0)) go(); await tick(); const w = made.at(-1); w.onmessage({ data: { ready: true, interrupt: new SharedArrayBuffer(8) } }); return w; };
  k.start();
  const first = await ready(), flag = k.interruptFlag;
  k.restart();
  k.execute("waits", { mode: "python", asked: k.refusals }, sink(log, "waits"));
  const second = made.at(-1);
  k.interrupt("stopped");
  await ready();
  ok(first.over && second.over && made.length === 3 && !sent.length && JSON.stringify(log) === '["waits:stopped:stopped"]' && Atomics.load(flag, 0) === 0, `Stop during a start: that interpreter ended, the run that waited never sent (${JSON.stringify([made.map((w) => w.over), sent, log])})`);
  k.execute("next", { mode: "python", asked: k.refusals }, sink(log, "next"));
  await tick();
  ok(JSON.stringify(sent) === '[[2,"next"]]', `and the next run goes to the one after it, once (${JSON.stringify(sent)})`);
  k.close();
}

// a Stop with many runs waiting behind the one under way: they are skipped at once, none asked of the worker, and the
// worker, which interrupts the one under way in its time, isn't replaced
{
  const sent = [], log = [];
  let w;
  const k = new WorkerKernel({ createWorker: () => (w = { postMessage: (m) => { if (!m.init) sent.push(m); }, interrupt() { setTimeout(() => w.onmessage({ data: { id: sent[0].id, done: true, error: true, interrupted: true, ms: 1 } }), 20); }, terminate() { log.push("terminated"); } }) });
  k.start();
  w.onmessage({ data: { ready: true } });
  const ends = { done: 0, skipped: 0, stopped: 0 }, entry = () => ({ start() {}, out() {}, done: () => ends.done++, skipped: (info) => { if (info === undefined) ends.skipped++; }, stopped: () => ends.stopped++ });
  for (let i = 0; i < 3001; i++) k.execute(`${i}`, { mode: "python", asked: k.refusals }, entry());
  w.onmessage({ data: { id: sent[0].id, start: true } });
  const t = performance.now();
  k.interrupt();
  await new Promise((r) => setTimeout(r, 60));
  const ms = performance.now() - t;
  ok(sent.length === 1 && ends.done === 1 && ends.skipped === 3000 && ends.stopped === 0 && k.pending.size === 0 && !log.length && ms < 1000, `Stop with 3,000 runs waiting: skipped at once, the worker kept (${JSON.stringify([sent.length, ends, k.pending.size, log, Math.round(ms)])})`);
  k.execute("next", { mode: "python", asked: k.refusals }, entry());
  await tick();
  ok(sent.at(-1).code === "next", "...and the next run is sent to it");
  k.close();
}
