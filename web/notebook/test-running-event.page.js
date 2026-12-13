// The page for test-running-event.mjs: cells run through the real WorkerKernel (a stand-in worker that answers each
// run 40 ms later, an interact's rerun 150 ms later; code "interact" answers with an @interact of one button) in the
// real notebook component over the real journal store, the "running" events recorded.
import { W, N, H, createNotebook, WorkerKernel, analyzeCell, analysisToWire } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  const w0 = { terminate() {}, postMessage(m) {
    if (m.interact !== undefined) {
      w0.onmessage({ data: { id: m.id, start: true } });
      setTimeout(() => w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }), 150);
      return;
    }
    if (m.code === undefined) return;
    w0.onmessage({ data: { id: m.id, start: true } });
    if (m.code === "interact") w0.onmessage({ data: { id: m.id, interact: { id: "i1", name: "f", controls: [{ kind: "button", name: "go", text: "Go" }] } } });
    setTimeout(() => w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }), m.code === "slow" ? 400 : 40);
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "running-event", mainName: "running-event-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const cells = ["1+1", "2+2", "3+3", "interact", "slow"].map((code, i) => ({ id: `c${i}`, code }));
  const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "running", mode: "python", cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  let events = [], count = 0, peak = 0;
  const owners = [];
  nb.on("running", (on, owner) => { events.push(on); owners.push(owner === st); count += on ? 1 : -1; peak = Math.max(peak, count); });
  await nb.run(nb.cells()[0]);
  await sleep(60);
  const one = events;
  events = []; peak = 0;
  const all = Promise.all(nb.cells().slice(0, 3).map((c) => nb.run(c)));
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
  const out = { one, allEvents, peakAll, midAll, endAll, owned: owners.every(Boolean) && owners.length > 0 };
  out.twice = { events, midTwice, end: count };
  // (an interact's rerun shown on its cell, then the cell's own run before the rerun settles: one run under way for
  //  the cell, and none once both are done)
  const ci = nb.cells()[3];
  await nb.run(ci);
  await sleep(80);
  const button = ci.out.querySelector(".interact button");
  events = []; peak = 0;
  button?.click();
  await sleep(20);
  const afterClick = count;
  const own = nb.run(ci);
  await sleep(20);
  const midOwn = count;
  await own;
  await sleep(400);
  out.interact = { button: !!button, afterClick, midOwn, end: count, events };
  // (a cell settled that has no run under way (the interact cell run again clears its old controls, which settles it)
  //  while another cell runs: that other run is still counted)
  button?.click();
  await sleep(250);
  const slow = nb.run(nb.cells()[4]);
  await sleep(20);
  const rerun = nb.run(ci);
  await sleep(10);
  out.settleOther = { during: count };
  await Promise.all([slow, rerun]);
  await sleep(450);
  out.settleOther.end = count;
  // (a run started while notebook A is shown, which ends after notebook B is attached: its "running" false names A's
  //  store, the one it began in, never B's, #12690)
  const ownerEvents = [];
  const offOwner = nb.on("running", (on, owner) => ownerEvents.push({ on, a: owner === st, b: owner === stB, shownB: nb.store === stB }));
  const stB = { load: async () => ({ name: "b", mode: "python", cells: [{ id: "b1", type: "code", code: "b = 1" }] }), save: async () => "saved", subscribe: () => () => {} };
  const slowA = nb.run(nb.cells()[4]);
  await sleep(20);
  await nb.attach(stB);
  const afterAttach = count; // (A's run still under way: still counted once B is shown)
  await slowA.catch(() => {});
  await sleep(450);
  offOwner?.();
  out.switchOwner = { events: ownerEvents, afterAttach, end: count, shownB: nb.store === stB };
  nb.destroy();
  await st.release();
  root.remove();
  // (the reactive notebook: a cell whose status ends without a run under way (a syntax error: settled, never begun)
  //  while another cell runs: that other run still counts)
  const st1 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "running-reactive", mode: "python", cells: [{ id: "s", code: "slow" }, { id: "b", code: "bad = (" }] }, H);
  const root1 = document.body.appendChild(document.createElement("div"));
  const nb1 = createNotebook(root1, { kernel: k, reactive: true, analyzer: { analyze: async (code, mode) => {
    try { return analysisToWire(analyzeCell(code, "c", { mode })); } catch (e) { return { error: { kind: "syntax", message: String(e?.message ?? e) } }; }
  } } });
  await nb1.attach(st1);
  let rcount = 0;
  const revents = [];
  nb1.on("running", (on) => { revents.push(on); rcount += on ? 1 : -1; });
  const rslow = nb1.run(nb1.cells()[0]);
  await sleep(60);
  const before = rcount;
  await nb1.run(nb1.cells()[1]).catch(() => {});
  await sleep(30);
  out.reactive = { before, after: rcount, events: revents.slice() };
  await rslow;
  await sleep(500);
  out.reactive.end = rcount;
  // (Run all: the second cell queued by the scheduler while the first runs: both counted)
  nb1.cells()[1].ta.value = "y = 2"; nb1.cells()[1].ta.dispatchEvent(new Event("input"));
  await sleep(50);
  const rall = nb1.runAll();
  await sleep(80);
  out.reactive.queued = rcount;
  await rall;
  await sleep(600);
  out.reactive.queuedEnd = rcount;
  // (a cell the scheduler queued, deleted while it waits (the document replaced without it): its count goes)
  nb1.cells()[1].ta.value = "y = 3"; nb1.cells()[1].ta.dispatchEvent(new Event("input"));
  await sleep(50);
  const rall2 = nb1.runAll();
  await sleep(80);
  const beforeDelete = rcount;
  nb1.replace({ name: "running-reactive", mode: "python", cells: [{ id: "s", type: "code", code: "slow" }] });
  await sleep(10);
  await rall2.catch(() => {});
  await sleep(700);
  out.reactive.deleted = { beforeDelete, end: rcount };
  // (the same through the cell's Delete button)
  nb1.replace({ name: "running-reactive", mode: "python", cells: [{ id: "s", type: "code", code: "slow" }, { id: "b2", type: "code", code: "y = 4" }] });
  await sleep(100);
  const rall3 = nb1.runAll();
  await sleep(80);
  const beforeButton = rcount;
  nb1.cells()[1].el.querySelector('[data-a="del"]').click();
  await sleep(10);
  await rall3.catch(() => {});
  await sleep(700);
  out.reactive.button = { beforeButton, end: rcount };
  nb1.destroy();
  await st1.release();
  root1.remove();
  return out;
};
window.ready = true;
