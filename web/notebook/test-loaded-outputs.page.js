// The page for test-loaded-outputs.mjs: notebooks with saved outputs opened in the real notebook component over the real
// journal store; one cell run through the real WorkerKernel (a stand-in worker streaming a progress line in parts).
import * as ALL from "./all.js";
const { W, N, H, createNotebook, WorkerKernel } = ALL;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "loaded-out", mainName: "loaded-out-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const mixedIn = [{ output_type: "stream", name: "stdout", text: "x\n" }, { output_type: "display_data", data: { "text/plain": "42" }, metadata: {} }];
  const latexIn = [{ output_type: "display_data", data: { "text/latex": "$x^2$", "text/plain": "x^2" }, metadata: {} }];
  const latexRichIn = [{ output_type: "display_data", data: { "text/latex": "$y$", "text/html": "<b>RICH</b>", "text/plain": "y" }, metadata: {} }];
  const ctlIn = [{ output_type: "stream", name: "stdout", text: "10%\r20%\n" }];
  const bsIn = [{ output_type: "stream", name: "stdout", text: "AB\bC\n" }];
  const crlfIn = [{ output_type: "stream", name: "stdout", text: "a\r\nb\n" }];
  const errIn = [{ output_type: "stream", name: "stderr", text: "working\rdone\n" }];
  const cells = [mixedIn, latexIn, latexRichIn, ctlIn, bsIn, crlfIn, errIn].map((outputs, i) => ({ id: `c${i}`, code: `cell${i}`, outputs }));
  cells.push({ id: "live", code: "live" });
  cells.push({ id: "bar", code: "bar" });
  // (the progress bar: 20,000 writes of "\r" and a percentage, never a newline until the end)
  const BAR = Array.from({ length: 20000 }, (_, i) => "\r" + Math.floor((i * 100) / 20000) + "%");
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    if (m.code === "bar") return queueMicrotask(() => {
      w0.onmessage({ data: { id: m.id, start: true } });
      for (const text of BAR) w0.onmessage({ data: { id: m.id, stream: "stdout", text } });
      w0.onmessage({ data: { id: m.id, stream: "stdout", text: "\n" } });
      w0.onmessage({ data: { id: m.id, done: true, ms: 1 } });
    });
    queueMicrotask(async () => {
      w0.onmessage({ data: { id: m.id, start: true } });
      for (const text of ["step 1/3", "\rstep 2/3", "\rstep 3/3", "\nok\n"]) { w0.onmessage({ data: { id: m.id, stream: "stdout", text } }); await sleep(5); }
      w0.onmessage({ data: { id: m.id, done: true, ms: 1 } });
    });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  const id = crypto.randomUUID();
  const st = new Kit.JournalStore(w.main, hdb, id, { name: "loaded", mode: "python", cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  await sleep(300);
  const c = nb.cells();
  const out = (i) => c[i].out;
  const blocks = [...out(0).children].map((e) => e.textContent);
  const latexEl = out(1).querySelector(".latex-out .math");
  for (let i = 0; i < 100 && !out(1).querySelector(".katex"); i++) await sleep(50);
  const r = {
    blocks, mixedIn, latexIn, ctlIn,
    latexTyped: !!out(1).querySelector(".katex"), latexHtml: out(1).innerHTML.slice(0, 300),
    latexRichHtml: !!out(2).querySelector("b") && !out(2).querySelector(".latex-out"), latexRich: out(2).innerHTML.slice(0, 300),
    progress: out(3).textContent, backspace: out(4).textContent, crlf: out(5).textContent, err: out(6).textContent,
  };
  void latexEl;
  // (a change elsewhere so the outputs are written from the page, not passed through as loaded)
  await nb.run(c[7]);
  await sleep(200);
  r.live = out(7).textContent;
  const s0 = ALL.overstrikeSteps;
  await nb.run(c[8]);
  for (let i = 0; i < 200 && !out(8).textContent.endsWith("\n"); i++) await sleep(50);
  r.bar = { text: out(8).textContent, steps: ALL.overstrikeSteps - s0, chars: BAR.join("").length + 1 };
  const snap = nb.snapshot();
  r.savedMixed = snap.cells[0].outputs;
  r.latexSaved = snap.cells[1].outputs;
  r.savedCtl = snap.cells[3].outputs;
  r.liveSaved = snap.cells[7].outputs;
  // (the page's own save of a loaded box: drop its loaded record so saveOutputs writes it from the elements)
  for (const i of [0, 1, 3]) out(i).sbLoaded = null;
  const snap2 = nb.snapshot();
  r.savedMixed = snap2.cells[0].outputs;
  r.latexSaved = snap2.cells[1].outputs;
  r.savedCtl = snap2.cells[3].outputs;
  nb.destroy();
  await st.release();
  k.close();
  root.remove();
  w.close();
  hdb.close();
  return r;
};
window.ready = true;
