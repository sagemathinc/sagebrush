// The fallback runtimes' kernel (prototype, Dec 11 2026, behind ?fallback-runtimes): CPython (Pyodide), GNU R (webR)
// and GNU Octave (xeus-octave), each a notebook language the person chooses explicitly. Nothing
// ever switches to one by itself.
//
// Each runtime runs in its own sandboxed frame (web/fallback/index.html: an opaque origin, its own CSP, the runtime's
// pinned files checked by hash), started on the first cell that needs it. The notebook keeps its reactive scheduling:
// its own static analysis (the base language's, python, r or matlab) decides what runs, and this kernel only executes what it
// is given. CPython also handles widget callbacks. When a runtime cannot interrupt a run, Stop restarts it and marks its
// outputs stale.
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

import { version, files } from "../vendor/octave/manifest.json";

export const OCTAVE_BASE = "/vendor/octave/" + version + "/";
// (the whole message where the build has no Octave files, whether the build says so or its server does)
export const OCTAVE_UNAVAILABLE = "GNU Octave isn't available in this build";
// The opaque frame has no persistent storage or stable HTTP cache partition.
// Only the notebook fetches these fixed paths. Check even a cache hit, before
// handing bytes (never a URL to fetch) to the sandbox.
async function octaveFiles(signal) {
  const ask = async (name, wire, cache) => {
    try { return await fetch(OCTAVE_BASE + wire + ".bin", { signal, cache, credentials: "omit", redirect: "error" }); }
    catch (e) { throw new Error(`its runtime file ${name} couldn't be downloaded (${e?.message ?? e})`); }
  };
  // (a server may answer a missing file with its home page)
  const home = (r) => /^text\/html/i.test(r.headers.get("content-type") ?? "");
  const there = (r) => r.ok && !home(r);
  // (only these say the file isn't there: any other answer (429, 503) is a server that can't send it now)
  const gone = (r) => r.status === 404 || r.status === 410 || (r.ok && home(r));
  const list = Object.entries(files);
  // A cached "not found" must not outlive the missing file, so ask the server itself before saying so.
  const answers = list.map(async ([name, { wire }]) => {
    const r = await ask(name, wire, "force-cache");
    return there(r) ? r : ask(name, wire, "reload");
  });
  // One missing file is a broken copy, named. All of them missing is a build without Octave.
  const some = Promise.any(answers.map(async (a) => { if (gone(await a)) throw new Error("missing"); }));
  some.catch(() => {});
  const read = async (name, wire, r) => {
    if (!there(r) && !gone(r)) throw new Error(`its runtime file ${name} couldn't be downloaded (HTTP ${r.status}). Try Restart`);
    if (!there(r)) {
      await some.catch(() => { throw Object.assign(new Error(OCTAVE_UNAVAILABLE), { unavailable: true }); });
      throw new Error(`its runtime file ${name} is missing from this site (HTTP ${r.status})`);
    }
    let bytes;
    try { bytes = await r.arrayBuffer(); }
    catch (e) { throw new Error(`its runtime file ${name} couldn't be downloaded (${e?.message ?? e})`); }
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") === wire ? bytes : null;
  };
  const entries = await Promise.all(list.map(async ([name, { wire }], i) => {
    // (wrong bytes may be the browser's copy: the server's own, once, before refusing)
    const bytes = await read(name, wire, await answers[i]) ?? await read(name, wire, await ask(name, wire, "reload"));
    if (!bytes) throw new Error(`Octave SHA-256 mismatch: ${name}`);
    return [name, bytes];
  }));
  return Object.fromEntries(entries);
}

// The notebook page supplies the lexer. Boards share this kernel for
// CPython and GNU R and build their declarations from web/ alone.
let octaveNames;
export function setOctaveNames(names) { octaveNames = names; }

// The renamer has reserved each ASCII spelling against all notebook
// identifiers. Only replace lexer spans, never a matching string or comment.
function octaveCode(code) {
  const scoped = Object.create(null);
  if (!code.includes("ʹ")) return { code, scoped };
  const { lex, octaveName } = octaveNames;
  const parts = [];
  let tokens;
  try { tokens = lex(code, true); }
  catch { return { code, scoped }; } // let Octave diagnose the original input
  let row = 1, start = 0, copied = 0;
  for (const { t, v, line, col } of tokens) {
    if (t !== "id" || !v.includes("ʹ")) continue;
    const key = octaveName(v);
    scoped[key] = v.slice(0, v.indexOf("ʹ"));
    while (row < line) { start = code.indexOf("\n", start) + 1; row++; }
    const at = start + col - 1;
    parts.push(code.slice(copied, at), key);
    copied = at + v.length;
  }
  parts.push(code.slice(copied));
  return { code: parts.join(""), scoped };
}

import { wheels } from "../fallback/wheels.js";

export const FALLBACK_MODES = Object.freeze({
  cpython: Object.freeze({ runtime: "pyodide", base: "python", label: "Python (CPython)" }),
  gnur: Object.freeze({ runtime: "webr", base: "r", label: "R (GNU R)" }),
  octave: Object.freeze({ runtime: "octave", base: "matlab", label: "MATLAB (GNU Octave)" }),
});
export const FALLBACK_TITLES = Object.freeze({
  cpython: "Python (CPython): standard Python, run by Pyodide in this browser (a temporary option; it loads when chosen)",
  gnur: "R (GNU R): standard R, run by webR in this browser (a temporary option; it loads when chosen)",
  octave: "MATLAB (GNU Octave): GNU Octave (GPL-3.0-or-later), run by xeus-octave in this browser (about 20 MB on first use; Stop restarts it; licenses and source in Run target → About)",
});

// One preference for the notebook and board menus. A saved language works with the preference off too.
export function fallbackMenus() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has("fallback-runtimes")) localStorage.setItem("sagebrush-fallback-runtimes", q.get("fallback-runtimes") === "0" ? "0" : "1");
    return localStorage.getItem("sagebrush-fallback-runtimes") === "1";
  } catch { return false; }
}
export const isFallbackMode = (m) => Object.prototype.hasOwnProperty.call(FALLBACK_MODES, m);

/** The runtime's page in a hidden sandboxed frame: (runtime, opened, failed) -> {port, close}; `opened()` once the page
 *  is there and has been given its port; `failed(text, unavailable)` when its files can't be had, whatever the page says. */
export const frameConnect = (src) => (runtime, opened, failed) => {
  const iframe = document.createElement("iframe");
  iframe.sandbox = "allow-scripts";
  // (cross-origin isolated like the page, so webR gets its SharedArrayBuffer channel: R starts in seconds, not a
  //  minute and more over PostMessage)
  //  ("*": the frame's origin is opaque, which newer WebKit doesn't take for its src's: web/notebook/runner-worker.js)
  iframe.allow = "cross-origin-isolated *";
  iframe.hidden = true;
  iframe.title = `${runtime} runtime`;
  iframe.src = src;
  const ch = new MessageChannel();
  const loading = new AbortController();
  iframe.addEventListener("load", () => {
    iframe.contentWindow?.postMessage({ sagebrushFallback: 1, runtime }, "*", [ch.port2]);
    opened();
    if (runtime === "octave") octaveFiles(loading.signal).then(
      (files) => ch.port1.postMessage({ op: "octave-files", files }, Object.values(files)),
      (err) => {
        if (loading.signal.aborted) return; // (closed)
        const error = String(err.message ?? err);
        failed(error, err.unavailable === true);
        ch.port1.postMessage({ op: "octave-files", error }); // (its worker ends)
        loading.abort(); // (the other downloads too)
      },
    );
  }, { once: true });
  document.body.append(iframe);
  return { port: ch.port1, close() { loading.abort(); ch.port1.close(); iframe.remove(); } };
};

// Only the notebook can ask for consent. A cell has no access to the page's storage,
// and the opaque frame's CSP still permits only the pinned runtime directories.
async function packageRequest(f, d) {
  const reply = { op: "package", request: d.request };
  try {
    if (d.action === "finish") { f.install = null; return; }
    if (d.action === "pip") {
      f.install = null;
      if (!confirm("Allow this Python install? Packages and dependencies can run unreviewed code, read notebook data and send data to PyPI. Only allow an install you trust.\n\n" + d.args))
        throw new Error("Free-form installs are disabled. Run the cell again and confirm the Python install to enable it for this run.");
      f.install = d.id;
    } else {
      let url, pin, headers;
      if (d.action === "download" && f.install === d.id) {
        url = new URL(d.url);
        if (!(url.origin === "https://pypi.org" && /^\/(pypi|simple)\//.test(url.pathname) ||
              url.origin === "https://files.pythonhosted.org" && /^\/packages\/.*\.whl$/.test(url.pathname)))
          throw new Error("Only PyPI wheels are supported");
        if (/^\/simple\//.test(url.pathname)) headers = { Accept: "application/vnd.pypi.simple.v1+json" };
      } else if (d.action === "numba") url = "/fallback/numba.json";
      else if (Object.hasOwn(wheels, d.action)) {
        const wheel = wheels[d.action];
        url = "/fallback/" + wheel.file;
        pin = wheel.sha256;
      } else throw new Error("Unknown package request");
      const response = await fetch(url, { headers, credentials: "omit", redirect: "error" });
      if (!response.ok) throw new Error(`Package download failed (HTTP ${response.status})`);
      const bytes = await response.arrayBuffer();
      if (pin && new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex() !== pin)
        throw new Error(`The ${d.action} wheel failed its SHA-256 check`);
      reply.type = response.headers.get("content-type");
      reply.bytes = bytes;
    }
  } catch (e) { reply.error = String(e.message ?? e); }
  f.port.postMessage(reply, reply.bytes ? [reply.bytes] : []);
}

export class FallbackKernel {
  /** src: the frame page's URL (web/fallback/index.html, built to /fallback/); connect: how a runtime's page is reached
   *  (frameConnect(src); a test's own); silentMs: how long an opened page may say nothing before its cells fail;
   *  files: an optional per-run snapshot and save operation bound to this notebook;
   *  stopMs: how long a Stop waits for the run to end before it restarts the runtime; completeMs: Tab deadline;
   *  octave: false where the build has no Octave files (its cells say so, and nothing is loaded). */
  constructor({ octave = true, files = null, src = "/fallback/", connect = frameConnect(src), silentMs = 15000, stopMs = 2000, completeMs = 2000 } = {}) {
    this.octave = octave;
    this.files = files;
    this.queue = Promise.resolve();
    this.connect = connect;
    this.silentMs = silentMs;
    this.stopMs = stopMs;
    this.completeMs = completeMs;
    this.generation = 1;
    this.frames = new Map(); // runtime -> { iframe, port, runs: Map(id -> sink), failed: string|null, ready: boolean }
    this.listeners = new Map();
    this.n = 0;
    this.iids = new Map(); // interact id (IID + the runtime's) -> its runtime
    this.targetSink = null; // (an interact's output area, by its id: the notebook's, through the router)
    this.groups = new Map(); // a Run all's stop group -> its last run's ending (true: it succeeded)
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
    const f = { prefix, port: null, close: null, runs: new Map(), forgets: new Map(), questions: new Map(), asking: null, failed: null, ready: false, loading: "", silent: null };
    this.frames.set(runtime, f);
    // (the page answers at once; one that doesn't (no /fallback/ page here, as in the desktop app, or one blocked)
    //  fails its cells, said, never leaves them running)
    const c = this.connect(runtime, () => {
      if (this.frames.get(runtime) !== f) return;
      f.silent = setTimeout(() => this.heard(runtime, f, { t: "failed", text: "its page didn't answer (the fallback runtimes are available on the website only)" }), this.silentMs);
    }, (text, unavailable) => { if (this.frames.get(runtime) === f) this.heard(runtime, f, { t: "failed", text, unavailable }); });
    f.port = c.port;
    f.close = c.close;
    f.port.onmessage = (m) => this.heard(runtime, f, m.data);
    this.emit("loading", FALLBACK_LABEL[runtime]);
    return f;
  }
  heard(runtime, f, d) {
    if (!d || typeof d !== "object") return;
    clearTimeout(f.silent);
    if (d.t === "complete") {
      if (f.asking?.id === d.id) f.asking = null;
      f.questions.get(d.id)?.(d);
      return;
    }
    if (d.t === "done" && f.forgets.delete(d.id)) return;
    const sink = d.id !== undefined ? f.runs.get(d.id) : undefined;
    if (d.t === "loading") { f.loading = String(d.text ?? ""); this.emit("status", `loading ${runtime}: ${f.loading}`); return; }
    // (Stop reached a run its runtime can't interrupt (webR and Octave): restarted now, not after the wait)
    if (d.t === "uninterruptible") {
      if (this.frames.get(runtime) === f && f.runs.size) { this.drop(runtime, f.stopMessage ?? "Stopped: the runtime restarted"); this.emit("restart"); }
      return;
    }
    // (webR after a WebAssembly trap, which R can't go on from: the run says why, the runtime restarts as Stop's does,
    //  and the runs queued behind it are stopped, never run on that session)
    if (d.t === "fatal") {
      if (this.frames.get(runtime) !== f) return;
      const why = String(d.text ?? "unknown error");
      const message = `R (webR) stopped with an error: ${why}. The R session was restarted; run the cells again.\n`;
      const title = "The R session was restarted after an error. Run the cells you need again.";
      // A preliminary forget belongs to the following run. During startup
      // there is no command id yet. Tab has its own cell, even past its deadline.
      const id = d.id === null && !f.ready ? f.runs.keys().next().value : f.forgets.get(d.id) ?? d.id;
      const run = f.runs.get(id);
      const tab = run ? null : f.asking;
      if (run) { f.runs.delete(id); run.stopped(message, title); }
      if (tab) f.questions.get(tab.id)?.({ prefix: "", matches: [] });
      this.drop(runtime, "Stopped: the runtime restarted after an error in an earlier cell", title, tab?.runs);
      this.emit("restart");
      // Settle even the asking cell's own runs first. Tab supplies their one explanation.
      tab?.onFatal?.(message);
      return;
    }
    if (d.t === "ready") { f.ready = true; this.emit("loading", null); this.emit("status", `${runtime} ready (${d.ms} ms)`); this.emit("ready", runtime, d.ms); return; }
    if (d.t === "failed") {
      if (f.failed) return;
      const text = String(d.text ?? "the runtime didn't load");
      f.failed = d.unavailable ? `${text}.\n` : `${FALLBACK_LABEL[runtime]} couldn't start: ${text}\n`;
      this.emit("loading", null);
      for (const finish of f.questions.values()) finish();
      for (const [id, s] of f.runs) { s.out(f.failed, true); s.done(0, { error: true }); f.runs.delete(id); }
      return;
    }
    if (!sink || sink.queued || sink.saving) return;
    if (runtime === "pyodide" && d.t === "package") { void packageRequest(f, d); return; }
    if (d.t === "done" && f.install === d.id) f.install = null;
    if (d.t === "done" && sink.finish) {
      sink.saving = true;
      void sink.finish(d);
      return;
    }
    // (an interact's function's output goes to its own area, as Sagebrush's own kernel routes it: targetSink)
    const dest = d.target != null && Number.isSafeInteger(d.target) ? this.targetSink?.(f.prefix + d.target) ?? null : sink;
    // (widgets: Sagebrush's own, drawn by the page; their ids prefixed, never one of Sagebrush's own kernel's)
    if (runtime === "pyodide" && d.t === "interact" && d.spec && typeof d.spec === "object" && Number.isSafeInteger(d.spec.id)) {
      this.iids.set(f.prefix + d.spec.id, runtime);
      dest?.interact?.({ ...d.spec, id: f.prefix + d.spec.id });
      return;
    }
    if (d.t === "clear") { dest?.clear?.(); return; }
    // (a widget changed from Python: its drawn controls redrawn (the notebook's interactUpdate), by the fallback's id)
    if (d.t === "update" && d.update && typeof d.update === "object" && Number.isSafeInteger(d.update.id)) {
      this.interactUpdate?.({ id: f.prefix + d.update.id, controls: d.update.controls, edit: sink.edit });
      return;
    }
    // (how the run ended, as Sagebrush's own kernel says it: an error fails the cell and cancels what depends on it;
    //  the globals widgets changed, for the cells reading them)
    if (d.t === "done") {
      f.runs.delete(d.id);
      f.sizes?.delete(d.id);
      sink.done(Number(d.ms) || 0, { error: d.error === true && d.interrupted !== true, shown: d.shown === true, ...(d.interrupted === true ? { interrupted: true } : {}), ...changedNames(d) });
      return;
    }
    // (input(): the cell's own field, as Sagebrush's kernel asks; a sink that can't ask is answered with nothing)
    if (runtime === "octave" && d.t === "input") {
      const answer = (value) => { try { f.port.postMessage({ op: "answer", value: typeof value === "string" ? value : null }); } catch { /* (closed) */ } };
      if (typeof sink.input === "function") sink.input(String(d.prompt ?? ""), answer);
      else answer(null);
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
    // (a Run all's run (stopGroup): sent once the group's run before it has ended, and skipped, its cell left as it was,
    //  once one of them failed or was stopped, as Jupyter's Run all stops at a cell that fails. Its code, language and
    //  runtime are the ones it was queued with)
    const group = typeof opts?.stopGroup === "string" ? opts.stopGroup : null;
    if (group === null) return this.executeNow(code, opts, sink);
    const prev = this.groups.get(group) ?? Promise.resolve(true);
    const next = prev.then((ok) => new Promise((settled) => {
      if (!ok) {
        if (sink.skipped) sink.skipped();
        else sink.stopped("");
        return settled(false);
      }
      this.executeNow(code, opts, {
        ...sink,
        done: (ms, info) => { sink.done(ms, info); settled(!info?.error && !info?.interrupted); },
        stopped: (message, title) => { sink.stopped(message, title); settled(false); },
      });
    }));
    this.groups.set(group, next);
    void next.then(() => { if (this.groups.get(group) === next) this.groups.delete(group); });
  }
  executeNow(code, opts, sink, move = null) {
    const mode = FALLBACK_MODES[opts?.mode];
    if (!mode) { sink.out(`not a fallback language: ${opts?.mode}\n`, true); sink.done(0); return; }
    if (mode.runtime === "octave" && !this.octave) {
      sink.start?.();
      sink.out(OCTAVE_UNAVAILABLE + ".\n", true);
      sink.done(0, { error: true });
      return;
    }
    // (the reactive notebook's forget: names a rerun no longer defines, removed from the runtime's globals first. Every
    //  run carries the list, often empty; a forget alone comes as a run with no code)
    const forget = Array.isArray(opts.forget) ? opts.forget.filter((x) => typeof x === "string") : [];
    if (mode.runtime === "octave" && !octaveNames && (code.includes("ʹ") || forget.some((name) => name.includes("ʹ")))) {
      sink.start?.();
      sink.out("GNU Octave: renaming scoped identifiers is unavailable.\n", true);
      sink.done(0, { error: true });
      return;
    }
    const f = this.frame(mode.runtime);
    sink.start?.();
    if (f.failed) { sink.out(f.failed, true); sink.done(0, { error: true }); return; }
    const forgetId = forget.length && code.trim() ? ++this.n : null;
    const forgetNames = mode.runtime === "octave" && octaveNames ? forget.map(octaveNames.octaveName) : forget;
    const id = ++this.n;
    if (f.asking?.onFatal && f.asking.cell != null && f.asking.cell === opts.cell && f.asking.doc === opts.doc) f.asking.runs.add(id);
    // (and what Sagebrush's own kernel is given to run a reactive cell: its key, private names, the cells above for
    //  _, __ and ___, page-order scoping's names)
    const key = String(opts.cell ?? "").replace(/[^A-Za-z0-9]/g, "");
    const scoped = opts.scoped && typeof opts.scoped === "object" ? Object.fromEntries(Object.entries(opts.scoped).map(([k, v]) => [String(k), String(v)])) : null;
    // Widget callbacks read and write project files just like cells, in the same queue.
    const hasCode = move !== null || !!code.trim();
    const msg = move ? { op: "interact", id, ...move }
      : mode.runtime === "octave" ? { op: "run", id, ...octaveCode(code) }
      : { op: "run", id, code, key, seed: opts.seed, mangle: !!opts.mangle && !!key, above: Array.isArray(opts.above) ? opts.above.map(String) : null, scoped };
    const send = (snapshot) => {
      if (!hasCode) { f.port.postMessage({ op: "forget", id, names: forgetNames }); return; }
      if (forgetId) {
        f.forgets.set(forgetId, id);
        f.port.postMessage({ op: "forget", id: forgetId, names: forgetNames });
      }
      if (snapshot) f.port.postMessage({ op: "files", id, ...snapshot.message });
      f.port.postMessage(msg);
    };
    // (the Octave frame has no project files yet: its runs go straight through)
    if (!this.files || mode.runtime === "octave") { f.runs.set(id, sink); send(); return; }

    // Serialize snapshot -> run -> durable save across both languages. A queued
    // run counts as busy, but cannot answer (or save) before it was sent.
    let release, snapshot;
    const done = new Promise((resolve) => { release = resolve; });
    const active = () => f.runs.has(id) && !f.failed && this.frames.get(mode.runtime) === f;
    const live = () => active() && id > (f.stoppedThrough ?? 0);
    const fail = (e) => {
      if (active()) sink.out(`Project files: ${e?.message ?? e?.code ?? e}\n`, true);
    };
    const run = {
      ...sink, queued: true,
      stopped(m, title) { release(); sink.stopped(m, title); },
      done(ms, info) { release(); sink.done(ms, info); },
      async finish(d) {
        let error = d.error === true;
        try {
          if (live() && !d.interrupted && snapshot && d.changes !== undefined) await snapshot.save(d.changes);
        } catch (e) { error = true; fail(e); }
        if (!active()) return;
        const interrupted = !live() || d.interrupted === true;
        f.runs.delete(id);
        f.sizes?.delete(id);
        run.done(Number(d.ms) || 0, { error: error && !interrupted, shown: d.shown === true, interrupted, files: snapshot?.io, ...changedNames(d) });
      },
    };
    f.runs.set(id, run);
    const prev = this.queue;
    this.queue = prev.then(() => done);
    void prev.then(async () => {
      try {
        if (live() && hasCode) snapshot = await this.files(live);
        if (!live()) return run.finish({});
        run.queued = false;
        send(snapshot);
      } catch (e) { fail(e); return run.finish({ error: true }); }
    });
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
    if (!f || f.failed) { sink.start?.(); sink.out("This interact is gone (the runtime restarted): run its cell again.\n", true); sink.done(0, {}); return; }
    // The page reuses its values object. Capture this event before the file queue can delay postMessage.
    this.executeNow("", { mode: "cpython" }, sink, {
      iid: Number(iid.slice(f.prefix.length)), values: values && typeof values === "object" ? structuredClone(values) : {},
    });
  }
  /** The language was chosen: its runtime starts loading now, before a cell runs. */
  warm(mode) {
    const m = FALLBACK_MODES[mode];
    if (m && (m.runtime !== "octave" || this.octave)) this.frame(m.runtime);
  }
  // Tab never opens a frame or queues behind a run or another question: while one is in the runtime (until its reply,
  // even one past the deadline), the next is declined at once. Questions have their own deadline and don't count as
  // runs for Stop. Late replies have no listener. msg: {complete: line, cell, mangle, above}, the cell's own run options.
  async ask(msg, mode, fallback) {
    const f = this.frames.get(FALLBACK_MODES[mode]?.runtime);
    const line = msg?.complete;
    if (typeof line !== "string" || !f?.ready || f.failed || f.runs.size || f.asking) return fallback;
    const id = ++this.n;
    f.asking = { id, cell: msg.cell, doc: msg.doc, onFatal: msg.onFatal, runs: new Set() };
    const key = String(msg.cell ?? "").replace(/[^A-Za-z0-9]/g, "");
    return new Promise((resolve) => {
      const finish = (d = null) => {
        clearTimeout(timer);
        f.questions.delete(id);
        if (typeof d?.prefix !== "string" || !line.endsWith(d.prefix) || !Array.isArray(d.matches)) return resolve(fallback);
        const matches = d.matches.slice(0, 500);
        if (!matches.every((x) => typeof x === "string" && x.startsWith(d.prefix))) return resolve(fallback);
        // (the common prefix of all the runtime's matches, the 500 shown and the rest: what Tab may insert)
        const common = typeof d.common === "string" && d.common.startsWith(d.prefix) && matches.every((x) => x.startsWith(d.common)) ? { common: d.common } : {};
        resolve({ matches, prefix: d.prefix, ...common });
      };
      const timer = setTimeout(finish, this.completeMs);
      f.questions.set(id, finish);
      try {
        f.port.postMessage({ op: "complete", id, line, key, mangle: !!msg.mangle && !!key, above: Array.isArray(msg.above) ? msg.above.map(String) : null });
      } catch { f.asking = null; finish(); }
    });
  }
  /** Stop, as Sagebrush's own kernel does it: the run going is interrupted (Python's KeyboardInterrupt, R's interrupt),
   *  every variable kept, and the runs queued behind it skipped; one that hasn't stopped 2 s later (deep in C, or a page
   *  that can't be interrupted) ends with its runtime, restarted (its variables gone, the notebook's outputs stale). */
  interrupt(message = "\nStopped: it did not stop when interrupted, so the runtime was restarted; variables are gone.\n") {
    this.emit("interrupt"); // (told first, as Sagebrush's own kernel does)
    for (const [runtime, f] of this.frames) {
      if (!f.runs.size) continue;
      const waiting = [...f.runs.keys()];
      f.stopMessage = message;
      f.stoppedThrough = this.n;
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
  drop(runtime, message, title, silent) {
    const f = this.frames.get(runtime);
    if (!f) return;
    this.frames.delete(runtime);
    for (const [k, r] of this.iids) if (r === runtime) this.iids.delete(k);
    clearTimeout(f.silent);
    f.failed ??= "stopped"; // (and nothing more is heard from it)
    for (const finish of f.questions.values()) finish();
    for (const [id, s] of f.runs) s.stopped(silent?.has(id) ? "" : message, title);
    f.runs.clear();
    // (its runtime ended first (the worker that runs it), then its page: a run that never stops never outlives it)
    try { f.port.postMessage({ op: "close" }); } catch { /* (closed) */ }
    f.port.onmessage = null;
    setTimeout(() => f.close(), 250);
    this.generation++;
  }
}
const OUTPUT_CAP = 16 * 2 ** 20;
function changedNames(d) {
  const names = Array.isArray(d.names) ? d.names.filter((n) => typeof n === "string").slice(0, 1000) : [];
  return names.length ? { names } : {};
}
const IID = "f"; // (the fallback's interact ids: "f" + the runtime's own)
const FALLBACK_LABEL = { pyodide: FALLBACK_MODES.cpython.label, webr: FALLBACK_MODES.gnur.label, octave: FALLBACK_MODES.octave.label };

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

// A remote selection changes the interpreter, but fallback cells still
// run here. Capture the notebook's file authority now, before lazy startup.
export function routeNotebookKernel(inner, local, stores, octave = true) {
  const files = stores.get(inner) ?? stores.get(local);
  return routeFallback(inner, () => new FallbackKernel({ files, octave }));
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
      if (p === "stopRestarts") return !fb?.busy() && t.stopRestarts;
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
