// ci: web-browser/board-unit.1 order=31 runner=bun
// Which languages WorkerKernel (Sagebrush's own interpreter) runs, with a fake worker: its five, no mode, and a name it
// doesn't know go to the worker as ever; a fallback runtime's (GNU Octave, GNU R, CPython) is refused with an error naming
// it, and nothing is sent, journaled or left pending, on a started kernel or not. They were run as Python, status ok.
//   bun web/notebook/test-kernel-modes.mjs
import { WorkerKernel } from "./worker-kernel.js";
import { FALLBACK_BASE, LINK_MODES } from "./nbformat.js";

let fails = 0;
const check = (ok, what, detail) => { console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + JSON.stringify(detail))); if (!ok) fails++; };
const worker = { sent: [], postMessage(m) { this.sent.push(m); }, terminate() {} };
const k = new WorkerKernel({ createWorker: () => worker });
const events = [];
k.on("execute", (r) => events.push(r));
const run = (kernel, mode, code = "x = 3^2") => {
  const got = { out: "" };
  kernel.execute(code, { mode }, { start() { got.started = true; }, out(t, err) { got.out += t; got.err = err; }, display() { got.display = true; }, done(ms, info) { got.done = info; }, stopped(m) { got.stopped = m; } });
  return got;
};
const refusedAs = (g, name) => g.done?.error === true && g.err === true && g.out.startsWith(name + " can't run here, so nothing was run.") && !g.display && !g.stopped;
const names = { octave: "MATLAB (GNU Octave)", gnur: "R (GNU R)", cpython: "Python (CPython)" };
check(JSON.stringify(Object.keys(names).sort()) === JSON.stringify(Object.keys(FALLBACK_BASE).sort()) && Object.keys(FALLBACK_BASE).every(WorkerKernel.cantRun), "every fallback runtime's mode is refused");
for (const [m, name] of Object.entries(names)) check(refusedAs(run(k, m), name), `${m}: refused before the interpreter has started`, run(k, m));

k.start();
worker.onmessage({ data: { ready: true, version: "test" } });
await k.started;
const flags = (m) => ["sage", "magma", "matlab", "r"].filter((f) => m[f]);
for (const mode of [...LINK_MODES.filter((m) => !Object.hasOwn(FALLBACK_BASE, m)), undefined, "legacy"]) {
  const n = worker.sent.length;
  run(k, mode, "1");
  await Promise.resolve();
  const m = worker.sent.slice(n).find((x) => x.code === "1");
  check(m && JSON.stringify(flags(m)) === JSON.stringify(["sage", "magma", "matlab", "r"].includes(mode) ? [mode] : []), `${mode}: runs as before`, worker.sent.slice(n));
}
for (const [mode, name] of Object.entries(names)) {
  const n = worker.sent.length, e = events.length, p = k.pending.size;
  const g = run(k, mode);
  const done = await k.ask({ complete: "x" }, mode, "none"), more = await k.ask({ check: "x" }, mode, "none");
  check(refusedAs(g, name), `${mode}: an error naming the language`, g);
  check(worker.sent.length === n && events.length === e && k.pending.size === p, `${mode}: nothing sent, journaled or pending`, worker.sent.slice(n));
  check(done === "none" && more === "none", `${mode}: no completion or check in Python's words`);
}
const n = worker.sent.length;
void k.ask({ importInfo: true }, "octave", null);
check(worker.sent.slice(n).some((m) => m.importInfo), "a question that isn't about code is still asked");
if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log("ok: the languages Sagebrush's interpreter runs");
process.exit(0);
