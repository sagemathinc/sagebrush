// The page for test-fallback-kernel.mjs: the fallback runtimes' kernel (fallback-kernel.js) and its router, in the real
// notebook component, with a stand-in runtime page: a MessagePort that answers as web/fallback/index.html does, over a
// toy language (no Pyodide, no webR, no network):
//   set NAME VALUE | get NAME (a value, or a NameError) | partial TEXT (no newline) | fail (an error)
//   loop (runs until interrupted: KeyboardInterrupt) | stuck (never ends, an interrupt or not) | big (17 MB of output)
//   slow MS (ends after MS milliseconds)
import { createNotebook, FallbackKernel, routeFallback, fallbackOf, restartFallbacks, registerOctaveNames } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (every runtime page made, with each message it was sent)
const pages = [];
function fakeConnect({ silent = false } = {}) {
  return (runtime, opened) => {
    const ch = new MessageChannel();
    const page = { runtime, got: [], vars: new Map(), closed: false, running: null };
    pages.push(page);
    const post = (m) => ch.port2.postMessage(m);
    const queue = [];
    let busy = false;
    const next = () => {
      if (busy || !queue.length) return;
      const m = queue.shift();
      if (m.op === "forget" && m.names.includes("trap")) { busy = true; return post({ t: "fatal", id: m.id, text: "unreachable" }); }
      if (m.op === "forget") { for (const n of m.names) page.vars.delete(n); post({ t: "done", id: m.id, ms: 0 }); return next(); }
      const [cmd, a, ...rest] = m.code.split(" ");
      const done = (x = {}) => { busy = false; page.running = null; post({ t: "done", id: m.id, ms: 1, ...x }); next(); };
      busy = true;
      page.running = { id: m.id, cmd, done };
      if (cmd === "set") { page.vars.set(a, rest.join(" ")); done(); }
      else if (cmd === "get") {
        if (page.vars.has(a)) { post({ t: "display", id: m.id, bundle: { "text/plain": page.vars.get(a) } }); done({ shown: true }); }
        else { post({ t: "out", id: m.id, text: `NameError: name '${a}' is not defined\n`, err: true }); done({ error: true }); }
      } else if (cmd === "partial") { post({ t: "out", id: m.id, text: a, err: false }); done(); }
      else if (cmd === "trap") post({ t: "fatal", id: m.id, text: "unreachable" });
      else if (cmd === "fail") { post({ t: "out", id: m.id, text: "ValueError: boom\n", err: true }); done({ error: true }); }
      else if (cmd === "slow") { setTimeout(() => done(), Number(a) || 100); }
      else if (cmd === "big") { const s = "x".repeat(2 ** 20); for (let i = 0; i < 17; i++) post({ t: "out", id: m.id, text: s, err: false }); done(); }
      else if (cmd === "widget") {
        // (as the page's Python: an @interact drawn, its spec's id the runtime's own)
        post({ t: "interact", id: m.id, target: null, spec: { id: 1, name: "f", controls: [{ kind: "slider", min: 1, max: 10, step: 1, value: 3, ints: true, name: "n", label: "n" }] } });
        post({ t: "out", id: m.id, text: "square 9\n", err: false, target: 1 });
        done();
      }
      else if (cmd === "loop" || cmd === "stuck" || cmd === "rstuck") { /* (until interrupted, or never) */ }
      else done();
    };
    ch.port2.onmessage = (e) => {
      const m = e.data;
      page.got.push(m);
      if (silent) return;
      if (m.op === "complete") {
        // (timeout: the reply comes late, after the kernel's deadline, as a slow runtime's does; wide: 2 of more
        //  matches listed, with the common prefix of them all)
        if (m.line === "lateTrap") {
          busy = true;
          page.asked(() => post({ t: "fatal", id: null, text: "unreachable" }));
          return;
        }
        if (m.line === "timeout") return void setTimeout(() => post({ t: "complete", id: m.id, prefix: m.line, matches: [] }), 150);
        if (m.line === "pair") post({ t: "complete", id: m.id, prefix: "pair", matches: ["pair\u{10400}", "pair\u{10401}"] });
        else if (m.line === "wide") post({ t: "complete", id: m.id, prefix: "wide", matches: ["wide_a1", "wide_a2"], common: "wide_" });
        else if (m.line === "error") post({ t: "complete", id: m.id });
        else post({ t: "complete", id: m.id, prefix: m.line, matches: [...page.vars.keys()].filter((n) => n.startsWith(m.line)) });
        return;
      }
      if (m.op === "close") { page.closed = true; return; }
      if (m.op === "interrupt") {
        // (the run going, if it can be stopped, and every run queued up to `through`: skipped)
        const r = page.running;
        if (r && r.cmd === "loop" && r.id <= m.through) { post({ t: "out", id: r.id, text: "KeyboardInterrupt\n", err: true }); r.done({ interrupted: true }); }
        // (as webR's page: a run it can't interrupt, said at once)
        if (r && r.cmd === "rstuck" && r.id <= m.through) post({ t: "uninterruptible" });
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].op === "run" && queue[i].id <= m.through) { post({ t: "done", id: queue[i].id, ms: 0, interrupted: true }); queue.splice(i, 1); }
        return;
      }
      // (a control moved: its function's output to the interact's area, the globals it changed reported)
      if (m.op === "interact") {
        page.moves = [...(page.moves ?? []), { iid: m.iid, values: m.values }];
        post({ t: "out", id: m.id, text: `square ${m.values.n * m.values.n}\n`, err: false, target: m.iid });
        post({ t: "done", id: m.id, ms: 1, names: ["n_value", 7] });
        return;
      }
      queue.push(m);
      next();
    };
    if (!silent) post({ t: "ready", ms: 1 });
    queueMicrotask(opened);
    return { port: ch.port1, close() { ch.port1.close(); page.closed = true; } };
  };
}
const made = [];
const maker = (o = {}) => () => { const k = new FallbackKernel({ connect: fakeConnect(o), completeMs: o.completeMs, silentMs: o.silentMs ?? 150, stopMs: o.stopMs ?? 150 }); made.push(k); return k; };

// Sagebrush's own interpreter, as the router sees it: what it is asked, and its events
function innerKernel({ remote = false } = {}) {
  const ls = new Map();
  const k = {
    asked: [], interrupts: 0, restarts: 0,
    on(ev, f) { const s = ls.get(ev) ?? new Set(); s.add(f); ls.set(ev, s); return () => s.delete(f); },
    emit(ev, ...a) { for (const f of ls.get(ev) ?? []) f(...a); },
    execute(code, o, sink) { k.asked.push(code); sink.start?.(); sink.out("inner\n", false); sink.done(1, {}); },
    interrupt() { k.interrupts++; },
    restart() { k.restarts++; k.emit("restart"); k.emit("ready"); },
    ask: async (_m, _mode, d) => d,
  };
  if (remote) { k.remote = true; k.executeWave = async () => { k.asked.push("wave"); return null; }; }
  return k;
}

function notebook(kernel, mode, cells, o = {}) {
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel, reactive: !!o.reactive, staleOnLoad: !!o.staleOnLoad, analyzer: o.analyzer ?? { analyze: async () => ({ error: { kind: "syntax", message: "unused" } }) } });
  nb.load({ mode, cells: cells.map((code, i) => ({ id: "c" + i, code })) });
  return nb;
}
const outOf = (nb, i) => nb.cells()[i].out.textContent.trim();
const stateOf = (nb, i) => nb.graph()[i].state;
async function runCell(nb, i, code) {
  if (code !== undefined) nb.setInput(nb.cells()[i], code);
  await nb.run(nb.cells()[i]);
  await sleep(10);
}

// A real trusted Tab (sent by the driver) is important: a synthetic key
// would miss editKey's warm-up, which mustn't start a runtime on Tab.
window.prepareTabs = () => {
  const inner = innerKernel();
  inner.ask = async ({ complete }, mode, fallback) => {
    if (complete === "reject") throw new Error("unavailable");
    return mode === "sage" && complete === "pri" ? { prefix: "pri", matches: ["print"] } : fallback;
  };
  const router = routeFallback(inner, maker({ completeMs: 100 }));
  let answer;
  const kernel = new Proxy(router, {
    get(t, p) { return p === "ask" ? (...args) => answer = t.ask(...args) : t[p]; },
  });
  const nb = notebook(kernel, "cpython", ["set my_long_name 1", "my_lo"]);
  const ta = nb.cells()[1].ta;
  ta.focus();
  ta.setSelectionRange(5, 5);
  window.cold = () => [ta.value, pages.length];
  window.tabs = async () => {
    const tab = async (code) => {
      answer = null;
      nb.setInput(nb.cells()[1], code);
      ta.focus();
      ta.setSelectionRange(code.length, code.length);
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
      await Promise.resolve(answer).catch(() => {});
      return ta.value;
    };
    await runCell(nb, 0);
    const page = pages.at(-1);
    const name = await tab("first\nmy_lo");
    const empty = await tab("unknown");
    const timeout = await tab("timeout");
    const stale = tab("timeout");
    nb.setInput(nb.cells()[1], "changed");
    const changed = await stale;
    await sleep(200);
    const error = await tab("error");
    nb.setInput(nb.cells()[0], "loop");
    const loop = nb.run(nb.cells()[0]);
    await sleep(20);
    const busy = await tab("my_lo");
    router.interrupt();
    await loop;
    nb.setMode("sage");
    const sage = await tab("pri");
    const rejected = await tab("reject");
    nb.setMode("cpython");
    // (one question at a time: a second, while the first is in the runtime (past its deadline too), declined at once)
    const first = tab("timeout");
    await sleep(20);
    const t0 = performance.now();
    const second = await router.ask({ complete: "my_lo" }, "cpython", {});
    const secondMs = performance.now() - t0;
    const firstTab = await first;
    const third = await router.ask({ complete: "my_lo" }, "cpython", {});
    await sleep(200);
    const fourth = await router.ask({ complete: "my_lo" }, "cpython", {});
    const wide = await tab("wide");
    ta.blur(); // (the list closed)
    const pair = await tab("pair");
    const asked = page.got.filter((m) => m.op === "complete");
    return { name, empty, timeout, changed, error, busy, sage, rejected, wide, pair, queue: { second, secondMs, firstTab, third, fourth }, context: asked[0], lines: asked.map((m) => m.line) };
  };
};

// GNU Octave through the kernel's own frame and downloads (the server answers them), beside Sagebrush's cells and
// Python (CPython)'s, which stay on the stand-in: `again` is a second cell run after the first failed.
window.octaveCells = async (o = {}, only = null) => {
  const direct = window.fetch;
  if (only) window.fetch = (url, init) => (String(url).startsWith("/vendor/octave/") && url !== only
    ? Promise.resolve(new Response(new ReadableStream({}))) : direct(url, init));
  const real = new FallbackKernel(o), stub = maker()();
  const connect = real.connect;
  real.connect = (runtime, ...rest) => (runtime === "octave" ? connect(runtime, ...rest) : stub.connect(runtime, ...rest));
  const router = routeFallback(innerKernel(), () => real);
  const frames = () => document.querySelectorAll('iframe[src="/fallback/"]').length;
  router.warm("octave");
  const nb = notebook(router, "octave", ["disp(1)", "disp(2)"]);
  await runCell(nb, 0);
  const r = { out: outOf(nb, 0), state: stateOf(nb, 0), frames: frames() };
  await runCell(nb, 1);
  r.again = outOf(nb, 1);
  const py = notebook(router, "python", ["1"]), cp = notebook(router, "cpython", ["set v 42", "get v"]);
  await runCell(py, 0);
  await runCell(cp, 0);
  await runCell(cp, 1);
  Object.assign(r, { inner: outOf(py, 0), innerState: stateOf(py, 0), cpython: outOf(cp, 1), cpythonState: stateOf(cp, 1) });
  router.restart();
  await sleep(300); // (its frame closed)
  window.fetch = direct;
  return r;
};

window.run = async () => {
  const r = {};

  {
    const router = routeFallback(innerKernel(), maker());
    const nb = notebook(router, "octave", ["kʹ2 = 1", "disp(1)"]);
    await runCell(nb, 0);
    const forgetError = await new Promise((resolve) => router.execute("", { mode: "octave", forget: ["oldʹ10"] },
      { out() {}, done: (_, info) => resolve(info?.error) }));
    await runCell(nb, 1);
    r.octaveMissing = { state: stateOf(nb, 0), out: outOf(nb, 0), forgetError, sent: pages.at(-1).got.map(m => m.code) };
  }

  await registerOctaveNames();
  {
    const nb = notebook(routeFallback(innerKernel(), maker()), "octave", [
      "kʹ2 = [1 2]'; # kʹ2\n%{\nkʹ2\n%}\ndisp('kʹ2'); disp(kʹ2)",
    ]);
    await runCell(nb, 0);
    const page = pages.at(-1);
    const run = page.got.find(m => m.op === "run");
    r.octave = run?.code;
    r.octaveScoped = run?.scoped;
    await new Promise((done) => nb.kernel.execute("", { mode: "octave", forget: ["oldʹ10", "x"] }, { done }));
    r.octaveForget = page.got.find(m => m.op === "forget" && m.names.length)?.names;
  }

  // 1. separate notebooks: each interpreter's router its own fallback kernel, and so its own runtime
  {
    const A = innerKernel(), B = innerKernel();
    const rA = routeFallback(A, maker()), rB = routeFallback(B, maker());
    const nbA = notebook(rA, "cpython", ["set v 42", "get v"]);
    const nbB = notebook(rB, "cpython", ["get v"]);
    await runCell(nbA, 0);
    await runCell(nbA, 1);
    await runCell(nbB, 0);
    r.separate = { a: outOf(nbA, 1), b: outOf(nbB, 0), bState: stateOf(nbB, 0), two: fallbackOf(rA) !== fallbackOf(rB) && !!fallbackOf(rA), inner: A.asked.length + B.asked.length, same: routeFallback(A, maker()) === rA, routerOfRouter: routeFallback(rA, maker()) === rA };
    // (B restarted: A keeps its variables)
    rB.restart();
    await runCell(nbA, 1);
    r.separate.aAfterB = outOf(nbA, 1);
  }

  // 2. errors: a run that raises fails its cell; one that succeeds is ok
  {
    const rk = routeFallback(innerKernel(), maker());
    const nb = notebook(rk, "cpython", ["fail", "set y 1"]);
    await runCell(nb, 0);
    await runCell(nb, 1);
    r.errors = { failed: stateOf(nb, 0), ok: stateOf(nb, 1), text: outOf(nb, 0) };
    const nbR = notebook(routeFallback(innerKernel(), maker()), "gnur", ["fail"]);
    await runCell(nbR, 0);
    r.errors.r = stateOf(nbR, 0);
    // (the mark itself: the cell's class and its metadata; CPython's raised cell isn't marked so)
    const marked = (b, i) => [b.cells()[i].el.classList.contains("error"), b.cells()[i].metadata?.sagebrush?.failed === true];
    r.errors.rMark = marked(nbR, 0);
    r.errors.pyMark = marked(nb, 0);
    // (a GNU R run that is interrupted (Stop) isn't failed: no mark, no metadata)
    const rkI = routeFallback(innerKernel(), maker());
    const nbI = notebook(rkI, "gnur", ["loop"]);
    const looping = nbI.run(nbI.cells()[0]);
    await sleep(30);
    rkI.interrupt("stop");
    await looping;
    await sleep(10);
    r.errors.rStopped = marked(nbI, 0);
  }

  // 2b. GNU R's Run all stops at the first cell that fails, as Jupyter's does: the cells after it keep their outputs and
  // counts
  {
    const nb = notebook(routeFallback(innerKernel(), maker()), "gnur", ["set x 1", "get x", "get x"]);
    await nb.runAll();
    const before = [1, 2].map((i) => nb.cells()[i].n.textContent + outOf(nb, i));
    nb.setInput(nb.cells()[0], "fail");
    await nb.runAll();
    await sleep(10);
    r.gnurRunAll = { before, after: [1, 2].map((i) => nb.cells()[i].n.textContent + outOf(nb, i)), first: stateOf(nb, 0) };
    // (a skipped cell below cells that ran again: its output kept, marked stale, as GNU R's cells below a run are)
    const st = notebook(routeFallback(innerKernel(), maker()), "gnur", ["set x 1", "set y 0", "get x"]);
    await st.runAll();
    st.setInput(st.cells()[0], "set x 2");
    st.setInput(st.cells()[1], "fail");
    await st.runAll();
    await sleep(10);
    r.gnurRunAll.staleKept = [outOf(st, 2), st.cells()[2].el.classList.contains("stale"), stateOf(st, 2)];
  }

  // 2c. a GNU R Run all's runs are the ones it queued: in the language and the interpreter they were asked in, as they
  // were written; the page switching language, or to another notebook, or the code edited, while they wait changes none
  {
    const nb = notebook(routeFallback(innerKernel(), maker()), "gnur", ["set x 7", "slow 150", "get x"]);
    const all = nb.runAll();
    await sleep(40);
    nb.setMode("cpython");
    await all;
    await sleep(10);
    const lang = outOf(nb, 2);
    const kA = routeFallback(innerKernel(), maker()), kB = routeFallback(innerKernel(), maker());
    const ab = notebook(kA, "gnur", ["slow 150", "set from_first 42", "get y"]);
    const docA = { mode: "gnur", cells: [{ id: "a0", code: "slow 150" }, { id: "a1", code: "set from_first 42" }, { id: "a2", code: "get from_first" }] };
    ab.load(docA);
    const allA = ab.runAll();
    await sleep(40);
    ab.setKernel(kB);
    ab.load({ mode: "gnur", cells: [{ id: "b0", code: "get from_first" }] });
    await allA;
    await sleep(10);
    await runCell(ab, 0);
    const inB = outOf(ab, 0);
    ab.setKernel(kA, { stale: false });
    ab.load(docA);
    await sleep(20);
    const inA = outOf(ab, 2);
    const ed = notebook(routeFallback(innerKernel(), maker()), "gnur", ["slow 150", "set v 2", "get v"]);
    const allE = ed.runAll();
    await sleep(40);
    ed.setInput(ed.cells()[1], "set v 3");
    await allE;
    await sleep(10);
    const bl = notebook(routeFallback(innerKernel(), maker()), "gnur", ["set x 7", "slow 150", "", "get x"]);
    const allBl = bl.runAll();
    await sleep(40);
    bl.setInput(bl.cells()[2], "set x 99");
    await allBl;
    await sleep(10);
    r.gnurQueued = { lang, inB, inA, edited: outOf(ed, 2), blankTyped: [bl.cells()[2].n.textContent, outOf(bl, 3)] };
  }

  // 3. a run's output is that run's: a partial line stays in its own cell
  {
    const nb = notebook(routeFallback(innerKernel(), maker()), "cpython", ["partial prefix", "partial suffix"]);
    await runCell(nb, 0);
    await runCell(nb, 1);
    r.streams = [outOf(nb, 0), outOf(nb, 1)];
  }

  // 4. routing: with a remote interpreter selected, a fallback language's cells still run in the browser's runtime
  {
    const inner = innerKernel({ remote: true });
    const nb = notebook(routeFallback(inner, maker()), "cpython", ["set w 7", "get w"]);
    await runCell(nb, 0);
    await runCell(nb, 1);
    r.remote = { out: outOf(nb, 1), inner: inner.asked, state: stateOf(nb, 1) };
  }

  // 5. the run's options reach the runtime: its cell's key, private names, the cells above, page-order scoping's names
  {
    const rk = routeFallback(innerKernel(), maker());
    let got = null;
    const sink = { start() {}, out() {}, display() {}, done() {}, stopped() {} };
    rk.execute("get z", { mode: "cpython", cell: "c-1", mangle: true, above: ["c0"], scoped: { "fʹ2": "f" }, forget: ["old"] }, sink);
    await sleep(20);
    const page = pages.at(-1);
    got = page.got.filter((m) => m.op).map((m) => m.op === "run" ? { op: m.op, key: m.key, mangle: m.mangle, above: m.above, scoped: m.scoped } : { op: m.op, names: m.names });
    r.options = got;
  }

  // 6. replay: the router's restart restarts the fallback runtime, and the notebook hears it (its outputs stale)
  {
    const inner = innerKernel();
    const rk = routeFallback(inner, maker());
    const nb = notebook(rk, "cpython", ["set q 1", "get q"]);
    await runCell(nb, 0);
    await runCell(nb, 1);
    const before = outOf(nb, 1);
    rk.restart();
    await sleep(10);
    const staleAfter = nb.cells()[1].el.classList.contains("stale");
    await runCell(nb, 1);
    r.replay = { before, staleAfter, after: outOf(nb, 1), innerRestarts: inner.restarts };
  }

  // 7. Stop: the run interrupted, the queued one skipped, every variable kept; Sagebrush's idle interpreter untouched
  {
    const inner = innerKernel();
    const rk = routeFallback(inner, maker());
    const nb = notebook(rk, "cpython", ["set k 3", "loop", "get k"]);
    await runCell(nb, 0);
    const looping = nb.run(nb.cells()[1]);
    await sleep(30);
    rk.interrupt("stop");
    await looping;
    await sleep(10);
    await runCell(nb, 2);
    r.stop = { loop: stateOf(nb, 1), loopOut: outOf(nb, 1), kept: outOf(nb, 2), innerInterrupts: inner.interrupts, innerRestarts: inner.restarts };
    // (idle: the Stop is Sagebrush's interpreter's)
    rk.interrupt("stop");
    r.stop.idleToInner = inner.interrupts;
  }

  // 8. a run that doesn't stop: its runtime restarted stopMs later, the cell stopped once, the notebook told
  {
    const rk = routeFallback(innerKernel(), maker());
    const nb = notebook(rk, "cpython", ["set s 1", "stuck", "get s"]);
    await runCell(nb, 0);
    await runCell(nb, 2);
    const shownBefore = outOf(nb, 2);
    let stops = 0, dones = 0;
    const fb = fallbackOf(rk);
    const sink = { start() {}, out() {}, display() {}, done() { dones++; }, stopped() { stops++; } };
    fb.execute("stuck", { mode: "cpython", cell: "x" }, sink);
    await sleep(20);
    const page = pages.at(-1);
    rk.interrupt("stopped: restarted");
    await sleep(400);
    // (the runtime restarted: what it computed before is stale, never shown as current)
    const staleAfter = nb.cells()[2].el.classList.contains("stale");
    await runCell(nb, 2);
    r.stuck = { stops, dones, closed: page.closed, closeSent: page.got.some((m) => m.op === "close"), shownBefore, staleAfter, after: outOf(nb, 2) };
  }

  // 9. a page that never answers: its cells fail, said; a Stop before that ends the cell once, never twice
  {
    const rk = routeFallback(innerKernel(), maker({ silent: true }));
    const nb = notebook(rk, "cpython", ["get a"]);
    await runCell(nb, 0);
    r.silent = { state: stateOf(nb, 0), out: outOf(nb, 0) };
    // (the Stop's restart before the page's wait runs out: the wait must not end the cell again)
    const rk2 = routeFallback(innerKernel(), maker({ silent: true, silentMs: 300, stopMs: 50 }));
    let ends = 0;
    const sink = { start() {}, out() {}, display() {}, done() { ends++; }, stopped() { ends++; } };
    rk2.execute("get a", { mode: "cpython" }, sink);
    await sleep(20);
    rk2.interrupt("stop");
    await sleep(500);
    r.silent.ends = ends;
  }

  // 10. warm: choosing the language starts its runtime before a cell runs (and only the fallback's)
  {
    const inner = innerKernel();
    let warmed = 0;
    inner.warm = () => warmed++;
    const rk = routeFallback(inner, maker());
    const n = pages.length;
    rk.warm("gnur");
    rk.warm("python");
    r.warm = { pages: pages.length - n, runtime: pages.at(-1).runtime, innerWarm: warmed };
  }

  // 11. output: at most 16 MB of a run shown, then one note
  {
    const nb = notebook(routeFallback(innerKernel(), maker()), "cpython", ["big"]);
    await runCell(nb, 0);
    const t = outOf(nb, 0);
    r.cap = { length: t.length, notes: t.split("the rest isn't shown").length - 1 };
  }

  // 12. R: a run marks the cells below it stale, and they stay stale when the notebook is shown again
  {
    const k = routeFallback(innerKernel(), maker());
    const nb = notebook(k, "gnur", ["set x 2", "get x"], { staleOnLoad: true });
    await runCell(nb, 0);
    await runCell(nb, 1);
    await runCell(nb, 0, "set x 4");
    const staleNow = nb.cells()[1].el.classList.contains("stale");
    const doc = nb.snapshot();
    const other = routeFallback(innerKernel(), maker());
    nb.setKernel(other);
    nb.load({ mode: "gnur", cells: [{ id: "z", code: "set y 1" }] });
    await sleep(20);
    nb.setKernel(k, { stale: false });
    nb.load(doc);
    await sleep(20);
    r.rStale = { staleNow, staleBack: nb.cells()[1].el.classList.contains("stale"), topFresh: !nb.cells()[0].el.classList.contains("stale") };
  }

  // 13. restartFallbacks (history recompute, an interpreter evicted): through the interpreter or its router, a remote
  //     interpreter's too; an interpreter with no fallback made: nothing
  {
    const out = {};
    for (const [name, remote, via] of [["inner", false, "inner"], ["router", false, "router"], ["remote", true, "inner"]]) {
      const inner = innerKernel({ remote });
      const rk = routeFallback(inner, maker());
      const nb = notebook(rk, "cpython", ["set h 1", "get h"]);
      await runCell(nb, 0);
      await runCell(nb, 1);
      const before = outOf(nb, 1);
      restartFallbacks(via === "inner" ? inner : rk);
      await sleep(10);
      await runCell(nb, 1);
      out[name] = [before, /NameError/.test(outOf(nb, 1))];
    }
    let threw = false;
    try { restartFallbacks(innerKernel()); restartFallbacks(null); } catch { threw = true; }
    out.none = !threw;
    r.restartFallbacks = out;
  }

  // 14. R (GNU R): a run Stop can't interrupt is restarted at once (the page says so), not left to finish
  {
    const rk = routeFallback(innerKernel(), maker({ stopMs: 5000 }));
    const nb = notebook(rk, "gnur", ["set z 1", "rstuck", "get z"]);
    await runCell(nb, 0);
    await runCell(nb, 2);
    const running = nb.run(nb.cells()[1]);
    await sleep(30);
    const t0 = performance.now();
    rk.interrupt("stop");
    await running;
    const ms = performance.now() - t0;
    await sleep(10);
    r.rStop = { title: nb.cells()[1].time.title, ms: Math.round(ms), state: stateOf(nb, 1), staleAfter: nb.cells()[2].el.classList.contains("stale") };
  }

  // 15. A trap is a restart with its own reason, including after markStale.
  {
    const rk = routeFallback(innerKernel(), maker());
    const nb = notebook(rk, "gnur", ["set z 1", "fail", "get z"]);
    let restarts = 0;
    rk.on("restart", () => restarts++);
    await runCell(nb, 0);
    await runCell(nb, 1);
    await runCell(nb, 2);
    r.ordinary = [outOf(nb, 1), nb.cells()[1].time.title, restarts, outOf(nb, 2)];
    nb.setInput(nb.cells()[1], "trap");
    await Promise.all([nb.run(nb.cells()[1]), nb.run(nb.cells()[2])]);
    const stopped = [1, 2].map(i => [outOf(nb, i), nb.cells()[i].time.title]);
    await runCell(nb, 2);
    r.trap = { stopped, restarts, fresh: outOf(nb, 2) };
  }
  // 16. Tab has no run sink. Its cell still gets the explanation, even
  // when the completion has already timed out.
  {
    const rk = routeFallback(innerKernel(), maker({ completeMs: 10 }));
    const nb = notebook(rk, "gnur", ["set z 1", "lateTrap", "get z"]);
    let restarts = 0;
    rk.on("restart", () => restarts++);
    await runCell(nb, 0);
    const ta = nb.cells()[1].ta;
    const asked = new Promise(resolve => { pages.at(-1).asked = resolve; });
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    const trap = await asked;
    await sleep(30);
    const behind = runCell(nb, 2);
    trap();
    await behind;
    const stopped = [outOf(nb, 1), outOf(nb, 2)];
    await runCell(nb, 2);
    r.lateTrap = { stopped, restarts, fresh: outOf(nb, 2) };
  }

  // 17. The reactive scheduler can remove names without submitting code.
  {
    const rk = routeFallback(innerKernel(), maker());
    const nb = notebook(rk, "gnur", ["first", "second"], { reactive: true, analyzer: { analyze: async () => ({ defs: [], refs: [], deleted: [] }) } });
    let restarts = 0;
    rk.on("restart", () => restarts++);
    const forget = (name) => rk.reactive.host.forget([name], ["deleted", "c1"]);
    await forget("missing");
    const before = outOf(nb, 1);
    await forget("trap");
    r.remove = [before, outOf(nb, 0), outOf(nb, 1), restarts];
  }

  // 17b. Stop while an edited cell's names are removed, the removal's normal end still on its way: no cell runs, all
  // wait; the next Run all removes them again, then runs the cells
  {
    const rk = routeFallback(innerKernel(), maker());
    const analyzer = { analyze: async (c) => ({ defs: c.startsWith("set ") ? [c.split(" ")[1]] : [], refs: [], deleted: [] }) };
    const nb = notebook(rk, "cpython", ["set w 1", "set u 5"], { reactive: true, analyzer });
    await nb.runAll();
    const { got } = pages.at(-1), push = got.push, from = got.length;
    let stops = 0;
    got.push = function (m) { const n = push.call(this, m); if (m.op === "forget" && !stops++) rk.interrupt(); return n; };
    nb.setInput(nb.cells()[0], "set v 2");
    const ops = (at) => got.slice(at).filter((m) => m.op !== "interrupt" && (m.op !== "forget" || m.names.length)).map((m) => (m.op === "forget" ? "forget " + m.names : m.code));
    await nb.runAll();
    const first = ops(from), waits = [stateOf(nb, 0), stateOf(nb, 1)], at = got.length;
    await nb.runAll();
    r.stopRemoving = { first, waits, next: ops(at), left: [stateOf(nb, 0), stateOf(nb, 1)], runtime: rk.reactive.host.runtime() };
  }

  // 18. runCells queues directly, without a single Run's upstream plan.
  {
    const rk = routeFallback(innerKernel(), maker());
    const analyzer = { analyze: async () => ({ defs: [], refs: [], deleted: [] }) };
    const nb = notebook(rk, "gnur", ["trap", "set later 91", "get later"], { reactive: true, analyzer });
    const [, queued] = await Promise.all([nb.runCells(["c0"]), nb.runCells(["c1"])]);
    await runCell(nb, 2);
    r.reactiveTrap = [outOf(nb, 0), queued.ran, outOf(nb, 2)];
    nb.clearOutputs(); // removes the stale styling, without running the cancelled cell
    r.clearedState = nb.graph()[1].state;
  }

  // 19. A different document on the same interpreter can reuse the asking cell's id.
  {
    const rk = routeFallback(innerKernel(), maker());
    const nb = notebook(rk, "gnur", ["set z 1", "lateTrap"]);
    await runCell(nb, 0);
    const ta = nb.cells()[1].ta;
    const asked = new Promise(resolve => { pages.at(-1).asked = resolve; });
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    const trap = await asked;
    nb.load({ mode: "gnur", id: "other", cells: [{ id: "c1", code: "get z" }] });
    const restarted = new Promise(resolve => rk.on("restart", resolve));
    trap();
    await restarted;
    r.otherDoc = outOf(nb, 0);
  }

  // 15. widgets: an interact drawn in its cell (its id the fallback's, prefixed), its function's output in its own area;
  //     a move goes to the runtime that drew it, its output to that area, the changed names reported; Sagebrush's
  //     interpreter keeps its own interacts
  {
    const inner = innerKernel();
    inner.interact = (iid, values, sink) => { inner.asked.push("interact " + iid); sink.done(0, {}); };
    const rk = routeFallback(inner, maker());
    const nb = notebook(rk, "cpython", ["widget"]);
    await runCell(nb, 0);
    const cell = nb.cells()[0];
    const drawn = !!cell.out.querySelector(".interact");
    const areaText = cell.out.querySelector(".interact")?.textContent ?? "";
    const page = pages.at(-1);
    let info = null, out = "";
    await new Promise((res) => rk.interact("f1", { n: 7 }, { start() {}, out(t) { out += t; }, display() {}, interact() {}, clear() {}, done(ms, i) { info = i; res(); }, stopped: res }));
    await sleep(10);
    let innerDone = false;
    await new Promise((res) => rk.interact("1", { n: 2 }, { start() {}, out() {}, display() {}, done() { innerDone = true; res(); }, stopped: res }));
    // (after a restart, a move of the old interact: said, never sent)
    rk.restart();
    await sleep(10);
    let gone = "";
    await new Promise((res) => rk.interact("f1", { n: 5 }, { start() {}, out(t) { gone += t; }, display() {}, done: res, stopped: res }));
    r.widgets = { drawn, area: areaText.includes("square 9"), moves: page.moves, info, innerAsked: inner.asked, innerDone, gone, owns: fallbackOf(rk)?.owns("f1") };
  }

  return r;
};
window.ready = true;
