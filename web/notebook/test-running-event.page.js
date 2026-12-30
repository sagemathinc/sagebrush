// The page for test-running-event.mjs: cells run through the real WorkerKernel (a stand-in worker that answers each
// run 40 ms later, an interact's rerun 150 ms later; code "interact" answers with an @interact of one button) in the
// real notebook component over the real journal store, the "running" events recorded.
import { W, N, H, IP, imageFolder, saveImage, createNotebook, WorkerKernel, analyzeCell, analysisToWire } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reopenRuns = ["rerunReopened", "rerunOpening"];
const pendingEdits = ["blankPaste", "blankMove", "blankFigures"];

// What is saved while a cell runs, each case in a notebook with its own interpreter, all at once.  Its worker runs one
// thing at a time: "wait 900" (silent, for 900 ms), "print 900" (a line each 100 ms), "move 900" (moves the bar of the
// cell "bar", a widget, each 100 ms), "click" (a button, whose callback prints for 1.5 s).
async function savedMeanwhile() {
  const stream = (text) => [{ output_type: "stream", name: "stdout", text }];
  const open = async (cells, { reactive = false, merged } = {}) => {
    const sent = [], saves = [];
    let queue = Promise.resolve(), told = null;
    const say = (m) => w1.onmessage({ data: m });
    const work = async (m) => {
      sent.push(m.code ?? "callback");
      const [what, ms = "20"] = m.interact !== undefined ? ["print", "1500"] : m.code.split(" ");
      say({ id: m.id, start: true });
      if (what === "bar") say({ id: m.id, interact: { id: "i1", name: "f", controls: [{ kind: "progress", name: "p", value: 0, min: 0, max: 100 }] } });
      if (what === "click") say({ id: m.id, interact: { id: "i1", name: "f", controls: [{ kind: "button", name: "go", text: "Go" }] } });
      for (let t = 0; t < Number(ms); t += 100) {
        await sleep(Math.min(100, ms - t));
        if (what === "print") say({ id: m.id, stream: "stdout", text: "line\n" });
        if (what === "move") say({ id: m.id, update: { id: "i1", controls: { p: { kind: "progress", name: "p", value: t / 100, min: 0, max: 100 } } } });
      }
      say({ id: m.id, done: true, ms: 1 });
    };
    const w1 = { terminate() {}, interrupt() {}, postMessage(m) { if (m.code !== undefined || m.interact !== undefined) queue = queue.then(() => work(m)); } };
    const k = new WorkerKernel({ createWorker: () => w1 });
    k.start();
    let doc = { id: crypto.randomUUID(), name: "meanwhile", mode: "python", rev: 1, cells };
    const st = { id: doc.id, load: async () => structuredClone(doc), subscribe: (f) => ((told = f), () => {}), save: async (d) => {
      saves.push(structuredClone(d));
      doc = { ...structuredClone(d), rev: doc.rev + 1 };
      if (merged && saves.length === 1) { doc = { ...merged(structuredClone(d)), rev: doc.rev }; return { saved: "saved", rev: doc.rev, doc: structuredClone(doc) }; }
      return { saved: "saved", rev: doc.rev };
    } };
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { kernel: k, reactive, staleOnLoad: true, ...(reactive ? { analyzer: { analyze: async (c, mode) => analysisToWire(analyzeCell(/^\w+$|=/.test(c) ? c : "1", "c", { mode })) } } : {}) });
    await nb.attach(st);
    return { nb, st, saves, sent, k, tell: (d) => told(structuredClone({ ...d, rev: doc.rev + 1 })), type: (i, text) => { const { ta } = nb.cells()[i]; ta.value = text; ta.dispatchEvent(new Event("input", { bubbles: true })); }, last: () => saves.at(-1), end: () => { nb.destroy(); root.remove(); } };
  };
  const old = { outputs: stream("kept\n"), n: "3" };
  const many = async (reactive) => {
    const o = await open([...Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, code: "print 200", ...old })), { id: "t", type: "markdown", code: "text" }], { reactive });
    const all = o.nb.runAll();
    await sleep(300);
    o.type(30, "typed");
    await sleep(2600);
    const mid = structuredClone(o.saves), running = o.nb.cells().filter((c) => /queued|running/.test(c.el.className)).length;
    await all;
    await sleep(700);
    o.end();
    return { mid, running, last: o.last() };
  };
  const clear = async (all) => {
    const o = await open([{ id: "a", code: "wait 1800", ...old }, { id: "b", code: "wait 1", ...old }]);
    const run = o.nb.run(o.nb.cells()[0]);
    await sleep(300);
    if (all) o.nb.clearOutputs();
    else {
      o.nb.cells()[1].el.querySelector('[data-a="menu"]').click();
      [...document.querySelectorAll('[data-m="clear"]')].find((b) => !b.closest("[hidden]")).click();
    }
    await sleep(1000);
    const mid = structuredClone(o.saves), running = /running/.test(o.nb.cells()[0].el.className);
    await run;
    o.end();
    return { mid, running };
  };
  const cases = {
    // Run all: the first cell ends, the second runs, the third waits
    async runAll() {
      const o = await open([{ id: "a", code: "print 100", ...old }, { id: "b", code: "print 3200", ...old }, { id: "c", code: "print 200", ...old }]);
      const all = o.nb.runAll();
      await sleep(2900);
      const mid = structuredClone(o.saves), running = o.nb.cells().map((c) => c.el.className);
      await all;
      await sleep(700);
      o.end();
      return { mid, running, saves: o.saves.length, last: o.last() };
    },
    // Run all with many short cells, one ending each 200 ms, and a text typed after the first: what is saved 2.6 s later
    many: () => many(false),
    manyReactive: () => many(true),
    // Clear output (the cell's menu, or for all of them) on a cell at rest while another runs
    clear: () => clear(false),
    clearAll: () => clear(true),
    // the page left while the second runs
    async leave() {
      const o = await open([{ id: "a", code: "print 100", ...old }, { id: "b", code: "print 1500", ...old }, { id: "c", code: "print 200", ...old }]);
      void o.nb.runAll().catch(() => {});
      await sleep(900);
      o.nb.detach();
      await sleep(50);
      const left = o.last();
      o.end();
      return left;
    },
    // a reactive notebook's first run, which makes its seed
    async seed() {
      const o = await open([{ id: "a", code: "wait 1500", ...old, n: "1" }], { reactive: true });
      const run = o.nb.run(o.nb.cells()[0]);
      await sleep(1300);
      const mid = o.saves.length;
      await run;
      await sleep(700);
      o.end();
      return { mid, saves: o.saves.length, seed: /^[0-9a-f]{64}$/.test(o.last()?.seed), cell: o.last()?.cells[0] };
    },
    // Stop while the names an edited cell no longer defines are forgotten (a step of its own, before the first cell),
    // heard from the kernel, or, from one that says nothing itself, in the step's end (done, or skipped); or no Stop, the
    // step not run ("none": no connection, say). Then Run all, nothing edited
    async stopForgetting() {
      return Promise.all(["kernel", "done", "skipped", "none"].map(async (how) => {
        const o = await open([{ id: "a", code: "w = 1" }, { id: "b", code: "print 100" }], { reactive: true });
        await o.nb.runAll();
        const { k } = o, on = k.on, execute = k.execute, asked = [];
        let first = true;
        k.on = (event, f) => (event === "interrupt" && how !== "kernel" ? undefined : on.call(k, event, f));
        k.execute = (code, opts, sink) => {
          asked.push(code || "forget " + opts.forget);
          const end = !code && first ? { done: () => sink.done(1, { interrupted: true }), skipped: () => sink.skipped(), none: () => sink.stopped("\nNot run.\n") }[how] : null;
          first = false;
          return execute.call(k, code, opts, end ? { ...sink, done: end } : sink);
        };
        o.type(0, "v = 2");
        const run = o.nb.runAll();
        for (let i = 0; i < 200 && !asked.length; i++) await sleep(5);
        if (how !== "none") k.interrupt();
        await run;
        const stopped = asked.splice(0), waits = o.nb.cells().map((c) => c.el.classList.contains("stale"));
        await o.nb.runAll();
        const r = { how, stopped, waits, next: asked, left: o.nb.cells().filter((c) => c.el.classList.contains("stale")).length };
        o.end();
        return r;
      }));
    },
    // a widget in a cell that has ended, moved by another's run
    async widget() {
      const o = await open([{ id: "a", code: "bar" }, { id: "b", code: "move 2600" }, { id: "c", code: "1" }]);
      await o.nb.run(o.nb.cells()[0]);
      await sleep(700);
      const n = o.saves.length, bar = o.nb.cells()[0].out.querySelector(".progress"), run = o.nb.run(o.nb.cells()[1]);
      await sleep(600);
      o.type(2, "typed");
      await sleep(1450);
      const r = { before: n, mid: o.saves.slice(n).map((d) => d.cells[2].code), bar: !!bar, running: o.nb.cells()[1].el.classList.contains("running") };
      await run;
      await sleep(700);
      o.end();
      return { ...r, saves: o.saves.length - n };
    },
    // a save that comes back merged with an edit made elsewhere
    async merge() {
      const metadata = { tags: ["x"], sagebrush: { failed: true } };
      const o = await open([{ id: "a", code: "print 2000", ...old, metadata }, { id: "b", code: "1" }, { id: "c", code: "2" }], { merged: (d) => { d.cells[2].code = "theirs"; d.cells[0].metadata.tags = ["x", "theirs"]; return d; } });
      const run = o.nb.run(o.nb.cells()[0]);
      await sleep(300);
      o.type(1, "typed");
      await sleep(1000);
      const mid = structuredClone(o.saves);
      await run;
      await sleep(700);
      o.end();
      return { mid, last: o.last() };
    },
    // a cell run twice, by one kernel and then another, and an edit from elsewhere merged during the second run: of its
    // tags, made on the version before both; or its result replaced there, by one of either kind
    async marks() {
      const one = async (first, theirs) => {
        const was = { id: "a", code: "print 100", ...old }, b = { id: "b", code: "1" };
        const o = await open([was, b], { reactive: true });
        o.k.remote = first;
        await o.nb.run(o.nb.cells()[0]);
        o.k.remote = !first;
        o.type(0, "print 1500");
        const run = o.nb.run(o.nb.cells()[0]);
        await sleep(150);
        o.tell({ ...(await o.st.load()), cells: [{ ...was, ...theirs }, b] });
        o.type(1, "typed");
        await sleep(900);
        const c = o.last()?.cells[0];
        o.k.remote = false;
        await run;
        o.end();
        return { saves: o.saves.length, out: c?.outputs?.map((x) => x.text).join(""), tags: c?.metadata?.tags, mark: c?.metadata?.sagebrush?.hostOutputs };
      };
      const tags = ["theirs"], outputs = stream("there\n");
      return Promise.all([one(true, { metadata: { tags } }), one(false, { metadata: { tags } }), one(false, { outputs, n: "7", metadata: { tags, sagebrush: { hostOutputs: true } } }), one(true, { outputs, n: "7", metadata: { tags } })]);
    },
    // a file's own metadata.sagebrush, a text or a list
    async imported() {
      const o = await open([{ id: "a", code: "print 1500", ...old, metadata: { sagebrush: "imported" } }, { id: "b", code: "print 100", ...old, metadata: { sagebrush: ["a", 1] } }, { id: "c", code: "1" }]);
      void o.nb.runAll().catch(() => {});
      await sleep(200);
      o.type(2, "typed");
      await sleep(700);
      const timed = o.last()?.cells.map((c) => c.metadata?.sagebrush);
      o.nb.detach();
      await sleep(50);
      const left = o.last()?.cells.map((c) => c.metadata?.sagebrush);
      o.end();
      return { timed, left };
    },
    // a cell with half an output, and its finished version put in its place
    async adopt() {
      const o = await open([{ id: "a", code: "wait 10", outputs: stream("half\n"), n: null }, { id: "b", code: "1" }]);
      o.nb.adopt({ ...(await o.st.load()), cells: [{ id: "a", code: "wait 10", outputs: stream("half\nwhole\n"), n: "3" }, { id: "b", code: "1" }] });
      await sleep(50);
      o.type(1, "typed");
      await sleep(700);
      const saved = o.last();
      o.nb.detach();
      await o.nb.attach(o.st);
      const a = o.nb.cells()[0], r = { saved: saved?.cells[0], out: a.out.textContent, n: a.n.textContent };
      o.end();
      return r;
    },
    // an interact's callback, which prints as it runs
    async callback() {
      const o = await open([{ id: "a", code: "click" }, { id: "b", code: "1" }]);
      await o.nb.run(o.nb.cells()[0]);
      await sleep(700);
      const was = o.last().cells[0];
      o.nb.cells()[0].out.querySelector(".interact button").click();
      await sleep(400);
      o.type(1, "typed");
      await sleep(700);
      const r = { was, shows: o.nb.cells()[0].out.textContent, mid: o.last() };
      await sleep(1400);
      o.end();
      return { ...r, last: o.last() };
    },
    // typed in while another cell runs; then the notebook opened from that save, as after a crash
    ...Object.fromEntries(["wait", "print"].map((what) => [what, async () => {
      const o = await open([{ id: "a", code: `${what} 2600`, ...old }, { id: "b", code: "1" }]);
      const [a] = o.nb.cells(), run = o.nb.run(a);
      await sleep(800);
      const before = o.saves.length;
      o.type(1, "typed");
      await sleep(1400);
      const r = { before, clock: a.time.textContent, shows: a.out.textContent, mid: structuredClone(o.saves) };
      await run;
      await sleep(700);
      Object.assign(r, { saves: o.saves.length, last: o.last() });
      o.end();
      r.opened = [];
      if (r.mid.length) for (const reactive of [false, true]) {
        const p = await open(r.mid[0].cells, { reactive });
        await sleep(700);
        const c = p.nb.cells()[0];
        r.opened.push({ marks: /running|queued/.test(c.el.className), out: c.out.textContent, sent: p.sent.length });
        p.end();
      }
      return r;
    }])),
    // left just after such a save, and opened again before the run ends: its result comes there
    async back() {
      const o = await open([{ id: "a", code: "print 2000", ...old }, { id: "b", code: "1" }]);
      void o.nb.run(o.nb.cells()[0]).catch(() => {});
      await sleep(300);
      const n = o.saves.length;
      o.type(1, "typed");
      while (o.saves.length === n) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
      o.nb.detach();
      await sleep(300);
      await o.nb.attach(o.st);
      const opened = o.nb.cells()[0].out.textContent;
      await sleep(2300);
      const r = { opened, out: o.nb.cells()[0].out.textContent, last: o.last() };
      o.end();
      return r;
    },
  };
  return Object.fromEntries(await Promise.all(Object.entries(cases).map(async ([name, f]) => [name, await f().catch((e) => ({ error: String(e?.stack ?? e).slice(0, 300) }))])));
}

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
  const late = {};
  for (const action of ["source", "language", "mode", "stream", "fresh", "position", "opening", "sameCode", "missed", "live", "python", "lines", "otherOpening", "otherLive", "otherNone", "otherSilent", "otherSilentNone", "otherRerun", "otherRerunSame", "otherPosition", "otherPositionNone"])
    late[action] = await lateCell(w, (id, doc) => new W.IdbStore(w.main, id, doc), action);
  for (const action of ["edit", "writer", "during", "after", "superseded", "failure", "race", "rerun", "busy", "reopen", "leaveAgain",
    "blankStay", "blank", "blankEdit", "blankRerun", "blankOutput", "blankStop", "blankOpenEdit",
    "blankReadCount", "blankReadEdit", "blankReadOutput", "blankReadTag", "blankRestore", "blankNumber", "blankCRLF", "blankTag", "blankRaceCount", "blankHere", "blankHereLeft", ...pendingEdits])
    late[action] = await leftDuringRunAll(w, (id, doc) => new W.IdbStore(w.main, id, doc), action);
  for (const action of pendingEdits)
    late[action + "MissedTag"] = await leftDuringRunAll(w, (id, doc) => new W.IdbStore(w.main, id, doc), action, true);
  for (const action of ["leaveTwice", "stay", "committing", "queuedEdit", "downstream", "editAssignment", "deleteAssignment",
    "editOther", "runOther", "rerunAway", ...reopenRuns, "move", "insertAway", "recover", "retry", "discard", "editDone", "modeDone"])
    late[action] = await completeRun((id, doc) => new W.IdbStore(w.main, id, doc), action);
  for (const other of [false, true]) late[other ? "readOnlyOther" : "readOnly"] = await openedReadOnly((id, doc) => new W.IdbStore(w.main, id, doc), other);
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
  out.meanwhile = await savedMeanwhile();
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
  // (cells with errors opened with their saved outputs (#2891): a syntax error, two cells in a cycle, a
  //  syntax error with nothing saved, and a cell with no error)
  {
    const text = (t) => [{ output_type: "stream", name: "stdout", text: t }];
    const cells = [{ id: "bad", code: "x=", n: "7", outputs: text("saved\n") }, { id: "p", code: "p = q", n: "8", outputs: text("P\n") }, { id: "q", code: "q = p", n: "9", outputs: text("Q\n") },
      { id: "none", code: "w = (", n: null, outputs: [] }, { id: "ok", code: "1+1", n: "5", outputs: text("OK\n") }];
    const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "open-errors", mode: "python", cells }, H);
    const root = document.body.appendChild(document.createElement("div"));
    // (an interpreter of its own, as a notebook opened has: its first load analyses every cell)
    const interpreter = () => {
      const w1 = { terminate() {}, postMessage(m) {
        if (m.code === undefined) return;
        w1.onmessage({ data: { id: m.id, start: true } });
        if (m.code === "x=") w1.onmessage({ data: { id: m.id, stream: "stderr", text: "its own SyntaxError\n" } });
        setTimeout(() => w1.onmessage({ data: { id: m.id, done: true, ms: 1 } }), 20);
      } };
      const k = new WorkerKernel({ createWorker: () => w1 });
      k.start();
      return k;
    };
    const k1 = interpreter();
    let held = null;
    const nb = createNotebook(root, { kernel: k1, reactive: true, analyzer: { rename: async () => null, analyze: async (code, mode) => {
      await held?.promise;
      try { return analysisToWire(analyzeCell(code, "c", { mode })); } catch (e) { return { error: { kind: "syntax", message: String(e?.message ?? e) } }; }
    } } });
    await nb.attach(st);
    await sleep(200);
    const at = (doc) => doc.cells.map((c) => [c.id, c.n, (c.outputs ?? []).map((o) => o.text ?? "").join("")]);
    const said = () => nb.cells().map((c) => c.el.querySelector(".problem")?.textContent ?? null);
    const shot = () => ({ cells: at(nb.snapshot()), said: said(), error: nb.cells().map((c) => c.el.classList.contains("error")) });
    const o = (out.openErrors = { opened: shot(), exported: JSON.parse(IP.toIpynb(nb.snapshot())).cells.map((c) => [c.execution_count, c.outputs.map((x) => x.text.join("")).join("")]) });
    // (another cell run, saved: the errors reported again)
    await nb.run(nb.cells()[4]);
    await sleep(800);
    o.otherRun = shot();
    // (the record is read once the run is saved: on a slow machine that took longer than the wait above)
    await nb.saved();
    o.record = at(await st.loadRecord());
    // (another notebook shown, with its own interpreter, then this one again, and a cell run)
    const stB = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "open-errors-b", mode: "python", cells: [{ id: "z", code: "1" }] }, H);
    nb.setKernel(interpreter());
    await nb.attach(stB);
    await sleep(100);
    nb.setKernel(k1);
    await nb.attach(st);
    await sleep(200);
    o.back = shot();
    await nb.run(nb.cells()[4]);
    await sleep(800);
    o.backRun = shot();
    await nb.saved();
    o.backRun.record = at(await st.loadRecord());
    await stB.release();
    // (the cell itself run: its saved output goes, its error is its output; said once when another cell is run)
    await nb.run(nb.cells().find((c) => c.id === "bad")).catch(() => {});
    await sleep(100);
    o.itselfRun = shot();
    await nb.run(nb.cells()[4]);
    await sleep(100);
    o.saidOnce = shot();
    // (mended and run: no notice left)
    const bad = nb.cells().find((c) => c.id === "bad");
    bad.ta.value = "x = 1"; bad.ta.dispatchEvent(new Event("input"));
    await sleep(50);
    await nb.run(bad);
    await sleep(100);
    o.mended = shot();
    // (valid cells with saved outputs, one edited and run into a cycle with the other: that one's output kept)
    const stC = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "open-errors-c", mode: "python", cells: [{ id: "u", code: "u = 1", outputs: text("U\n") }, { id: "v", code: "v = u", outputs: text("V\n") }, { id: "m", code: "m = (", outputs: text("M\n") }] }, H);
    nb.setKernel(interpreter());
    await nb.attach(stC);
    await sleep(200);
    const u = nb.cells()[0];
    u.ta.value = "u = v"; u.ta.dispatchEvent(new Event("input"));
    await sleep(50);
    await nb.run(u).catch(() => {});
    await sleep(100);
    o.made = { ...shot(), problem: nb.problemOf?.(nb.cells()[1]) };
    // (a cell with an error made Markdown: nothing said over it)
    nb.setType(nb.cells()[2], "markdown");
    o.markdown = said();
    // (Codex's five on #22723: each a notebook of its own)
    const shows = () => nb.cells().map((c) => ({ said: c.el.querySelector(".problem > div:not(.fixes)")?.textContent ?? null, error: nb.problemOf(c), out: c.out.textContent, buttons: c.el.querySelectorAll(".fixes button").length }));
    const others = [], open5 = async (name, cells) => {
      const s = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name, mode: "python", cells }, H);
      others.push(s);
      nb.setKernel(interpreter());
      await nb.attach(s);
      return s;
    };
    const edit = async (i, t) => { const c = nb.cells()[i]; c.ta.value = t; c.ta.dispatchEvent(new Event("input")); await sleep(50); };
    const go = async (i) => { await nb.run(nb.cells()[i]).catch(() => {}); await sleep(100); };
    const c5 = (id, code, out) => ({ id, code, ...(out ? { outputs: text(out) } : {}) });
    // 1. a cycle changed by another cell's run: the output of a cell not run again stays
    await open5("cycle", [c5("a", "a=b"), c5("b", "b=a"), c5("c", "c=a")]);
    await sleep(200); await go(0);
    const two = nb.snapshot().cells[0].outputs;
    await edit(1, "b=c"); await go(1);
    o.cycle = { two, now: nb.snapshot().cells[0].outputs, a: shows()[0] };
    // 2. an output replaced by a revert: not the error's own any more
    const saved2 = [c5("a", "a=b", "saved\n"), c5("b", "b=a"), c5("k", "2+2")];
    await open5("revert", saved2);
    await sleep(200); await go(0);
    o.ranCycle = shows()[0];
    nb.replace({ mode: "python", cells: structuredClone(saved2) }); await sleep(100);
    o.replaced = shows()[0];
    await go(2);
    o.reverted = shows()[0];
    // 3. saved diagnostics opened again: said once, with their fixes
    const st3 = await open5("twice", [c5("x1", "x=1"), c5("x2", "x=2"), c5("x3", "print(x)")]);
    await sleep(200); await nb.runAll?.(); for (let i = 0; i < 3; i++) await go(i);
    await nb.saved(); o.twice = shows();
    await nb.attach(st); nb.setKernel(interpreter()); await nb.attach(st3); await sleep(200);
    o.twiceAgain = shows();
    // 4. an edit of a cell with an error undone after another's run
    await open5("undone", [c5("s", "x=", "saved\n"), c5("k", "2+2")]);
    await sleep(200); const before4 = shows()[0];
    await edit(0, "x=1"); const edited4 = shows()[0];
    await go(1); const ran4 = shows()[0];
    await edit(0, "x=");
    o.undone = { before: before4, edited: edited4, ran: ran4, undone: shows()[0] };
    // 5. made Markdown or raw while the opening's analysis is on its way
    o.late = [];
    for (const type of ["markdown", "raw"]) {
      held = Promise.withResolvers();
      await open5(`late-${type}`, [c5("s", "x="), c5("k", "2+2")]);
      nb.setType(nb.cells()[0], type); await sleep(50);
      held.resolve(); held = null; await sleep(200);
      o.late.push({ ...shows()[0], error: nb.cells()[0].el.classList.contains("error") });
    }
    await nb.attach(stC); await sleep(100);
    for (const s of others) await s.release();
    // (the reactive notebook turned off: no notice)
    nb.setReactive(false);
    o.off = shot();
    nb.destroy();
    await st.release();
    await stC.release();
    root.remove();
  }
  out.late = late;
  const journal = (id, doc) => new Kit.JournalStore(w.main, hdb, id, doc, H);
  for (const action of ["unnumbered", "oldCount", "parkPython"])
    late[action] = await completeRun(journal, action);
  for (const action of ["otherOpening", "otherLive", "otherSilent", "otherRerun", "otherPositionNone"]) late[action + "Journal"] = await lateCell(w, journal, action);
  for (const action of reopenRuns) late[action + "Journal"] = await completeRun(journal, action);
  late.journal = await leftDuringRunAll(w, journal, "superseded");
  late.opened = await leftDuringRunAll(w, journal, "opened");
  late.refused = await leftDuringRunAll(w, journal, "refused");
  late.blankJournal = await leftDuringRunAll(w, journal, "blank");
  late.blankOpen = await leftDuringRunAll(w, journal, "blankOpen");
  for (const action of ["blankRestore", "blankNumber", "blankCRLF", "blankHere", "blankHereLeft", ...pendingEdits])
    late[action + "Journal"] = await leftDuringRunAll(w, journal, action);
  late.resent = await resentBehindLate(journal);
  return out;
};
window.ready = true;

// A result that comes once its notebook was left, whose last save had failed: the result's save opens the store again,
// and saved() sends the failed one behind it. Both end, both are stored, and the store lets go of its lock.
// A record with a number from before reactive notebooks were numbered by position, opened while the notebook is read-only, as
// the page has it until it has opened one: the number shown is stored once it can be edited, and once only.  `other`:
// another one is opened before that, and the first record stays as it was.
async function openedReadOnly(make, other) {
  const k = { on() {} }, analyzer = { rename: async () => null, analyze: async (c, mode) => analysisToWire(analyzeCell(c, "c", { mode })) };
  const id = crypto.randomUUID(), at = async (st) => { const d = await st.loadRecord(); return [d.rev, d.cells.map((c) => c.n)]; };
  const first = document.body.appendChild(document.createElement("div")), was = createNotebook(first, { kernel: k, reactive: false });
  const a = make(id, { name: "A", mode: "python", cells: [{ id: "a", code: "1", n: "9" }] });
  await was.attach(a);
  was.setInput(was.cells()[0], "1+1");
  await was.saved();
  was.destroy();
  const out = { before: await at(a) };
  const root = document.body.appendChild(document.createElement("div")), nb = createNotebook(root, { kernel: k, reactive: true, analyzer });
  nb.setReadOnly(true);
  const b = make(id, {});
  await nb.attach(b);
  await sleep(900);
  await nb.saved();
  out.held = await at(b);
  if (other) await nb.attach(make(crypto.randomUUID(), { name: "B", mode: "python", cells: [{ id: "a", code: "0" }] }));
  nb.setReadOnly(false);
  await sleep(900);
  await nb.saved();
  out.after = await at(b);
  nb.setReadOnly(true);
  nb.setReadOnly(false);
  await sleep(900);
  await nb.saved();
  out.later = await at(b);
  nb.destroy(); first.remove(); root.remove();
  return out;
}

async function resentBehindLate(make) {
  const root = document.body.appendChild(document.createElement("div")), started = Promise.withResolvers();
  const k = { on() {}, execute(code, opts, sink) { if (!opts.cell) return sink.done(0, {}); sink.start(); started.resolve(sink); } };
  const nb = createNotebook(root, { kernel: k, reactive: false });
  const a = make(crypto.randomUUID(), { name: "A", mode: "r", cells: [{ id: "a", code: "1" }, { id: "b", code: "2" }] });
  const b = make(crypto.randomUUID(), { name: "B", mode: "python", cells: [{ id: "a", code: "0" }] });
  const out = {}, opened = Promise.withResolvers(), go = Promise.withResolvers(), save = a.save, load = a.load;
  nb.onDetachedConflict(async (doc) => { out.copy = doc.cells.map((c) => c.code); });
  await nb.attach(a);
  await nb.saved();
  void nb.run(nb.cells()[0]);
  const sink = await started.promise;
  a.save = async () => "not saved: the test's refusal";
  nb.setInput(nb.cells()[1], "3");
  nb.detach();
  nb.setKernel({ on() {} }, { stale: false });
  await nb.attach(b);
  await a.release();
  a.save = save;
  a.load = async function (...args) { const doc = await load.apply(this, args); opened.resolve(true); await go.promise; return doc; };
  sink.out("[1] 1\n");
  sink.done(1, {});
  out.opened = await Promise.race([opened.promise, sleep(5000)]);
  const saved = nb.saved().then(() => "saved", (e) => String(e?.message ?? e));
  await sleep(50);
  go.resolve();
  out.end = await Promise.race([saved, sleep(5000).then(() => "waits")]);
  for (let i = 0; i < 100 && a.writer; i++) await sleep(20);
  out.letGo = a.released && !a.writer;
  const record = await a.loadRecord();
  out.record = record.cells.map((c) => c.code);
  out.output = record.cells[0].outputs;
  nb.destroy();
  await b.release();
  root.remove();
  return out;
}

// Hold the first R completion. Use the real notebook, workspace, locks and save queue, including the
// fresh store whose first load returns a document without the revision written to IndexedDB.
async function leftDuringRunAll(w, make, action, missedTag = false) {
  const id = crypto.randomUUID(), root = document.body.appendChild(document.createElement("div"));
  const blank = action.startsWith("blank"), success = blank && action !== "blankStop";
  const restore = action === "blankRestore", here = action.startsWith("blankHere"), afterRead = action.startsWith("blankRead");
  const openingBlank = action === "blankOpen" || action === "blankOpenEdit" || afterRead;
  const pendingEdit = pendingEdits.includes(action);
  const queued = Promise.withResolvers(), sinks = [];
  const k = { on() {}, execute(code, opts, sink) {
    if (!opts.cell) return sink.done(0, {});
    if ((restore || here) && code === "42") {
      sink.start();
      sink.out("[1] 42\n");
      return sink.done(120, {});
    }
    sinks.push(sink);
    if (sinks.length === 1) sink.start();
    if (sinks.length === (blank && !pendingEdit ? 2 : 3)) queued.resolve();
  } };
  const images = action === "blankPaste" ? {
    folder: () => imageFolder("nb", id),
    save: (bytes) => saveImage((p, b) => w.createByPerson(p, { content: b }), images.folder(), bytes),
    read: async (p) => (await w.read(p)).content,
    say: (msg) => { throw new Error(msg); },
  } : null;
  const other = { on() {} }, nb = createNotebook(root, { kernel: k, reactive: false, staleOnLoad: restore, images });
  const cells = [success ? "41" : 'stop("boom")', "42", "43"].map((code, i) => ({ id: "abc"[i], code }));
  const retryAfterOpen = action === "reopen" || action === "leaveAgain";
  const busy = action === "busy" || retryAfterOpen;
  const unsaved = busy || action === "refused";
  const fresh = action === "edit" || action === "writer" || unsaved;
  if (!fresh) for (const [i, c] of cells.slice(1).entries()) {
    c.n = String(6 + i);
    c.outputs = [{ output_type: "stream", name: "stdout", text: `[1] ${c.code}\n` }];
  }
  if (blank && !restore && !here) Object.assign(cells[1], { code: "", ms: 120, metadata: { tags: ["keep"], sagebrush: { failed: true, hostOutputs: true } } });
  if (pendingEdit) cells.push({ id: "d", code: "44" }, { id: "m", type: "markdown", code: "" });
  const imported = action === "blankNumber" || action === "blankCRLF";
  if (action === "blankCRLF") Object.assign(cells[1], { code: " \r\n", n: null });
  const doc = { name: "A", mode: "r", cells };
  const a = make(id, imported ? IP.fromFile("A.ipynb", IP.toIpynb(doc)) : doc);
  const b = make(crypto.randomUUID(), { name: "B", mode: "python", cells: [{ id: "a", code: "0" }] });
  const adopt = (ref, name) => w.locked(() => w.adopt("/", name, ".ipynb", { kind: "notebook", ref, mode: "r" }));
  const out = {};
  nb.onDetachedConflict(async (doc, theirs, key, why) => {
    const name = doc.name + (why ? " (your changes, not saved there)" : " (conflict)");
    const copy = make(crypto.randomUUID(), { ...doc, name });
    await copy.load();
    await copy.release?.();
    out.copy = (await adopt(copy.id, name)).path;
    const saved = await copy.loadRecord();
    out.recovered = saved.cells[0];
    out.recoveredEdit = saved.cells[2].code;
    if (unsaved) out.pending.push(nb.leftOutstanding);
  });
  await nb.attach(a);
  if (restore || here) {
    nb.setExecCount(5);
    await nb.run(nb.cells()[1]);
    nb.setInput(nb.cells()[1], "");
  }
  nb.setExecCount(fresh ? 0 : 7);
  const run = nb.runAll();
  await queued.promise;
  if (restore) nb.setInput(nb.cells()[1], "42");
  const finish = () => {
    if (success) {
      sinks[0].out("[1] 41\n");
      sinks[0].done(101, {});
      for (const [i, sink] of sinks.slice(1).entries()) {
        sink.start();
        sink.out(`[1] ${43 + i}\n`);
        sink.done(102 + i, {});
      }
      return run;
    }
    sinks[0].out("Error: boom\n", true);
    sinks[0].done(101, { error: true });
    for (const s of sinks.slice(1)) s.skipped();
    return run;
  };
  const leave = async () => {
    const prev = nb.store;
    if (prev) nb.detach();
    nb.setKernel(other, { stale: false });
    await nb.attach(b);
    await prev?.release?.();
    if (!unsaved) await nb.saved();
  };
  await nb.saved();
  const key = nb.docKey;
  if (busy) {
    const ms = W.LOCK_WAIT.ms;
    W.LOCK_WAIT.ms = 100;
    try {
      await w.locked(async () => {
        nb.setInput(nb.cells()[2], "44");
        nb.detach();
        while (!nb.saveFailure(key)) await sleep(1);
      });
    } finally { W.LOCK_WAIT.ms = ms; }
    await leave();
  } else if (action === "refused") {
    // Hold the first acknowledgement until the notebook is left with the second edit queued (its release waits for
    // that one, test-open-typing.mjs), and have the store refuse the second.
    let asked = 0;
    const saved = Promise.withResolvers(), gate = Promise.withResolvers(), save = a.save.bind(a);
    a.save = async (...args) => {
      if (++asked === 2) return a.T.NOT_WRITER;
      const result = await save(...args);
      saved.resolve();
      await gate.promise;
      return result;
    };
    nb.setInput(nb.cells()[1], "45");
    nb.flush();
    await saved.promise;
    nb.setInput(nb.cells()[2], "44");
    const left = leave();
    gate.resolve();
    await left;
    while (!nb.saveFailure(key)) await sleep(1);
  } else if (action !== "blankStay" && action !== "blankHere") await leave();
  const changeBlank = async () => {
    const writer = make(id), current = await writer.load(), c = current.cells[1];
    if (action.endsWith("Count")) c.n = "10";
    else if (action.endsWith("Edit")) c.code = "44";
    else if (action.endsWith("Output")) c.outputs[0].text = "newer";
    else c.metadata.tags = ["changed"];
    out.wrote = (await writer.save({ ...current, baseRev: current.rev })).rev;
  };
  if (action === "blankTag" || action === "blankRaceCount") {
    // Commit only when the blank itself is about to be written, after its read.
    const save = a.save.bind(a);
    a.save = async (doc, opts) => {
      if (!out.wrote && doc.cells[1].n === null) await changeBlank();
      return save(doc, opts);
    };
  } else if (action === "edit") {
    nb.detach();
    nb.setKernel(k, { stale: false });
    await nb.attach(make(id));
    nb.setInput(nb.cells()[2], "44");
    await nb.saved();
    out.edited = (await a.loadRecord()).cells[2].code;
    await leave();
  } else if (["blankEdit", "blankOpenEdit", "blankRerun", "blankOutput"].includes(action)) {
    const writer = make(id), current = await writer.load();
    if (action === "blankRerun") current.cells[1].n = "10";
    else if (action === "blankOutput") current.cells[1].outputs[0].text = "newer";
    else current.cells[1].code = "44";
    await writer.save({ ...current, baseRev: current.rev });
  } else if (action === "writer") {
    const writer = make(id), current = await writer.load();
    current.cells[2].code = "44";
    current.cells[0].metadata = { tags: ["keep"], sagebrush: { manual: true } };
    await writer.save({ ...current, baseRev: current.rev });
    out.edited = (await a.loadRecord()).cells[2].code;
  } else if (action === "race" || action === "rerun") {
    const writer = make(id), current = await writer.load();
    if (action === "race") {
      // A second shared lock can commit a newer revision between the read and the compare and swap.
      const save = a.save.bind(a);
      a.save = async (...args) => {
        current.cells[2].code = "44";
        await writer.save({ ...current, baseRev: current.rev });
        return save(...args);
      };
    } else {
      current.cells[0].n = "9";
      current.cells[0].outputs = [{ output_type: "stream", name: "stdout", text: "newer" }];
      await writer.save({ ...current, baseRev: current.rev });
    }
  } else if (action === "failure") {
    a.save = async () => { throw new Error("storage failed"); };
  }
  let off;
  if (unsaved) {
    out.failure = nb.saveFailure(key).message;
    out.pending = [nb.leftOutstanding];
    off = nb.on("left", (count) => out.pending.push(count));
  }
  if (action === "superseded" || action === "opened" || openingBlank || retryAfterOpen) {
    nb.detach();
    nb.setKernel(k, { stale: false });
    const again = make(id), gate = Promise.withResolvers(), read = again.load.bind(again);
    const loaded = Promise.withResolvers();
    again.load = async () => {
      if (!afterRead) { await gate.promise; return read(); }
      const doc = await read();
      loaded.resolve();
      await gate.promise;
      return doc;
    };
    const pending = nb.attach(again).catch((e) => e.navWon);
    if (afterRead) { await loaded.promise; await changeBlank(); }
    await finish();
    if (action === "superseded") {
      nb.detach();
      nb.setKernel(other, { stale: false });
      await nb.attach(b);
    }
    gate.resolve();
    out.superseded = (await pending) === true;
    out.writer = again.writer;
    if (retryAfterOpen) {
      // Let autosave commit the reopened notebook, the failed edit with it, without a retry via saved().
      nb.setInput(nb.cells()[1], "46");
      await new Promise((resolve) => {
        const done = nb.on("saved", () => { done(); resolve(); });
      });
      out.autosaved = (await a.loadRecord()).cells;
      if (action === "leaveAgain") await leave();
    }
  } else if (pendingEdit) {
    nb.detach();
    nb.setKernel(k, { stale: false });
    const again = make(id), read = again.load.bind(again);
    // A tag committed after the opening read forces the editor's save to merge too.
    if (missedTag) again.load = async () => {
      const stale = await read();
      await changeBlank();
      return stale;
    };
    await nb.attach(again);
    const stop = nb.on("change", () => { out.earlySave = true; });
    const offRemote = nb.on("remote", () => { out.remote = true; });
    if (images) {
      out.png = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg==";
      const dt = new DataTransfer(), md = nb.cells()[4];
      dt.items.add(new File([Uint8Array.from(atob(out.png), (c) => c.charCodeAt(0))], "shot.png", { type: "image/png" }));
      const pasted = new Promise((resolve) => md.ta.addEventListener("input", resolve, { once: true }));
      md.ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      await pasted;
      out.image = Object.keys(md.attachments)[0];
    } else if (action === "blankMove") {
      nb.cells()[3].ta.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
    } else nb.setFigures("svg");
    // Complete while the edit is still pending, then let the editor autosave on its own.
    await sleep(150);
    await finish();
    stop();
    const autosave = Promise.withResolvers(), offSaved = nb.on("saved", autosave.resolve);
    await Promise.race([autosave.promise, sleep(2000)]);
    offSaved();
    offRemote();
    out.live = nb.snapshot();
    out.autosaved = await a.loadRecord();
    await leave();
  } else if (action === "during" || action === "after") {
    const entry = await adopt(id, "A");
    await w.remove(entry.path);
    const drop = w.dropContents;
    w.dropContents = async (gone) => {
      if (action === "during") {
        await finish();
        // The write has asked for the lock but Empty Trash still holds it and A still exists.
        while (!(await navigator.locks.query()).pending.some((l) => l.name === "sagebrush-workspace")) await sleep(1);
        out.waiting = !!await a.loadRecord();
      }
      return drop.call(w, gone);
    };
    try { out.emptied = await w.emptyTrash(); } finally { w.dropContents = drop; }
    if (action === "after") await finish();
  } else if (unsaved) {
    await finish();
    // Wait for the late write's settlement without asking saved() to retry the edit yet.
    await new Promise((resolve) => {
      const done = nb.on("left", () => { done(); resolve(); });
    });
  } else await finish();
  if (unsaved) {
    off();
    out.stillFailed = nb.saveFailure(key)?.message === out.failure;
  }
  // A failed save is retried by the next saved(), then kept beside the original.
  await nb.saved().catch((e) => { out.error = e.message; });
  out.outstanding = nb.leftOutstanding;
  await nb.saved();
  out.record = (await a.loadRecord())?.cells ?? null;
  out.files = (await w.list("/")).map((e) => e.path);
  if (openingBlank) out.reopened = nb.snapshot().cells;
  else if (fresh || action === "rerun" || blank) {
    nb.detach();
    nb.setKernel(k, { stale: false });
    await nb.attach(make(id));
    await nb.saved();
    out.reopened = nb.snapshot().cells;
  }
  if (pendingEdit) {
    out.figures = nb.figures();
    if (images) {
      await nb.imagesReady();
      out.exported = JSON.parse(IP.toIpynb(nb.embedImages(nb.snapshot()).doc)).cells[4];
    }
  }
  if (restore) out.state = nb.graph()[1].state;
  if (images) { await w.remove("/Attachments"); await w.emptyTrash(); }
  if (out.copy) { await w.remove(out.copy); await w.emptyTrash(); }
  await nb.store?.release?.();
  nb.destroy();
  await b.release?.();
  root.remove();
  return out;
}

// Hold just the completion, so edits, the departure save and a second writer's commit
// can be ordered independently of the time it takes to open the notebook.
async function lateCell(w, store, action) {
  const fresh = action === "fresh", reactive = fresh || action === "position" || /^other(Rerun|Position)/.test(action);
  const mode = action === "python" ? "python" : "r";
  const code = action === "lines" ? "1+1\r\n" : mode === "r" ? "1+1" : "print(2)";
  const id = crypto.randomUUID(), make = (doc) => store(id, doc), other = action.startsWith("other");
  const a = make({ name: "A", mode, cells: [{ id: "a", code: fresh ? "" : code }, ...(other ? [{ id: "b", code: "" }] : [])] });
  const started = Promise.withResolvers();
  const restarts = [];
  const k = { on(what, f) { if (what === "restart") restarts.push(f); }, execute(text, opts, sink) {
    if (!opts.cell) return sink.done(0, {});
    sink.start();
    started.resolve({ text, mode: opts.mode, sink });
  } };
  // (another interpreter: a cell run on it prints what is given here, then ends)
  const silent = action.startsWith("otherSilent"), rerun = action.startsWith("otherRerun");
  const k2 = { on() {}, execute(text, opts, sink) {
    if (!opts.cell) return sink.done(0, {});
    sink.start(); if (action === "otherRerunSame") sink.out("[1] 2\n"); sink.done(21, {});
  } };
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive, analyzer: {
    analyze: async (text, mode) => analysisToWire(analyzeCell(text, "a", { mode })),
  } });
  let copy;
  nb.onDetachedConflict(async (doc) => { copy = doc.cells[0]; });
  await nb.attach(a);
  nb.setExecCount(7);
  const cell = nb.cells()[0];
  if (fresh) nb.setInput(cell, code);
  const run = reactive ? nb.runAll() : nb.run(cell);
  const sent = await started.promise;
  if (action === "stream") sent.sink.out("[1] 2\n");
  if (action === "language" || action === "mode") nb.setMode("python");
  if (action === "source" || action === "stream") nb.setInput(cell, "2+2");
  if (action === "language" || action === "python") nb.setInput(cell, "print(4)");
  if (!fresh) await nb.saved();
  nb.detach();
  nb.setKernel({ on() {} }, { stale: false });
  nb.load({ id: "other", mode: "python", cells: [] });
  await nb.saved();
  if (a.journaled) await a.release();
  const again = make(), gate = Promise.withResolvers(), read = again.load.bind(again);
  const reopen = () => { nb.setKernel(action.endsWith("None") ? null : other ? k2 : k, { stale: false }); return nb.attach(again); };
  let pending;
  if (["opening", "sameCode", "missed", "live"].includes(action)) {
    const writer = make(), doc = await writer.load();
    const earlier = action === "missed" ? await read() : null;
    Object.assign(doc.cells[0], { code: action === "sameCode" ? code : "2+2", n: "9",
      outputs: [{ output_type: "stream", name: "stdout", text: action === "sameCode" ? "newer" : "[1] 4\n" }] });
    await writer.save({ ...doc, baseRev: doc.rev });
    again.load = async () => { await gate.promise; return earlier ?? read(); };
    pending = reopen();
    if (action === "live") { gate.resolve(); await pending; }
  }
  // (reopened with another interpreter: its opening read made before the run ends, or the notebook already open)
  if (other) {
    const reading = Promise.withResolvers();
    again.load = async () => { const doc = await read(); reading.resolve(); await gate.promise; return doc; };
    pending = reopen();
    await reading.promise;
    if (action !== "otherOpening") { gate.resolve(); await pending; }
    if (rerun) { await nb.run(nb.cells()[0]); await nb.saved(); }
  }
  if (action !== "stream" && !silent) sent.sink.out(mode === "r" ? "[1] 2\n" : "2\n");
  sent.sink.done(101, {});
  await run;
  gate.resolve();
  await pending;
  await nb.saved();
  const live = nb.snapshot().cells[0], look = other && { state: nb.graph()[0].state, stale: nb.cells()[0].el.classList.contains("stale"), label: nb.cells()[0].time.textContent, prompt: nb.cells()[0].n.textContent };
  // (the interpreter that ran it restarted: what is on the page stays there, or, the cell deleted, comes back with it)
  if (other) {
    const deleted = action.startsWith("otherLive"), before = nb.cells().length;
    const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    if (deleted) {
      nb.cells()[0].el.querySelector("textarea").focus();
      press("Escape"); press("d"); press("d");
      look.deleted = nb.cells().length === before - 1;
    }
    for (const f of restarts) f();
    if (deleted) press("z");
    look.kept = nb.cells()[0].out.textContent;
  }
  if (other) { nb.setInput(nb.cells()[1], "7"); nb.flush(); await nb.saved(); }
  const stored = await a.loadRecord(), exported = JSON.parse(IP.toIpynb(stored)).cells[0];
  if (!pending) await reopen();
  await nb.saved();
  const out = { sent: [sent.text, sent.mode], mode: stored.mode, record: stored.cells[0], copy, live, look, next: stored.cells[1]?.code,
    reopened: nb.snapshot().cells[0], state: nb.graph()[0].state, exported };
  if (nb.store?.journaled) await nb.store.release();
  nb.destroy();
  root.remove();
  return out;
}

// Drive each kernel callback and each departure explicitly. A held save can straddle
// both the rerun and its departure, without waiting for an autosave timer.
async function completeRun(make, action) {
  const id = crypto.randomUUID(), root = document.body.appendChild(document.createElement("div"));
  const rerun = ["leaveTwice", "stay", "committing"].includes(action);
  const reopenRun = reopenRuns.includes(action);
  const departure = reopenRun || ["editOther", "runOther", "rerunAway"].includes(action);
  const editAssignment = action === "editAssignment", deleteAssignment = action === "deleteAssignment";
  const downstream = action === "downstream" || editAssignment || deleteAssignment;
  const queued = action === "queuedEdit", python = action === "parkPython";
  const reactive = ["unnumbered", "oldCount", "parkPython", "move", "insertAway"].includes(action);
  const mode = downstream ? "gnur" : python ? "python" : "r";
  const code = rerun ? "x <- x + 1; x" : queued ? 'stop("boom")' : downstream ? "x <- 1" : python ? "print(2)" : "1+1";
  const cells = [{ id: "a", code }];
  if (action === "oldCount") cells[0].n = "7";
  if (queued) cells.push({ id: "b", code: "42", n: "6", outputs: [{ output_type: "stream", name: "stdout", text: "[1] 42\n" }] });
  if (departure) {
    cells[0].code = "x <- 1";
    cells.push({ id: "b", code: "3+3" });
  }
  if (downstream) cells.push({ id: "b", code: "x" });
  const a = make(id, { name: "A", mode, seed: "0".repeat(64), cells });
  let sent = Promise.withResolvers();
  const second = Promise.withResolvers();
  const k = { on() {}, execute(text, opts, sink) {
    if (!opts.cell) return sink.done(0, {});
    if (!queued || opts.cell === "a") sink.start();
    if (queued && opts.cell === "b") second.resolve(sink);
    sent.resolve(sink);
    sent = Promise.withResolvers();
  } };
  const nb = createNotebook(root, { kernel: k, reactive, staleOnLoad: true, analyzer: {
    analyze: async (text, m) => analysisToWire(analyzeCell(text, "a", { mode: m })),
  } });
  const out = {};
  nb.onDetachedConflict(async (doc) => {
    const copy = make(crypto.randomUUID(), doc);
    await copy.load();
    out.copy = (await copy.loadRecord()).cells[0];
    await copy.release?.();
  });
  const leave = async (heldSave) => {
    const prev = nb.store;
    nb.detach();
    nb.setKernel({ on() {} }, { stale: false });
    nb.load({ id: "other", mode: "python", cells: [] });
    // Let the held save and queued edit drain before releasing the journal writer.
    heldSave?.resolve();
    if (reopenRun && prev.journaled) await nb.saved();
    await prev.release?.();
  };
  const reopen = async (writer = make(id)) => { nb.setKernel(k, { stale: false }); await nb.attach(writer); };
  const runCell = async (i, text) => {
    const next = sent.promise, run = nb.run(nb.cells()[i]), sink = await next;
    if (text) sink.out(text);
    sink.done(101, {});
    await run;
  };
  await nb.attach(a);
  if (downstream) {
    await runCell(0);
    await runCell(1, "[1] 1\n");
    nb.setInput(nb.cells()[0], "x <- 2");
  } else {
    if (departure) {
      await runCell(0);
      nb.setInput(nb.cells()[0], "x <- x + 1; x");
    }
    nb.setExecCount(7);
  }
  const next = sent.promise, run = reactive || queued ? nb.runAll() : nb.run(nb.cells()[0]);
  const first = await next;
  if (queued) nb.setInput(nb.cells()[1], "43");
  const live = action === "editDone" || action === "modeDone";
  if (deleteAssignment) nb.cells()[0].el.querySelector('[data-a="del"]').click();
  else if (editAssignment) nb.setInput(nb.cells()[0], "x <- 3");
  else if (live) {
    first.out("[1] 2\n");
    if (action === "editDone") nb.setInput(nb.cells()[0], "2+2");
    else nb.setMode("python");
    await nb.saved();
    out.streaming = (await a.loadRecord()).cells[0];
  } else {
    await leave();
    await nb.saved();
  }
  const gate = Promise.withResolvers(), held = Promise.withResolvers();
  if (departure || rerun || action === "downstream" || ["unnumbered", "oldCount", "move"].includes(action)) await reopen();
  const discard = action === "discard", retry = action === "retry";
  if (departure || rerun || discard) {
    const writer = discard ? a : nb.store, method = discard || action === "leaveTwice" ? "updateExisting" : "save";
    const write = writer[method].bind(writer);
    writer[method] = async (...args) => { held.resolve(args[0]); await gate.promise; return write(...args); };
  }
  if (action === "leaveTwice") {
    const save = nb.store.save.bind(nb.store);
    out.writes = [];
    nb.store.save = (doc, opts) => { out.writes.push(doc.cells[0].n); return save(doc, opts); };
  }
  if (action === "move") {
    nb.addCell("3+3", { before: nb.cells()[0].el });
    await nb.saved();
  }
  if (action === "insertAway") {
    const writer = make(id), doc = await writer.load();
    doc.cells.unshift({ id: "first", code: "3+3", n: "1" });
    await writer.save({ ...doc, baseRev: doc.rev });
  }
  if (action === "recover" || retry) {
    out.attempts = 0;
    const save = a.save.bind(a);
    a.save = async (...args) => {
      out.attempts++;
      if (retry) return out.attempts === 1 ? "not saved: storage unavailable" : save(...args);
      throw new Error("storage failed");
    };
  }
  if (queued) first.out("Error: boom\n", true);
  else if (!live && !downstream) first.out(python ? "2\n" : "[1] 2\n");
  if (action === "insertAway") first.display({ "text/plain": "2" }, {}, true);
  first.done(101, queued ? { error: true } : {});
  if (queued) (await second.promise).skipped();
  await run;
  if (editAssignment || deleteAssignment) {
    out.immediate = nb.graph().map((c) => c.state);
    await leave();
  }
  if (departure) {
    // Hold the write after the revision check. A directly displayed result needs a flush.
    nb.flush();
    out.held = (await held.promise).cells[0];
    if (action === "rerunAway" || reopenRun) {
      const next = sent.promise, again = nb.run(nb.cells()[0]), sink = await next;
      if (reopenRun) nb.setInput(nb.cells()[1], "4+4");
      await leave(gate);
      await nb.saved();
      let opening;
      const loaded = Promise.withResolvers();
      if (action === "rerunReopened") await reopen();
      if (action === "rerunOpening") {
        const writer = make(id), read = writer.load.bind(writer), reading = Promise.withResolvers();
        writer.load = async () => { const doc = await read(); reading.resolve(); await loaded.promise; return doc; };
        opening = reopen(writer);
        await reading.promise;
      }
      sink.out("[1] 3\n");
      sink.done(101, {});
      out.rerun = await again;
      loaded.resolve();
      await opening;
    } else {
      if (action === "editOther") nb.setInput(nb.cells()[1], "4+4");
      else await runCell(1, "[1] 6\n");
      await leave();
      gate.resolve();
    }
  }
  if (rerun) {
    // A direct live completion has no parked write to wait for.
    if (k.parked?.has("a")) await held.promise;
    await runCell(0, "[1] 3\n");
    out.before = nb.graph()[0].state;
    if (action !== "stay") await leave();
    gate.resolve();
  }
  if (discard) {
    await held.promise;
    nb.discardUnsaved();
    out.released = !k.parked?.size;
    gate.resolve();
  }
  if (live) { out.live = nb.snapshot().cells[0]; out.state = nb.graph()[0].state; await leave(); }
  if (action === "recover" || retry) await nb.saved().catch(() => {});
  await nb.saved();
  const capture = () => ({ cells: nb.snapshot().cells, states: nb.graph().map((c) => c.state), parked: k.parked?.size ?? 0 });
  if (action === "insertAway") out.detached = JSON.parse(IP.toIpynb(await a.loadRecord())).cells;
  if (!nb.store) await reopen();
  await nb.saved();
  if (action === "recover") { out.first = capture(); await leave(); await reopen(); }
  out.editor = capture();
  const record = await a.loadRecord();
  out.mode = record.mode;
  out.record = record.cells;
  out.exported = JSON.parse(IP.toIpynb(record)).cells;
  await nb.store.release?.();
  nb.destroy();
  root.remove();
  return out;
}

// Take back b's output from the host while the file changes. Deliver an edit
// inside the asynchronous seed calculation, the last wait before a reader runs.
window.recoverFile = async (seed) => {
  const below = (n) => (seed = seed * 48271 % 2147483647) % n;
  const results = [];
  for (const change of ["manual", "seed", "manual-seed", "opening", "both"]) {
    const root = document.body.appendChild(document.createElement("div"));
    const sent = [], a = { id: "a", code: change === "opening" ? "x = y + 1" : "x = 1" };
    const b = { id: "b", code: "y = x + 1; print(y)" }, c = { id: "c", code: "print(y)", outputs: [{ output_type: "stream", name: "stdout", text: "old\n" }] };
    const cells = [a, b, c];
    if (below(2)) cells.reverse();
    const doc = { id: crypto.randomUUID(), mode: "python", name: "file", autorun: "always", seed: "1".repeat(64), rev: 1, cells };
    let tell, changed = false;
    const edit = () => {
      changed = true;
      if (change.startsWith("manual")) c.metadata = { sagebrush: { manual: true } };
      if (change === "seed") c.code = "print(99)";
      if (change === "both") { a.code = "x = y + 1"; b.code = "y = x + 2; print(y)"; }
      tell(structuredClone({ ...doc, rev: 2 }));
    };
    const worker = { terminate() {}, postMessage(m) {
      if (m.code === undefined) return;
      sent.push(m.code);
      const say = (data) => worker.onmessage({ data: { id: m.id, ...data } });
      say({ start: true });
      if (m.code === "y = x + 1; print(y)") {
        if (change === "both") edit();
        say({ stream: "stdout", text: "2\n" });
      }
      say({ done: true, ms: 1 });
    } };
    const k = new WorkerKernel({ createWorker: () => worker });
    k.start();
    k.ran = new Set(["a"]);
    const nb = createNotebook(root, { kernel: k, reactive: true, holdRemote: () => true,
      analyzer: { rename: async () => null, analyze: async (code, mode) => analysisToWire(analyzeCell(code, "c", { mode })) } });
    const digest = crypto.subtle.digest;
    try {
      await nb.attach({ id: doc.id, load: async () => structuredClone(doc), save: async () => "saved", subscribe: (f) => { tell = f; return () => {}; } });
      crypto.subtle.digest = async function (alg, data) {
        const pending = digest.call(this, alg, data);
        if (!changed && change.endsWith("seed") && new TextDecoder().decode(data).endsWith(":c")) await Promise.resolve().then(edit);
        return pending;
      };
      const taking = nb.runCells(["b"], { goesOn: { readers: change !== "opening" } });
      if (change === "manual") edit();
      await taking;
      while (k.reactive.busy) await sleep(1);
      const at = (id) => nb.cells().find((cell) => cell.id === id);
      const result = { change, sent: sent.slice(), output: at("b").out.innerText, changed,
        cycle: at("b").el.querySelector(".problem")?.innerText, stale: at("c").el.classList.contains("stale"), reader: at("c").out.innerText };
      if (change === "seed") {
        await nb.runCells(["c"]);
        result.later = sent.at(-1);
      }
      results.push(result);
    } finally {
      crypto.subtle.digest = digest;
      nb.destroy();
      root.remove();
    }
  }
  return results;
};
