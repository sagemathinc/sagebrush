// The page for test-graph-states.mjs: graph()'s states without the reactive scheduler (an R notebook, which is never
// reactive, and a Python one with the reactive notebook off), through the real WorkerKernel (a stand-in worker: a run
// of "stop()" raises, one of "later stop()" raises after a moment, any other run finishes) in the real notebook
// component; switched to another notebook (another interpreter) and back, as the page switches them.
import { createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const kernel = () => {
  const w = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const done = () => w.onmessage({ data: { id: m.id, done: true, ms: 1, ...(/stop\(\)$/.test(m.code) ? { error: true } : {}) } });
    queueMicrotask(() => { w.onmessage({ data: { id: m.id, start: true } }); if (m.code.startsWith("later")) setTimeout(done, 150); else done(); });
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
    // (another notebook shown, with its own interpreter, then this one again: its interpreter's record kept)
    const away = async () => {
      const doc = nb.snapshot();
      nb.setKernel(other);
      nb.load({ mode, cells: [{ id: "z", code: "1" }] });
      await sleep(20);
      return doc;
    };
    const back = async (doc) => {
      nb.setKernel(k, { stale: false });
      nb.load(doc);
      await sleep(20);
    };
    const other = kernel();
    await back(await away());
    r.back = states(nb);
    // (a run that raises after the notebook was switched away from: it ends meanwhile, shown on return)
    nb.setInput(nb.cells()[0], "later stop()");
    const late = nb.run(nb.cells()[0]);
    await sleep(20);
    const doc = await away();
    await late;
    await back(doc);
    r.late = states(nb)[0];
    // (a cell that ran, emptied and run: it ran nothing, its prompt [ ])
    nb.setInput(nb.cells()[0], "1+1");
    await nb.run(nb.cells()[0]);
    nb.setInput(nb.cells()[0], "  \n");
    await nb.run(nb.cells()[0]);
    await sleep(10);
    r.blank = [states(nb)[0], nb.cells()[0].n.textContent];
    // (run again: how it ends now, not how it ended before)
    nb.setInput(nb.cells()[1], "1");
    await nb.run(nb.cells()[1]);
    await sleep(10);
    r.rerun = states(nb)[1];
    out[name] = r;
    nb.destroy();
    k.close();
    other.close();
    root.remove();
  }
  // (the full page's notebook marks an output it loaded, not computed by this interpreter, stale (staleOnLoad): graph()
  // says so, as the cell does; a cell without an output or count is still not run)
  const k = kernel();
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false, staleOnLoad: true, mode: "r" });
  nb.load({ mode: "r", cells: [{ id: "a", code: "2" }, { id: "e", code: "3", n: 5, outputs: [{ output_type: "execute_result", execution_count: 5, data: { "text/plain": "3" }, metadata: {} }] }] });
  await sleep(20);
  out.staleOnLoad = states(nb);
  await nb.run(nb.cells()[1]);
  await sleep(10);
  out.staleRun = states(nb);
  nb.destroy();
  k.close();
  root.remove();
  return out;
};
window.ready = true;
