// The page for test-graph-states.mjs: graph()'s states without the reactive scheduler (an R notebook, which is never
// reactive, and a Python one with the reactive notebook off), through the real WorkerKernel (a stand-in worker: a run
// of "stop()" raises, any other run finishes) in the real notebook component.
import { createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const kernel = () => {
  const w = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    queueMicrotask(() => { w.onmessage({ data: { id: m.id, start: true } }); w.onmessage({ data: { id: m.id, done: true, ms: 1, ...(m.code === "stop()" ? { error: true } : {}) } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w });
  k.start();
  // (a Stop's KeyboardInterrupt, as the kernel reports it: the run of "slow" ended interrupted)
  const execute = k.execute.bind(k);
  k.execute = (code, o, sink) => execute(code, o, code === "slow" ? { ...sink, done: (ms, info) => sink.done(ms, { ...info, interrupted: true }) } : sink);
  return k;
};
const states = (nb) => nb.graph().map((c) => c.state);

window.run = async () => {
  const out = {};
  for (const [name, mode, reactive] of [["r", "r", true], ["python", "python", false]]) {
    const k = kernel();
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { kernel: k, reactive, analyzer: { analyze: async () => ({ error: { kind: "syntax", message: "unused" } }) } });
    // (the last cell has an output and a count from an earlier session, as a file loaded has)
    nb.load({ mode, cells: [{ id: "a", code: "2" }, { id: "b", code: "stop()" }, { id: "c", code: "slow" }, { id: "d", code: "" }, { id: "e", code: "3", n: 5, outputs: [{ output_type: "execute_result", execution_count: 5, data: { "text/plain": "3" }, metadata: {} }] }] });
    await sleep(20);
    const r = { reactiveOn: nb.reactiveOn, fresh: states(nb), prompts: nb.cells().map((c) => c.n.textContent) };
    for (let i = 0; i < 4; i++) { await nb.run(nb.cells()[i]); await sleep(10); }
    r.ran = states(nb);
    // (run again: how it ends now, not how it ended before)
    nb.setInput(nb.cells()[1], "1");
    await nb.run(nb.cells()[1]);
    await sleep(10);
    r.rerun = states(nb)[1];
    out[name] = r;
    nb.destroy();
    k.close();
    root.remove();
  }
  return out;
};
window.ready = true;
