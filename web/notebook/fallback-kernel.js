// The fallback runtimes' kernel (prototype, Dec 11 2026, behind ?fallback-runtimes): standard CPython (Pyodide) and
// GNU R (webR), each a notebook language the person chooses explicitly, "Python (CPython)" and "R (GNU R)". Nothing
// ever switches to one by itself.
//
// Each runtime runs in its own sandboxed frame (web/fallback/index.html: an opaque origin, its own CSP, the runtime's
// pinned files checked by hash), started on the first cell that needs it. The notebook keeps its reactive scheduling:
// its own static analysis (the base language's, python or r) decides what runs, and this kernel only executes what it
// is given. What a runtime can't do here (input(), interact, completion, keeping variables across Stop) isn't faked:
// Stop restarts the runtime, so every output is stale and reruns.
//
// routeFallback(kernel, makeFallback) gives the notebook one kernel: cells of a fallback mode go to its own fallback
// kernel (one per notebook's interpreter: notebooks never share a runtime's variables), everything else to
// Sagebrush's own, unchanged.

import { imageSize } from "../image-size.ts";

// The notebook saves and restores a pair of dimensions. IPython can supply just one.
function pictureMetadata(b, md) {
  for (const mime of ["image/png", "image/jpeg"]) {
    const m = md?.[mime];
    if (!m || typeof b[mime] !== "string") continue;
    const { width, height } = m;
    if ((width === undefined) === (height === undefined)) continue;
    const size = imageSize(mime, b[mime]);
    if (!size?.w || !size.h) continue;
    if (typeof width === "number") return { ...md, [mime]: { ...m, height: width * size.h / size.w } };
    if (typeof height === "number") return { ...md, [mime]: { ...m, width: height * size.w / size.h } };
  }
  return md;
}

export const FALLBACK_MODES = Object.freeze({
  cpython: Object.freeze({ runtime: "pyodide", base: "python", label: "Python (CPython)" }),
  gnur: Object.freeze({ runtime: "webr", base: "r", label: "R (GNU R)" }),
});
export const isFallbackMode = (m) => Object.prototype.hasOwnProperty.call(FALLBACK_MODES, m);

/** The runtime's page in a hidden sandboxed frame: (runtime, opened) -> {port, close}; `opened()` once the page is
 *  there and has been given its port. */
export const frameConnect = (src) => (runtime, opened) => {
  const iframe = document.createElement("iframe");
  iframe.sandbox = "allow-scripts";
  // (cross-origin isolated like the page, so webR gets its SharedArrayBuffer channel: R starts in seconds, not a
  //  minute and more over PostMessage)
  iframe.allow = "cross-origin-isolated";
  iframe.hidden = true;
  iframe.title = `${runtime} runtime`;
  iframe.src = src;
  const ch = new MessageChannel();
  iframe.addEventListener("load", () => { iframe.contentWindow?.postMessage({ sagebrushFallback: 1, runtime }, "*", [ch.port2]); opened(); }, { once: true });
  document.body.append(iframe);
  return { port: ch.port1, close() { ch.port1.close(); iframe.remove(); } };
};

export class FallbackKernel {
  /** src: the frame page's URL (web/fallback/index.html, built to /fallback/); connect: how a runtime's page is reached
   *  (frameConnect(src); a test's own); silentMs: how long an opened page may say nothing before its cells fail;
   *  stopMs: how long a Stop waits for the run to end before it restarts the runtime. */
  constructor({ src = "/fallback/", connect = frameConnect(src), silentMs = 15000, stopMs = 2000 } = {}) {
    this.connect = connect;
    this.silentMs = silentMs;
    this.stopMs = stopMs;
    this.generation = 1;
    this.frames = new Map(); // runtime -> { iframe, port, runs: Map(id -> sink), failed: string|null, ready: boolean }
    this.listeners = new Map();
    this.n = 0;
    this.iids = new Map(); // interact id (IID + the runtime's) -> its runtime
    this.targetSink = null; // (an interact's output area, by its id: the notebook's, through the router)
  }
  on(event, f) {
    const set = this.listeners.get(event) ?? new Set();
    set.add(f);
    this.listeners.set(event, set);
    return () => set.delete(f);
  }
  emit(event, ...args) {
    for (const f of this.listeners.get(event) ?? []) try { f(...args); } catch { /* (a listener's own error) */ }
  }
  frame(runtime) {
    const have = this.frames.get(runtime);
    if (have) return have;
    // Keep the original short ids on first start. A replacement frame can reuse every local id.
    const prefix = this.generation === 1 ? IID : IID + this.generation + "_";
    const f = { prefix, port: null, close: null, runs: new Map(), failed: null, ready: false, loading: "", silent: null };
    this.frames.set(runtime, f);
    // (the page answers at once; one that doesn't (no /fallback/ page here, as in the desktop app, or one blocked)
    //  fails its cells, said, never leaves them running)
    const c = this.connect(runtime, () => {
      if (this.frames.get(runtime) !== f) return;
      f.silent = setTimeout(() => this.heard(runtime, f, { t: "failed", text: "its page didn't answer (the fallback runtimes are available on the website only)" }), this.silentMs);
    });
    f.port = c.port;
    f.close = c.close;
    f.port.onmessage = (m) => this.heard(runtime, f, m.data);
    this.emit("loading", FALLBACK_LABEL[runtime]);
    return f;
  }
  heard(runtime, f, d) {
    if (!d || typeof d !== "object") return;
    clearTimeout(f.silent);
    const sink = d.id !== undefined ? f.runs.get(d.id) : undefined;
    if (d.t === "loading") { f.loading = String(d.text ?? ""); this.emit("status", `loading ${runtime}: ${f.loading}`); return; }
    // (Stop reached a run its runtime can't interrupt (webR): restarted now, not after the wait)
    if (d.t === "uninterruptible") {
      if (this.frames.get(runtime) === f && f.runs.size) { this.drop(runtime, f.stopMessage ?? "Stopped: the runtime restarted"); this.emit("restart"); }
      return;
    }
    if (d.t === "ready") { f.ready = true; this.emit("loading", null); this.emit("status", `${runtime} ready (${d.ms} ms)`); this.emit("ready", runtime, d.ms); return; }
    if (d.t === "failed") {
      if (f.failed) return;
      f.failed = String(d.text ?? "the runtime didn't load");
      this.emit("loading", null);
      for (const [id, s] of f.runs) { s.out(`${FALLBACK_LABEL[runtime]} couldn't start: ${f.failed}\n`, true); s.done(0, { error: true }); f.runs.delete(id); }
      return;
    }
    if (!sink) return;
    // (an interact's function's output goes to its own area, as Sagebrush's own kernel routes it: targetSink)
    const dest = d.target != null && Number.isSafeInteger(d.target) ? this.targetSink?.(f.prefix + d.target) ?? null : sink;
    // (widgets: Sagebrush's own, drawn by the page; their ids prefixed, never one of Sagebrush's own kernel's)
    if (d.t === "interact" && d.spec && typeof d.spec === "object" && Number.isSafeInteger(d.spec.id)) {
      this.iids.set(f.prefix + d.spec.id, runtime);
      dest?.interact?.({ ...d.spec, id: f.prefix + d.spec.id });
      return;
    }
    if (d.t === "clear") { dest?.clear?.(); return; }
    // (a widget changed from Python: its drawn controls redrawn (the notebook's interactUpdate), by the fallback's id)
    if (d.t === "update" && d.update && typeof d.update === "object" && Number.isSafeInteger(d.update.id)) {
      this.interactUpdate?.({ id: f.prefix + d.update.id, controls: d.update.controls });
      return;
    }
    // (how the run ended, as Sagebrush's own kernel says it: an error fails the cell and cancels what depends on it;
    //  the globals widgets changed, for the cells reading them)
    if (d.t === "done") {
      f.runs.delete(d.id);
      f.sizes?.delete(d.id);
      const names = Array.isArray(d.names) ? d.names.filter((n) => typeof n === "string").slice(0, 1000) : [];
      sink.done(Number(d.ms) || 0, { error: d.error === true && d.interrupted !== true, shown: d.shown === true, ...(d.interrupted === true ? { interrupted: true } : {}), ...(names.length ? { names } : {}) });
      return;
    }
    // (at most OUTPUT_CAP of a run's output shown; past it, one note and nothing more of that run)
    const size = d.t === "out" ? String(d.text ?? "").length : d.t === "display" && d.bundle && typeof d.bundle === "object" ? JSON.stringify([d.bundle, d.metadata]).length : 0;
    f.sizes ??= new Map();
    const had = f.sizes.get(d.id) ?? 0;
    f.sizes.set(d.id, had + size);
    if (had + size > OUTPUT_CAP) {
      if (had <= OUTPUT_CAP) sink.out(`\n(more output than ${OUTPUT_CAP / 2 ** 20} MB: the rest isn't shown)\n`, true);
      return;
    }
    if (d.t === "out") dest?.out(String(d.text ?? ""), !!d.err);
    else if (d.t === "display" && size) dest?.display(d.bundle, pictureMetadata(d.bundle, d.metadata));
  }
  execute(code, opts, sink) {
    const mode = FALLBACK_MODES[opts?.mode];
    if (!mode) { sink.out(`not a fallback language: ${opts?.mode}\n`, true); sink.done(0); return; }
    const f = this.frame(mode.runtime);
    sink.start?.();
    if (f.failed) { sink.out(`${mode.label} couldn't start: ${f.failed}\n`, true); sink.done(0, { error: true }); return; }
    // (the reactive notebook's forget: names a rerun no longer defines, removed from the runtime's globals first. Every
    //  run carries the list, often empty; a forget alone comes as a run with no code)
    const forget = Array.isArray(opts.forget) ? opts.forget.filter((x) => typeof x === "string") : [];
    if (forget.length) f.port.postMessage({ op: "forget", id: ++this.n, names: forget });
    const id = ++this.n;
    f.runs.set(id, sink);
    if (!code.trim()) { f.port.postMessage({ op: "forget", id, names: [] }); return; }
    // (and what Sagebrush's own kernel is given to run a reactive cell: its key, private names, the cells above for
    //  _, __ and ___, page-order scoping's names)
    const key = String(opts.cell ?? "").replace(/[^A-Za-z0-9]/g, "");
    const scoped = opts.scoped && typeof opts.scoped === "object" ? Object.fromEntries(Object.entries(opts.scoped).map(([k, v]) => [String(k), String(v)])) : null;
    f.port.postMessage({ op: "run", id, code, key, mangle: !!opts.mangle && !!key, above: Array.isArray(opts.above) ? opts.above.map(String) : null, scoped });
  }
  /** Whether an interact id is one of this kernel's: its widgets' ids are prefixed IID (Sagebrush's own are numbers),
   *  a restarted runtime's too, so a move of one is said to be gone rather than sent to another interpreter. */
  owns(iid) {
    return typeof iid === "string" && iid.startsWith(IID);
  }
  /** A control moved: its interact's function run again in the runtime that drew it, as Sagebrush's own kernel's
   *  interact(iid, values, sink). Gone with a restart: said. */
  interact(iid, values, sink) {
    const runtime = this.iids.get(iid);
    const f = runtime ? this.frames.get(runtime) : null;
    sink.start?.();
    if (!f || f.failed) { sink.out("This interact is gone (the runtime restarted): run its cell again.\n", true); sink.done(0, {}); return; }
    const id = ++this.n;
    f.runs.set(id, sink);
    f.port.postMessage({ op: "interact", id, iid: Number(String(iid).slice(f.prefix.length)), values: values && typeof values === "object" ? values : {} });
  }
  /** The language was chosen: its runtime starts loading now, before a cell runs. */
  warm(mode) {
    const m = FALLBACK_MODES[mode];
    if (m) this.frame(m.runtime);
  }
  ask(_msg, _mode, fallback) { return Promise.resolve(fallback); }
  /** Stop, as Sagebrush's own kernel does it: the run going is interrupted (Python's KeyboardInterrupt, R's interrupt),
   *  every variable kept, and the runs queued behind it skipped; one that hasn't stopped 2 s later (deep in C, or a page
   *  that can't be interrupted) ends with its runtime, restarted (its variables gone, the notebook's outputs stale). */
  interrupt(message = "\nStopped: it did not stop when interrupted, so the runtime was restarted; variables are gone.\n") {
    for (const [runtime, f] of this.frames) {
      if (!f.runs.size) continue;
      const waiting = [...f.runs.keys()];
      f.stopMessage = message;
      f.port.postMessage({ op: "interrupt", through: this.n });
      setTimeout(() => {
        if (this.frames.get(runtime) !== f || !waiting.some((id) => f.runs.has(id))) return;
        this.drop(runtime, message);
        this.emit("restart"); // (its variables gone: the notebook's outputs stale)
      }, this.stopMs);
    }
  }
  /** Whether a run is in flight in any of its runtimes. */
  busy() {
    for (const f of this.frames.values()) if (f.runs.size) return true;
    return false;
  }
  restart(message = "Restarted") {
    for (const runtime of [...this.frames.keys()]) this.drop(runtime, message);
    this.emit("restart");
  }
  drop(runtime, message) {
    const f = this.frames.get(runtime);
    if (!f) return;
    this.frames.delete(runtime);
    for (const [k, r] of this.iids) if (r === runtime) this.iids.delete(k);
    clearTimeout(f.silent);
    f.failed ??= "stopped"; // (and nothing more is heard from it)
    for (const s of f.runs.values()) s.stopped(message);
    f.runs.clear();
    // (its runtime ended first (the worker that runs it), then its page: a run that never stops never outlives it)
    try { f.port.postMessage({ op: "close" }); } catch { /* (closed) */ }
    f.port.onmessage = null;
    setTimeout(() => f.close(), 250);
    this.generation++;
  }
}
const OUTPUT_CAP = 16 * 2 ** 20;
const IID = "f"; // (the fallback's interact ids: "f" + the runtime's own)
const FALLBACK_LABEL = { pyodide: FALLBACK_MODES.cpython.label, webr: FALLBACK_MODES.gnur.label };

/** One kernel for the notebook: a fallback mode's cells (and questions, and warming up) go to its own fallback kernel,
 *  made by `makeFallback` the first time one is needed; everything else to `inner`, as it is. Stop and Restart reach
 *  both. The same `inner` always gives the same router, and so the same fallback: each interpreter (each notebook's,
 *  each restart-free replay's) its own runtimes. */
const routers = new WeakMap();
const fallbacks = new WeakMap(); // router -> its fallback kernel, once made
const isRouter = new WeakSet();
/** The router's fallback kernel, if it has made one (tests; the page's Stop). */
export const fallbackOf = (router) => fallbacks.get(router) ?? null;
/** The fallback runtimes of an interpreter (`k`: the router the notebook was given, or the interpreter inside it)
 *  restarted, if it has any: a history version recomputed from nothing, an interpreter closed (evicted). */
export function restartFallbacks(k, message = "Restarted") {
  const r = isRouter.has(k) ? k : routers.get(k);
  (r && fallbacks.get(r))?.restart(message);
}
export function routeFallback(inner, makeFallback) {
  if (!inner || isRouter.has(inner)) return inner;
  const had = routers.get(inner);
  if (had) return had;
  let fb = null;
  const subs = new Set(); // the listeners given to the router: {ev, f, off}
  const fallback = () => {
    if (!fb) {
      fb = makeFallback();
      fallbacks.set(r, fb);
      fb.targetSink = (target) => (typeof inner.targetSink === "function" ? inner.targetSink(target) : null);
      fb.interactUpdate = (u) => (typeof inner.interactUpdate === "function" ? inner.interactUpdate(u) : null);
      for (const e of subs) e.off = fb.on(e.ev, e.f);
    }
    return fb;
  };
  const r = new Proxy(inner, {
    get(t, p) {
      if (p === "execute") return (code, o, sink) => (isFallbackMode(o?.mode) ? fallback().execute(code, o, sink) : t.execute(code, o, sink));
      if (p === "ask") return (msg, mode, d) => (isFallbackMode(mode) ? fallback().ask(msg, mode, d) : t.ask(msg, mode, d));
      // (a control moved: the kernel that drew it runs its function again)
      if (p === "interact") return (iid, values, sink, o) => (fb?.owns(iid) ? fb.interact(iid, values, sink) : t.interact(iid, values, sink, o));
      if (p === "warm") return (mode) => (isFallbackMode(mode) ? fallback().warm(mode) : t.warm?.(mode));
      // (Stop: the fallback's run while one is in flight, Sagebrush's interpreter only if it has runs of its own; never
      //  a restart of the one idle, whose restart would make the fallback's outputs look gone)
      if (p === "interrupt") return (m) => { if (fb?.busy()) { fb.interrupt(m); if (t.pending?.size) t.interrupt(m); } else t.interrupt(m); };
      // (the notebook's listeners hear both: a fallback runtime's restart makes its outputs stale too)
      if (p === "on") return (ev, f) => {
        const off = t.on(ev, f);
        const e = { ev, f, off: fb ? fb.on(ev, f) : null };
        subs.add(e);
        return () => { off?.(); e.off?.(); subs.delete(e); };
      };
      if (p === "restart") return (m) => { fb?.restart(m); t.restart(m); };
      const v = Reflect.get(t, p, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  routers.set(inner, r);
  isRouter.add(r);
  return r;
}
