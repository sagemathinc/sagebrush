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
// routeFallback(kernel, fallback) gives the notebook one kernel: cells of a fallback mode go to the fallback kernel,
// everything else to Sagebrush's own, unchanged.

export const FALLBACK_MODES = Object.freeze({
  cpython: Object.freeze({ runtime: "pyodide", base: "python", label: "Python (CPython)" }),
  gnur: Object.freeze({ runtime: "webr", base: "r", label: "R (GNU R)" }),
});
export const isFallbackMode = (m) => Object.prototype.hasOwnProperty.call(FALLBACK_MODES, m);

export class FallbackKernel {
  /** src: the frame page's URL (web/fallback/index.html, built to /fallback/). */
  constructor({ src = "/fallback/" } = {}) {
    this.src = src;
    this.generation = 1;
    this.frames = new Map(); // runtime -> { iframe, port, runs: Map(id -> sink), failed: string|null, ready: boolean }
    this.listeners = new Map();
    this.n = 0;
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
    const iframe = document.createElement("iframe");
    iframe.sandbox = "allow-scripts";
    // (cross-origin isolated like the page, so webR gets its SharedArrayBuffer channel: R starts in seconds, not a
    //  minute and more over PostMessage)
    iframe.allow = "cross-origin-isolated";
    iframe.hidden = true;
    iframe.title = `${runtime} runtime`;
    iframe.src = this.src;
    const ch = new MessageChannel();
    const f = { iframe, port: ch.port1, runs: new Map(), failed: null, ready: false, loading: "" };
    ch.port1.onmessage = (m) => this.heard(runtime, f, m.data);
    // (the frame answers at once; a frame that doesn't (no /fallback/ page here, as in the desktop app, or one blocked)
    //  fails its cells, said, never leaves them running)
    iframe.addEventListener("load", () => {
      iframe.contentWindow?.postMessage({ sagebrushFallback: 1, runtime }, "*", [ch.port2]);
      f.silent = setTimeout(() => this.heard(runtime, f, { t: "failed", text: "its page didn't answer (the fallback runtimes are available on the website only)" }), 15000);
    }, { once: true });
    document.body.append(iframe);
    this.frames.set(runtime, f);
    this.emit("loading", true);
    return f;
  }
  heard(runtime, f, d) {
    if (!d || typeof d !== "object") return;
    clearTimeout(f.silent);
    const sink = d.id !== undefined ? f.runs.get(d.id) : undefined;
    if (d.t === "loading") { f.loading = String(d.text ?? ""); this.emit("status", `loading ${runtime}: ${f.loading}`); return; }
    if (d.t === "ready") { f.ready = true; this.emit("loading", false); this.emit("status", `${runtime} ready (${d.ms} ms)`); this.emit("ready", runtime, d.ms); return; }
    if (d.t === "failed") {
      f.failed = String(d.text ?? "the runtime didn't load");
      this.emit("loading", false);
      for (const [id, s] of f.runs) { s.out(`${FALLBACK_LABEL[runtime]} couldn't start: ${f.failed}\n`, true); s.done(0); f.runs.delete(id); }
      return;
    }
    if (!sink) return;
    if (d.t === "done") { f.runs.delete(d.id); f.sizes?.delete(d.id); sink.done(Number(d.ms) || 0); return; }
    // (at most OUTPUT_CAP of a run's output shown; past it, one note and nothing more of that run)
    const size = d.t === "out" ? String(d.text ?? "").length : d.t === "display" && d.bundle && typeof d.bundle === "object" ? JSON.stringify(d.bundle).length : 0;
    f.sizes ??= new Map();
    const had = f.sizes.get(d.id) ?? 0;
    f.sizes.set(d.id, had + size);
    if (had + size > OUTPUT_CAP) {
      if (had <= OUTPUT_CAP) sink.out(`\n(more output than ${OUTPUT_CAP / 2 ** 20} MB: the rest isn't shown)\n`, true);
      return;
    }
    if (d.t === "out") sink.out(String(d.text ?? ""), !!d.err);
    else if (d.t === "display" && size) sink.display(d.bundle);
  }
  execute(code, opts, sink) {
    const mode = FALLBACK_MODES[opts?.mode];
    if (!mode) { sink.out(`not a fallback language: ${opts?.mode}\n`, true); sink.done(0); return; }
    const f = this.frame(mode.runtime);
    sink.start?.();
    if (f.failed) { sink.out(`${mode.label} couldn't start: ${f.failed}\n`, true); sink.done(0); return; }
    // (the reactive notebook's forget: names a rerun no longer defines, removed from the runtime's globals first. Every
    //  run carries the list, often empty; a forget alone comes as a run with no code)
    const forget = Array.isArray(opts.forget) ? opts.forget.filter((x) => typeof x === "string") : [];
    if (forget.length) f.port.postMessage({ op: "forget", id: ++this.n, names: forget });
    const id = ++this.n;
    f.runs.set(id, sink);
    if (!code.trim()) { f.port.postMessage({ op: "forget", id, names: [] }); return; }
    f.port.postMessage({ op: "run", id, code });
  }
  ask(_msg, _mode, fallback) { return Promise.resolve(fallback); }
  /** Stop: a runtime here can't be interrupted, so the one running is restarted (its variables are gone, and the
   *  notebook's outputs become stale). */
  interrupt(message = "Stopped: the runtime restarted") {
    for (const [runtime, f] of this.frames) if (f.runs.size) this.drop(runtime, message);
  }
  restart(message = "Restarted") {
    for (const runtime of [...this.frames.keys()]) this.drop(runtime, message);
    this.emit("restart");
  }
  drop(runtime, message) {
    const f = this.frames.get(runtime);
    if (!f) return;
    this.frames.delete(runtime);
    for (const s of f.runs.values()) s.stopped(message);
    f.port.close();
    f.iframe.remove();
    this.generation++;
  }
}
const OUTPUT_CAP = 16 * 2 ** 20;
const FALLBACK_LABEL = { pyodide: FALLBACK_MODES.cpython.label, webr: FALLBACK_MODES.gnur.label };

/** One kernel for the notebook: a fallback mode's cells (and questions) go to `fallback`; everything else to `inner`,
 *  as it is. Stop and Restart reach both. The same `inner` always gives the same router. */
const routers = new WeakMap();
export function routeFallback(inner, fallback) {
  if (!inner) return inner;
  const had = routers.get(inner);
  if (had) return had;
  const r = new Proxy(inner, {
    get(t, p) {
      if (p === "execute") return (code, o, sink) => (isFallbackMode(o?.mode) ? fallback.execute(code, o, sink) : t.execute(code, o, sink));
      if (p === "ask") return (msg, mode, fb) => (isFallbackMode(mode) ? fallback.ask(msg, mode, fb) : t.ask(msg, mode, fb));
      if (p === "interrupt") return (m) => { fallback.interrupt(m); t.interrupt(m); };
      if (p === "restart") return (m) => { fallback.restart(m); t.restart(m); };
      const v = Reflect.get(t, p, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  routers.set(inner, r);
  return r;
}
