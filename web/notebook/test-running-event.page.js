// The page for test-running-event.mjs: cells run through the real WorkerKernel (a stand-in worker that answers each
// run 40 ms later) in the real notebook component over the real journal store, the "running" events recorded.
import { W, N, H, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    w0.onmessage({ data: { id: m.id, start: true } });
    setTimeout(() => w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }), 40);
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "running-event", mainName: "running-event-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const cells = ["1+1", "2+2", "3+3"].map((code, i) => ({ id: `c${i}`, code }));
  const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "running", mode: "python", cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  let events = [], count = 0, peak = 0;
  nb.on("running", (on) => { events.push(on); count += on ? 1 : -1; peak = Math.max(peak, count); });
  await nb.run(nb.cells()[0]);
  await sleep(60);
  const one = events;
  events = []; peak = 0;
  const all = nb.runAll();
  await sleep(10);
  const midAll = count;
  await all;
  await sleep(200);
  const allEvents = events, peakAll = peak, endAll = count;
  // (the same cell run again while its first run is out: still one run under way for it, and none after)
  events = []; peak = 0;
  const c0 = nb.cells()[0];
  const twice = Promise.all([nb.run(c0), (async () => { await sleep(5); return nb.run(c0); })()]);
  await sleep(10);
  const midTwice = count;
  await twice;
  await sleep(200);
  const out = { one, allEvents, peakAll, midAll, endAll };
  out.twice = { events, midTwice, end: count };
  nb.destroy();
  await st.release();
  root.remove();
  return out;
};
window.ready = true;
