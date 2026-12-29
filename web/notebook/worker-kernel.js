// The in-browser kernel: Sagebrush's interpreter in a Web Worker
// (web/worker.ts -> sagebrush-worker.js), behind the notebook's Kernel
// interface (web/notebook/types.ts).  Anything with a Worker's interface
// works: the page's RemoteWorker runs Python natively behind `sagebrush
// notebook`'s local server.
//
//   const kernel = new WorkerKernel({ createWorker: () => new Worker("sagebrush-worker.js", { type: "module" }) });
//   kernel.on("status", (text) => ...);
//   kernel.on("loading", (what) => ...);  // a mode's library is being fetched ("Sage"), or done (null)
//   kernel.start();

const STOPPED = "\nStopped: it did not stop when interrupted, so the interpreter was restarted; variables are gone.\n";
// the flush request's bit in the interrupt word (src/runtime/interrupt.ts INTR_FLUSH), and how often it is set
const INTR_FLUSH = 16, FLUSH_MS = 200;
// (how long an interpreter may take to be ready before its status says it is starting)
const STARTING_MS = 3000;
// (the longest a hold keeps this worker's messages back: a hold waits for a save, and a save that never settles must not
// keep a run's done, and every message after it, from arriving: a cell that never finished, #4894)
const HOLD_MS = 10000;

// Reading ahead (readAhead): how long nothing must have been asked before the first step after a run, and before each
// later one (a test may set less: globalThis.__sbAheadMs)
const AHEAD_MS = 2000, AHEAD_STEP_MS = 250;
/** Whether this device and page may read ahead: 4 GB of memory or more, where the browser says how much there is;
 * elsewhere (Safari, Firefox) not on a phone or tablet. Not in a hidden tab, offline, on a slow connection or with
 * Save-Data on. */
function aheadFits() {
  const nav = globalThis.navigator, c = nav?.connection;
  if (!nav || globalThis.document?.visibilityState === "hidden" || nav.onLine === false || c?.saveData || /^(slow-2g|2g|3g)$/.test(c?.effectiveType ?? "")) return false;
  return typeof nav.deviceMemory === "number" ? nav.deviceMemory >= 4 : !(nav.maxTouchPoints > 0);
}

// A fast 53-bit hash of a run's output messages (cyrb53, fed incrementally),
// for TimeTravel replay to check that a replayed run printed the same.
function hashInit() { return [0xdeadbeef, 0x41c6ce57]; }
// (the legacy hash (outOld) is over the session's messages as they were cut before a run's value and error were said
// apart (src/notebook-session.ts tagged): a message that `joins` was cut from the one before only by that, so here
// it goes on in the hash, without its own head; every other cut, the run's own (a flush, a display), stays)
function oldStream(r, key, text, joins) {
  hashAdd(r.hOld, joins && r.oldLast === key ? text : `${key}:${text}`);
  r.oldLast = key;
}
function hashAdd(h, s) {
  let [h1, h2] = h;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h[0] = h1; h[1] = h2;
}
function hashEnd(h) {
  let [h1, h2] = h;
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
// (a display or interact bundle's canonical text: keys sorted at every depth, arrays in order, so every value in it counts.
//  The output hash had passed the top-level keys to JSON.stringify as a replacer list, which applies at every depth: it
//  dropped every nested key, so {"application/json": {"answer": 1}} and {..."answer": 2} hashed alike and a replay that
//  printed something else wasn't seen to diverge)
const sortedDeep = (v) => {
  if (v && typeof v.toJSON === "function") v = v.toJSON();
  return Array.isArray(v) ? v.map(sortedDeep)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortedDeep(v[k])])) : v;
};
const canon = (o) => JSON.stringify(sortedDeep(o));
// (the run's output as a sequence of events, each written unambiguously: a stream's text as one event however the
//  kernel's flushes cut it (consecutive messages of one stream and target are one run of text), a display with its
//  metadata (a picture's size is shown); each event's header between \u0001 and \u0002, its text with \\ and \0 escaped,
//  ended by \0, so no two different sequences make the same text. hashStream/hashClose: a stream's run of text)
const hashEsc = (t) => t.replace(/[\\\0]/g, (c) => (c === "\\" ? "\\\\" : "\\0"));
function hashClose(r) {
  if (r.hOpen !== null) { hashAdd(r.h, "\0"); r.hOpen = null; }
}
function hashEvent(r, key, text = null) {
  hashClose(r);
  if (text === null) hashAdd(r.h, "\u0001" + key + "\u0002\0");
  else hashAdd(r.h, "\u0001" + key + "\u0002" + hashEsc(text) + "\0");
}
// (an empty chunk is nothing written: whether a flush sends one is timing, not output)
function hashStream(r, key, text) {
  if (text === "") return;
  if (r.hOpen !== key) { hashClose(r); hashAdd(r.h, "\u0001" + key + "\u0002"); r.hOpen = key; }
  hashAdd(r.h, hashEsc(text));
}
/** The output hash's format: runs recorded with it say so (outv), so a replay knows which hash to compare. */
export const OUT_HASH_VERSION = 2;
// TODO(2026-11-29, one release): drop canonOld and outOld. They carry the old format's hash beside the new one, so the
// runs journals recorded before OUT_HASH_VERSION 2 (no outv) still replay as they did.
const canonOld = (o) => JSON.stringify(o, Object.keys(o ?? {}).sort());
// (a control as its output hash has it: a Password's value as "", an upload's files without their bytes: the hash is
// kept in the journal, and a hash of a known description with a password in it can be tested against a dictionary)
const unkeptControl = (c) => {
  if (!c || typeof c !== "object") return c;
  if (c.password) return { ...c, value: "" };
  if (c.kind === "upload" && Array.isArray(c.value)) return { ...c, value: c.value.map((f) => (f && typeof f === "object" ? { ...f, content: "" } : f)) };
  return c;
};
const unkeptSpec = (s) => (s && typeof s === "object" && Array.isArray(s.controls) ? { ...s, controls: s.controls.map(unkeptControl) } : s);

// input(): the answer to a worker's {input, buffer} (web/worker.ts's stdin),
// given at most once: reply(text) writes the line, reply(null) end of input.
// Int32 [0] the state (1 a line, 2 end of input), [1] its length in bytes,
// then its UTF-8 bytes, cut to fit at a character's boundary.  When the
// buffer isn't here (the runner's frame keeps it, web/runner/index.html),
// send(text) asks the frame to write it.  reply.retire() closes it unanswered
// (the question is over: its run asked another, was stopped or ended), and
// calls reply.onretire, set by whoever shows the question.
function answerInput(buffer, send) {
  let done = false;
  const reply = (text) => {
    if (done) return;
    done = true;
    if (!(typeof SharedArrayBuffer === "function" && buffer instanceof SharedArrayBuffer) || buffer.byteLength < 8) return send(text == null ? null : String(text));
    const ctl = new Int32Array(buffer, 0, 2);
    if (Atomics.load(ctl, 0) !== 0) return;
    if (text == null) {
      Atomics.store(ctl, 0, 2);
    } else {
      const max = buffer.byteLength - 8, enc = new TextEncoder();
      let s = String(text), bytes = enc.encode(s);
      while (bytes.length > max) bytes = enc.encode((s = Array.from(s).slice(0, -Math.max(1, Math.ceil((bytes.length - max) / 4))).join("")));
      new Uint8Array(buffer, 8, bytes.length).set(bytes);
      Atomics.store(ctl, 1, bytes.length);
      Atomics.store(ctl, 0, 1);
    }
    Atomics.notify(ctl, 0);
  };
  reply.retire = () => {
    if (done) return;
    done = true;
    reply.onretire?.();
  };
  return reply;
}

// (how long a check may wait for the interpreter to take it up: what runs
// before it is the board's code, which has its own bounds)
// (a test may set less: globalThis.__sbEvaluateStartMs)
const evaluateStartMs = () => Number(globalThis.__sbEvaluateStartMs) || 30_000;

// The library's chunks the worker fetched and installed (web/lib-lazy.ts),
// for the service worker to keep (web/sw.js): it keeps a chunk as it passes
// through it, and a page it did not control when it loaded (a first visit)
// fetched its first chunks past it, so offline they would be missing.  Told
// to the service worker once it controls the page; nothing to do if it
// already did at load (every fetch then went through it).
// (reading it throws in an opaque origin: a sandboxed frame, web/board's)
let sw;
try {
  sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
} catch {}
const controlledAtLoad = !!sw?.controller;
const unkept = new Set();
function flushChunks() {
  const c = sw?.controller;
  if (!c || !unkept.size) return;
  try {
    c.postMessage({ keep: [...unkept] });
  } catch {}
  unkept.clear();
}
function keepChunk(file) {
  if (!sw || controlledAtLoad || typeof file !== "string") return;
  unkept.add(file);
  flushChunks();
}
sw?.addEventListener?.("controllerchange", flushChunks);

// The optional package set's files the live interpreters use (web/
// pkgset-browser.ts), pinned in the service worker's package cache while
// they run: told every 2 minutes, kept 10 minutes after (web/sw.js).  Never
// permanent: a set no interpreter uses can be evicted, and is fetched again.
const pkgPins = new Map(); // kernel uid -> [sha256]
let pinTimer = null;
function pinPackages() {
  const all = [...new Set([...pkgPins.values()].flat())].slice(0, 64);
  try {
    if (all.length) sw?.controller?.postMessage({ pkgPin: all });
  } catch {}
  if (!pkgPins.size && pinTimer) {
    clearInterval(pinTimer);
    pinTimer = null;
  } else if (pkgPins.size && !pinTimer) pinTimer = setInterval(pinPackages, 2 * 60 * 1000);
}

// Live data's answer where a plain worker waits (src/live-data.ts's layout:
// Int32 [0] the state, [1] the length, then UTF-8 JSON), once, in a buffer of
// exactly the size the worker makes; the answers come checked
// (web/notebook/live-data.js), and the worker checks them again.
const LIVE_BUFFER = 8 + 2 * (4 << 20) + 64; // src/live-data.ts's 8 + LIVE_MAX_BYTES
function writeLive(buffer, a) {
  if (!(typeof SharedArrayBuffer === "function" && buffer instanceof SharedArrayBuffer) || buffer.byteLength !== LIVE_BUFFER) return;
  const ctl = new Int32Array(buffer, 0, 2);
  if (Atomics.load(ctl, 0) !== 0) return;
  let bytes = new TextEncoder().encode(JSON.stringify(a));
  if (bytes.length > LIVE_BUFFER - 8) bytes = new TextEncoder().encode('{"error":"unavailable"}');
  new Uint8Array(buffer, 8, bytes.length).set(bytes);
  Atomics.store(ctl, 1, bytes.length);
  Atomics.store(ctl, 0, 1);
  Atomics.notify(ctl, 0);
}
// (no admission given, and no page default (WorkerKernel.defaultLive): every request is unavailable, nothing fetched)
const NO_LIVE_DATA = { admit: (m, w, gen, active, send) => active() && send({ error: "unavailable" }), abort() {} };

export class WorkerKernel {
  static count = 0;
  // (live data's admission for a kernel given none: set by web/notebook/kernel-live.js, which the pages import)
  static defaultLive = null;
  /** The status of an interpreter that takes long to be ready. */
  static STARTING = "Python is starting…";
  /** Why this interpreter doesn't run a mode (a fallback runtime's, nbformat.js FALLBACK_BASE, whose code it would take
   * for Python), or null for every mode it runs: its languages, none, or a name it doesn't know, which is Python as ever.
   * (Here, not in a module of its own: this file is also loaded alone, from its text. The runs' chunk has it by its
   * host's class, web/workspace/run-verbs.ts.) */
  static cantRun(mode) {
    const name = mode === "octave" ? "MATLAB (GNU Octave)" : mode === "gnur" ? "R (GNU R)" : mode === "cpython" ? "Python (CPython)" : null;
    return name && `${name} can't run here, so nothing was run. Open the notebook in its own page and run it in a cell.`;
  }
  /**
   * @param {object} o
   * @param {() => Worker} o.createWorker a new worker (or anything with postMessage/onmessage/terminate)
   * @param {(worker: Worker) => Promise<void> | void} [o.onStart] called with each new worker before code runs (e.g. to send it files); nothing but its limits ({init}) is sent to the worker until it is done
   * @param {(message: any, worker: Worker) => boolean | void} [o.onMessage] sees each message first, with the worker that
   * sent it (an earlier one's, after a restart, may still arrive); returning true consumes it (e.g. fsChanged)
   * @param {string | null} [o.limits] the engine's limits, a JSON text (src/limits.ts): the deployment's
   *   or the course's, never a document's; omitted or null for the defaults.  Every worker this kernel
   *   starts, restarts too, is given the same value first ({init}), and runs nothing before it is valid;
   *   anything else supplied (an object, a number...) is passed on as it is, for the worker to refuse:
   *   settings given wrongly are never the defaults (the correctness review CORR-FF93-1)
   * @param {{admit: Function, abort: Function}} [o.live] live data's admission (web/notebook/live-data.js's
   *   LiveCalls, with the adapter that holds the reader's key); none: WorkerKernel.defaultLive's, if the page set one
   *   (web/notebook/kernel-live.js), else every live-data request is unavailable
   */
  constructor({ createWorker, onStart, onMessage, limits = null, live = null }) {
    this.uid = ++WorkerKernel.count; // (one of several: a page may run one per notebook)
    this.createWorker = createWorker;
    this.limits = limits === undefined ? null : limits;
    this.onStart = onStart;
    this.onMessage = onMessage;
    this.worker = null;
    this.nextId = 1;
    this.generation = 0; // a new interpreter: interacts and prompts from before are stale
    this.version = "";
    this.ready = false;
    this.started = Promise.resolve();
    this.startError = null;
    // (why nothing runs here as it is, its start failed or it was closed, or null; how often a start was refused, by the
    // runner's frame, a failure or a close, `refusal` its last reason; and that count as the person last asked for a run:
    // asked)
    this.unready = null;
    this.refusals = 0;
    this.refusal = "The interpreter was stopped.\n";
    this.pressedAt = 0;
    // (the files its code wasn't let change, the last ones: an agent's run says which)
    this.refusedFiles = [];
    this.interruptFlag = null;
    // id -> a sink {start(), out(text, isErr), display(bundle, metadata), interact(spec),
    // clear(), done(ms), stopped(message), skipped()} for running code, or
    // {reply(message)} for a question
    this.pending = new Map();
    this.listeners = { status: [], restart: [], ready: [], run: [], execute: [], loading: [] };
    // TimeTravel's journal: id -> what a run is ({kind, code, ...}), its
    // output hash and timing; reported by the "run" event when it is done
    this.runs = new Map();
    this.interrupted = new Set();
    // X1: each language's environment in this worker, per mode: {gen, token,
    // state: "pending" | "ready"}; requests that load it (a run, Tab, check,
    // a warm-up) settle the entry they were sent with, by id (modeClaims), and
    // only that entry: a late answer from an old worker or for an older entry
    // changes nothing.  A new worker starts with none.
    this.modeState = new Map();
    this.modeClaims = new Map();
    this.modeToken = 0;
    // (a notebook's runs not sent yet, by id: {entry, send}, `send` once the start is done; and the one sent last. One is
    // sent as the one before it has ended, so endRuns can end the rest)
    this.unsent = new Map();
    this.sentRun = 0;
    this.aheadTimer = null;
    this.aheadOn = false; // reading ahead goes on: whatever ends starts its wait again
    this.aheadGot = false; // the page has the files the next step needs (the runner's: need, got, web/worker.ts)
    this.aheadOver = null; // the last interpreter that has nothing left to read ahead (its generation)
    this.readyInfo = null; // the worker's ready message (seeded, startup clock)
    // input() questions shown and not yet answered: reply -> its run's id
    this.inputs = new Map();
    // changes a run waits on (web/worker.ts fsAsk), each admitted here only as a request of the run in flight in the
    // current worker: key -> {m, id, w, gen}; retired, answered no, at a Stop, the run's end or a new interpreter. The
    // keys this interpreter has asked with (answered once, never again) and the last run a Stop reached
    this.asks = new Map();
    this.askKeys = new Set();
    this.stoppedThrough = 0;
    // live data's admission (web/notebook/live-data.js): one for every worker this kernel starts
    // (none given, as until the key broker exists: the page's default, web/notebook/kernel-live.js's LiveCalls
    // with no adapter: FRED unavailable, seaborn's example datasets fetched by the page)
    this.live = live ?? WorkerKernel.defaultLive?.() ?? NO_LIVE_DATA;
    // where output addressed to an @interact goes (set by the notebook)
    this.targetSink = () => null;
  }

  /** Hold the current worker's later messages until `p` settles (whatever it settles to), or HOLD_MS passes, then deliver
   * them in order; a hold given up at its bound is said (the console, and a "holdStalled" event), never waited on further. */
  holdMessages(p) {
    const ms = globalThis.__sbHoldMs ?? HOLD_MS;
    let timer;
    const bounded = new Promise((settle) => {
      timer = setTimeout(() => {
        console.warn(`sagebrush: the interpreter's messages were held ${ms / 1000} s for a save that hasn't finished; delivering them now`);
        this.emit("holdStalled", ms);
        settle();
      }, ms);
      Promise.resolve(p).then(settle, settle);
    }).finally(() => clearTimeout(timer));
    const h = (this.held = (this.held ?? Promise.resolve()).then(() => bounded).then(() => {}, () => {}));
    h.then(() => { if (this.held === h) this.held = null; });
  }

  on(event, f) { (this.listeners[event] ??= []).push(f); return () => { this.listeners[event] = this.listeners[event].filter((g) => g !== f); }; }
  emit(event, ...args) { for (const f of this.listeners[event] ?? []) f(...args); }

  /** The person asks for a run now: what they ask for from here on may run, though a start was refused before. */
  pressed() { this.pressedAt = this.refusals; }
  /** Why a run asked for at `asked` (pressedAt then) isn't to begin any more, or null: a start was refused since, which
   * ends all that was asked for before it (a Run all's later cells, a Run waiting behind it), and what runs by itself
   * (an automatic rerun) until the person asks again. */
  refusedSince(asked) { return asked === this.refusals ? null : this.refusal; }
  /** Resolves once this interpreter is ready (true; a restart meanwhile is waited for), or its start has failed or it was
   * closed (false; `unready` says why). With `asked` (refusals as what waits was asked for): false too where a start was
   * refused since, as nothing asked for then is to begin. */
  async whenReady(asked = undefined) {
    const ok = this.ready || this.unready !== null ? this.ready : await new Promise((resolve) => {
      const offs = [this.on("ready", () => over(true)), this.on("unready", () => over(false))];
      const over = (ok) => { for (const off of offs) off(); resolve(ok); };
    });
    return ok && (asked === undefined || this.refusedSince(asked) === null);
  }
  // a start refused, `note` saying why: counted, before what waits for it is told
  countRefusal(note) {
    this.refusals++;
    this.refusal = `${String(note).trim() || "The interpreter was stopped."}\n`;
  }
  /** End all that was asked for before now and hasn't begun, `note` saying why beside each: the later cells of a Run all, a
   * Run waiting behind it, what runs by itself after them. The run under way goes on, and what the person asks for next runs. */
  endRuns(note) {
    this.countRefusal(note);
    for (const entry of this.dropUnsent()) this.notRun(entry);
  }
  // the runs not sent yet, forgotten: their entries, to be told so
  dropUnsent() {
    const waits = [...this.unsent].filter(([id, { entry }]) => this.pending.get(id) === entry);
    this.unsent.clear();
    for (const [id] of waits) {
      this.settleMode(id, false);
      this.pending.delete(id);
      this.runs.delete(id);
      this.interrupted.delete(id);
    }
    return waits.map(([, { entry }]) => entry);
  }
  // the next run is sent, once the one sent before it has ended
  sendNext() {
    for (const [id, { entry, send }] of this.unsent) {
      if (this.pending.get(id) !== entry) { this.unsent.delete(id); continue; }
      if (!send || this.pending.has(this.sentRun)) return;
      this.unsent.delete(id);
      this.sentRun = id;
      send();
    }
  }
  // what waits, `entry`, told that it isn't run: a cell, whose sink can be skipped, keeps the output it has
  notRun(entry) {
    if (entry.skipped) entry.skipped({ notRun: "unstarted", note: this.refusal });
    else (entry.stopped ?? entry.reply)?.(`\n${this.refusal}`);
  }
  // The start failed, `note` all there is to say: what waits isn't run, now or later by itself, and the next one asked
  // starts a new worker (retryStart): nothing ever runs in one whose start failed (the correctness review's CORR-PR68-3).
  startFailed(w, note, error = new Error(note)) {
    if (w !== this.worker || this.startError !== null) return;
    clearTimeout(this.startTimer);
    this.startError = error;
    this.ready = false;
    this.unready = String(note).trim();
    this.countRefusal(note);
    w.terminate();
    this.emit("status", "error: " + this.unready);
    this.retireInputs();
    const pending = [...this.pending.values()];
    this.pending.clear();
    this.runs.clear();
    this.interrupted.clear();
    // (X1: the languages' entries of an interpreter that never started are
    // gone, so the next user action asks again; nothing asks by itself,
    // the correctness review's X1-CODE-START)
    this.modeState.clear();
    this.modeClaims.clear();
    this.emit("unready", this.unready);
    for (const p of pending) this.notRun(p);
  }

  start() {
    this.ready = false;
    this.unready = null;
    this.context = null;
    clearTimeout(this.libTimer);
    this.libShown = false;
    this.emit("status", "loading…");
    this.generation++;
    this.aheadOn = this.aheadGot = false;
    this.modeState.clear();
    this.modeClaims.clear();
    // (the flag of the interpreter before is no way to stop this one: until it is ready, a Stop starts another (interrupt),
    // and what waited for it never runs. How the one before shared the epoch (sharesEpoch) stays the answer meanwhile: a
    // permission changed during the start then goes to this one as a message, which it takes before anything runs in it
    // (web/worker.ts raises its own word), and the run that waits isn't dropped by one more restart)
    this.interruptFlag = null;
    const t0 = performance.now();
    const w = (this.worker = this.createWorker());
    // (a slow start is said, once: its files may take a while to come on a slow line)
    clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => { if (w === this.worker && !this.ready) this.emit("status", WorkerKernel.STARTING); }, STARTING_MS);
    // (the worker's first message: its limits, web/worker.ts's init gate)
    try {
      w.postMessage({ init: { limits: this.limits } });
    } catch {
      // (a value postMessage can't copy, a function say: refused all the same)
      w.postMessage({ init: { limits: { uncloneable: typeof this.limits } } });
    }
    // (a barrier: every run, interact, question and check waits for onStart,
    // e.g. the notebook's package set resolved, and durable if pinned (index.html);
    // if it fails, what waits isn't run: startFailed)
    this.startError = null;
    // (a runner given up for the page's own interpreter meanwhile (`note`: what it says of what waited): what waits here
    // is answered as not run, as what the runner itself held (web/notebook/runner-worker.js), and only what is asked
    // after that runs there)
    w.ongiveup = (note) => {
      if (w !== this.worker) return;
      this.endRuns(note);
      if (!this.startDone) for (const [id, p] of [...this.pending]) w.refuse(p.reply ? { id } : { id, code: "" });
    };
    // (with nothing to wait for, what is asked goes to the worker at once, as
    // before; else it is queued until the start is done)
    this.startDone = !this.onStart;
    this.queued = 0;
    let begun;
    try {
      begun = Promise.resolve(this.onStart?.(w));
    } catch (e) {
      begun = Promise.reject(e);
    }
    this.started = begun.then(() => {
      if (w === this.worker) this.startDone = true;
    }, (e) => {
      const error = e ?? new Error("it did not start");
      // (`whole`: the error's words are all there is to say)
      this.startFailed(w, `${error.whole ? "" : "The interpreter did not start: "}${String(error.message ?? error).slice(0, 300)}`, error);
    });
    const handle = (ev) => {
      // (nothing more is taken from one whose start failed)
      if (w === this.worker && this.startError !== null) return;
      const m = ev.data;
      // (a change a run waits on: admitted here, before the page sees it, or answered no)
      if (m && m.fsAsk !== undefined) return this.takeAsk(m, w);
      if (this.onMessage?.(m, w)) return;
      if (m.initFailed !== undefined) {
        return this.startFailed(w, `This engine's settings are invalid: ${String(m.initFailed).slice(0, 300)}; ask the site's administrator.`);
      }
      if (m.ready) {
        clearTimeout(this.startTimer);
        this.readyInfo = { seeded: !!m.seeded, startup: m.startup?.clock ?? [], ms: performance.now() - t0, version: m.version || "" };
        this.version = m.version || "";
        this.interruptFlag = m.interrupt ? new Int32Array(m.interrupt) : null;
        // (what is in flight is asked, every FLUSH_MS, for the output it has written: its compiled loops
        // and the engine's polls send it (src/runtime/interrupt.ts, INTR_FLUSH), so a long computation
        // shows what it printed before it.  This page's timer asks, whoever holds the word: a runner frame
        // is asked by message (runner-worker.js flush), as its own timers are throttled while it is hidden;
        // nothing is asked while nothing is in flight)
        clearInterval(this.flushTimer);
        const frameFlush = this.interruptFlag ? undefined : w.flush;
        // (notified, as every producer of the word is: a time.sleep waiting on it wakes, sees no Ctrl-C, and waits on)
        this.flushTimer = this.interruptFlag || frameFlush ? setInterval(() => {
          if (!this.pending.size || w !== this.worker) return;
          if (this.interruptFlag) {
            Atomics.or(this.interruptFlag, 0, INTR_FLUSH);
            Atomics.notify(this.interruptFlag, 0);
          } else frameFlush();
        }, FLUSH_MS) : 0;
        // (the epoch word of what this document may change, a plain worker's: setPolicy stores it at once; a runner's
        // stays in its frame, which stores it as the policy passes through)
        this.epochWord = m.epoch ? new Int32Array(m.epoch) : null;
        this.epochShared = !!m.epoch || m.epochShared === true;
        this.context = m.context ?? null;
        this.ready = true;
        // (what runs by itself may again, after a start refused before this one: but outside the runner's frame only once the
        // person asks)
        if (w.outside !== true) this.pressed();
        this.readyText = `ready (sagebrush ${this.version}, ${Math.round(performance.now() - t0)} ms)`;
        this.emit("status", this.readyText);
        this.emit("ready");
        return;
      }
      // a mode's library, fetched the first time it runs (web/lib-lazy.ts):
      // said once it has taken 300 ms, until it is here, in the status and
      // ("loading" event) on the cells waiting for it
      if (m.libChunk !== undefined) return keepChunk(m.libChunk);
      // (a group the library couldn't load, offline or not: the cells show its item's download button, plan-b8-offline
      // §10; only the item's id and a few fields, checked here, never the traceback)
      if (m.offlineMissing !== undefined) {
        const o = m.offlineMissing;
        if (o && typeof o.item === "string" && /^[a-z0-9-]{1,64}$/.test(o.item) && (o.code === "SB_OFFLINE_MISSING" || o.code === "SB_FETCH_FAILED"))
          this.emit("offline-missing", { code: o.code, item: o.item, group: String(o.group).slice(0, 64), offline: o.offline === true, ...(Number.isInteger(o.status) ? { status: o.status } : {}) });
        return;
      }
      if (m.pkgUsed !== undefined) {
        if (w === this.worker && Array.isArray(m.pkgUsed)) pkgPins.set(this.uid, m.pkgUsed.filter((d) => typeof d === "string" && /^[0-9a-f]{64}$/.test(d)));
        return pinPackages();
      }
      if (m.pkgsetError !== undefined) return this.emit("status", `optional packages are off: ${String(m.pkgsetError).slice(0, 300)}`);
      if (m.libLoading !== undefined) {
        clearTimeout(this.libTimer);
        if (m.libLoading) this.libTimer = setTimeout(() => { this.libShown = true; this.emit("status", `loading ${m.libLoading}…`); this.emit("loading", m.libLoading); }, 300);
        else if (this.libShown) { this.libShown = false; this.emit("status", this.readyText); this.emit("loading", null); }
        return;
      }
      const p = this.pending.get(m.id);
      if (!p) return;
      // (a run's end: what the page does with it first, then the next)
      if (m.id === this.sentRun && (m.done || m.skipped || (m.notRun && m.stream))) queueMicrotask(() => this.sendNext());
      // (not run at all, its interpreter not started: a cell, whose sink can be skipped, keeps the output it has)
      if (m.notRun && m.stream && p.skipped) {
        this.settleMode(m.id, false);
        this.pending.delete(m.id);
        this.runs.delete(m.id);
        this.interrupted.delete(m.id);
        return p.skipped({ notRun: "unstarted", note: m.text });
      }
      // live data (web/worker.ts's liveData): admitted, checked again and bound to this worker, its generation and
      // this run, here, for a plain worker (its buffer) and a runner's (its frame writes the answer) alike
      if (m.liveData !== undefined) {
        const gen = this.generation;
        const send = (a) => (m.buffer ? writeLive(m.buffer, a) : w.postMessage({ runnerLive: m.id, key: m.liveData?.key, answer: a }));
        this.live.admit(m, w, gen, () => w === this.worker && gen === this.generation && this.pending.get(m.id) === p, send);
        return;
      }
      // (a request's one terminal message settles the language entry it was sent with)
      if (p.reply || m.skipped || m.done) this.settleMode(m.id, m.modeReady === true);
      if (p.reply) { this.pending.delete(m.id); if (this.aheadOn && !p.ahead) this.readAhead(); return m.unanswered ? p.stopped() : p.reply(m); }
      if (m.skipped) { this.pending.delete(m.id); this.runs.delete(m.id); if (this.aheadOn) this.readAhead(); return p.skipped ? p.skipped() : p.stopped(""); }
      const r = this.runs.get(m.id);
      if (r) {
        if (m.start) r.t = Date.now(), r.t0 = performance.now();
        const at = m.target != null ? "@" + m.target : "";
        if (m.stream) { hashStream(r, `${at}stream:${m.stream}`, String(m.text ?? "")); oldStream(r, `${at}${m.stream}`, String(m.text ?? ""), !!m.joins); }
        else if (m.display || m.interact || m.clear) r.oldLast = null;
        if (m.display) { hashEvent(r, `${at}display`, canon({ data: m.display, metadata: m.metadata && Object.keys(m.metadata).length ? m.metadata : null })); hashAdd(r.hOld, `${at}display:${canonOld(m.display)}`); }
        if (m.interact) { const s = unkeptSpec(m.interact); hashEvent(r, `${at}interact`, canon(s)); hashAdd(r.hOld, `${at}interact:${canonOld(s)}`); }
        if (m.clear) { hashEvent(r, `${at}clear`); hashAdd(r.hOld, `${at}clear`); }
        // (a widget's redraws: the last of each control in the run is part of what it shows, hashed at its end, in
        //  order of their keys (their timing, which coalescing changes, is not))
        if (m.update?.controls && typeof m.update.controls === "object") for (const [name, c] of Object.entries(m.update.controls)) (r.updates ??= new Map()).set(`${m.update.id}\u0000${name}`, canon(unkeptControl(c)));
      }
      if (m.start) { this.startedId = m.id; p.start?.(); }
      // (a widget changed from Python: its drawn controls redrawn, wherever they are: the page's interactUpdate)
      if (m.update) this.interactUpdate?.(m.update);
      // output of an @interact's function goes to that interact's area
      const dest = m.target != null ? this.targetSink(m.target) : p;
      // input(): the worker waits on m.buffer for a line (web/worker.ts's stdin);
      // the answer names this request (its key), and the run's earlier
      // question, if still shown, is over
      if (m.input) {
        this.retireInputs(m.id);
        const key = m.input.key;
        const reply = answerInput(m.buffer, (text) => w.postMessage({ runnerInput: m.id, key, text }));
        this.inputs.set(reply, m.id);
        if (dest?.input) dest.input(String(m.input.prompt ?? ""), reply);
        else reply(null);
      }
      if (dest) {
        // (an empty chunk is nothing written, as the output hash takes it: not drawn, an empty <pre> being visible;
        //  and what it is, when it is the run's error or value (src/notebook-session.ts): a sink that keeps outputs
        //  keeps it as Jupyter's error or execute_result; the output hash above is the same either way)
        if (m.stream && m.text !== "") dest.out(m.text, m.stream === "stderr", m.exception ? { exception: m.exception, mark: m.mark } : m.result ? { result: true, mark: m.mark } : undefined);
        if (m.display) dest.display(m.display, m.metadata, !!m.result);
        if (m.interact) dest.interact(m.interact);
        if (m.clear) dest.clear();
      }
      if (m.done) {
        this.retireInputs(m.id);
        this.retireAsks((e) => e.id === m.id);
        this.live.abort((c) => c.id === m.id);
        this.pending.delete(m.id);
        // (Stop: it ended with the KeyboardInterrupt it was sent)
        const interrupted = this.interrupted.has(m.id) && !!m.error;
        if (r) this.finishRun(m, r);
        else this.interrupted.delete(m.id);
        // (a run that a Stop reached doesn't begin it again)
        if (this.aheadOn || (r?.mode === "magma" && m.modeReady === true && m.id > this.stoppedThrough)) this.readAhead();
        p.done(m.ms, { error: !!m.error, ...(interrupted ? { interrupted: true } : {}), ...(m.exited === true ? { exited: true } : {}), ...(m.files ? { files: m.files } : {}), ...(m.names ? { names: m.names } : {}), ...(typeof m.evaluated === "string" ? { evaluated: m.evaluated } : {}), ...(typeof m.shown === "boolean" ? { shown: m.shown } : {}) });
      }
    };
    // (while a hold is pending, holdMessages, this worker's messages wait behind it, in order: a run's
    // done is then not settled before, e.g., the package set pin its import made is durable)
    this.held = null;
    w.onmessage = (ev) => {
      if (this.held === null) return handle(ev);
      const h = (this.held = this.held.then(() => handle(ev)).catch((e) => setTimeout(() => { throw e; })));
      h.then(() => { if (this.held === h) this.held = null; });
    };
    // (a worker that failed may never answer: what waits on it is told, and a
    // new one starts, rather than waiting forever; `whole`: what it's told, all of it, from a kernel of another place.
    // One that failed before it was ready has run nothing: startFailed, whose next run starts the new one; `answered`: it
    // answers what waits, or is asked later, as not run itself, web/notebook/runner-worker.js fail; `said`: its message is
    // all there is to say)
    w.onerror = (e) => {
      if (w !== this.worker || this.startError !== null) return;
      if (e.answered) {
        clearTimeout(this.startTimer);
        this.unready = e.message;
        this.endRuns(e.note);
        this.emit("status", "error: " + e.message);
        return this.emit("unready", e.message);
      }
      if (!this.ready && !e.whole) return this.startFailed(w, e.said ? e.message : `The interpreter did not start: ${String(e.message || "its worker couldn't be loaded").slice(0, 300)}`);
      clearTimeout(this.startTimer);
      this.emit("status", "error: " + (e.message || e));
      if (this.pending.size) this.restart(e.whole ? `\n${e.whole}\n` : `\nThe interpreter failed (${e.message || "an error in its worker"}) and was restarted; variables are gone.\n`);
    };
  }

  /**
   * Run code; `sink` receives what happens to it.
   * opts: {mode: "python"|"sage"|"magma"|"matlab"|"r", repl, cell (the notebook cell's id,
   * for the journal), clock (TimeTravel replay: the clock values to replay),
   * forget (global names to delete first: the reactive notebook), mangle
   * (the cell's `_` names are its own: the reactive notebook), seed (64 hex
   * digits: the run's entropy, the reactive notebook's per-cell seeds), count (the
   * number the cell's run will show, In[N], said by a syntax error of the cell), stopGroup
   * (the Run all it is part of: the interpreter skips the group's runs after one of them
   * fails, src/notebook-session.ts), explicit (the reactive notebook: a run the person
   * started, not an automatic rerun; only those may run a workspace module no such run
   * loaded: web/worker.ts's import rule; kept in the journal, for its replay), evict (the
   * workspace packages to load afresh first: an explicit run's, the reactive scheduler's), asked (`refusals` as the run
   * was asked for: one whose interpreter's start was refused since isn't run; given for a notebook's run, which is sent
   * to an interpreter in this browser once the one before it has ended: endRuns)}
   * The sink's done(ms, {error, interrupted, exited, files}) says whether the code
   * raised (interrupted: KeyboardInterrupt from interrupt()), whether a repl
   * run left its prompt (exited: exit() or quit(), the Console's), and
   * which files it read and wrote ({reads, writes}: paths).
   * A fallback runtime's mode (cantRun) is refused: an error, nothing sent and nothing journaled.
   */
  execute(code, opts, sink) {
    const no = WorkerKernel.cantRun(opts.mode);
    if (no) {
      sink.start?.();
      sink.out?.(no + "\n", true);
      return sink.done?.(0, { error: true });
    }
    if (!this.worker) return this.notRun(sink);
    if (opts.asked !== undefined && this.refusedSince(opts.asked) !== null) return this.notRun(sink);
    this.retryStart();
    const id = this.nextId++;
    this.pending.set(id, sink);
    const forget = { ...(opts.forget?.length ? { forget: [...opts.forget] } : {}), ...(opts.mangle && opts.cell ? { mangle: String(opts.cell).replace(/[^A-Za-z0-9]/g, "") } : {}), ...(opts.seed ? { seed: opts.seed } : {}), ...(opts.scoped && Object.keys(opts.scoped).length ? { scoped: { ...opts.scoped } } : {}), ...(Array.isArray(opts.above) ? { above: [...opts.above] } : {}), ...(typeof opts.stopGroup === "string" ? { stopGroup: opts.stopGroup } : {}), ...(opts.mangle && opts.cell ? { explicit: opts.explicit === true } : {}), ...(Array.isArray(opts.evict) && opts.evict.length ? { evict: opts.evict.map(String) } : {}) };
    const run = { kind: "code", code, mode: opts.mode, ...(opts.repl ? { repl: true } : {}), ...(opts.cell ? { cell: opts.cell } : {}), ...(opts.figures ? { figures: opts.figures } : {}), ...forget };
    // (what the run is, and the document version its code is from, are taken
    // now ("execute"); it goes to the worker once the start is done, and into
    // the journal when it is done ("run"))
    this.track(id, run);
    this.claim(id, opts.mode);
    const send = () => this.worker.postMessage({ id, code, sage: opts.mode === "sage", magma: opts.mode === "magma", matlab: opts.mode === "matlab", r: opts.mode === "r", ...(opts.repl ? { repl: true } : {}), ...(opts.clock ? { clock: opts.clock } : {}), ...(opts.figures ? { figures: opts.figures } : {}), ...(Number.isSafeInteger(opts.count) ? { count: opts.count } : {}), ...forget });
    if (opts.asked === undefined || this.remote || this.onHost?.()) return this.whenStarted(id, sink, send);
    const waits = { entry: sink, send: null };
    this.unsent.set(id, waits);
    this.whenStarted(id, sink, () => { waits.send = send; this.sendNext(); });
  }

  /** The sink of the run last started, while it is under way (not one still queued, nor a question). */
  get runUnderWay() { return this.pending.get(this.startedId); }
  // after the start, in the order asked, if this is still pending in the same worker
  whenStarted(id, entry, f) {
    this.onRequest?.(entry); // (what the page binds to it as it is asked: the folder its files go to)
    const w = this.worker;
    if (this.startDone && !this.startError && this.queued === 0) return f();
    this.queued++;
    this.started.then(() => {
      if (w !== this.worker) return;
      this.queued--;
      if (!this.startError && this.pending.get(id) === entry) f();
    });
  }
  // a worker whose start failed is replaced before anything more is asked of it
  retryStart() {
    if (this.startError === null) return;
    this.live.abort();
    this.worker?.terminate();
    this.start();
  }

  // The journal (TimeTravel): "execute" as a run is asked for (the page
  // saves the document's version then), "run" when it is done.
  track(id, run) {
    const r = { ...run, gen: this.generation, h: hashInit(), hOpen: null, hOld: hashInit(), t: 0, t0: 0 };
    this.runs.set(id, r);
    this.emit("execute", r);
  }
  finishRun(m, r) {
    this.runs.delete(m.id);
    if (r.updates) for (const k of [...r.updates.keys()].sort()) hashEvent(r, "update:" + k, r.updates.get(k));
    hashClose(r);
    const rec = { ...r, ms: r.t0 ? performance.now() - r.t0 : m.ms, out: hashEnd(r.h), outv: OUT_HASH_VERSION, outOld: hashEnd(r.hOld) };
    delete rec.h; delete rec.hOld; delete rec.oldLast; delete rec.hOpen; delete rec.t0; delete rec.updates;
    if (m.clock?.length) rec.clock = m.clock;
    if (m.overflow) rec.overflow = true;
    if (m.extra) rec.extra = m.extra;
    if (m.unused) rec.unused = m.unused;
    if (m.files?.sources?.length) rec.sources = m.files.sources;
    if (m.error) rec.error = true;
    if (this.interrupted.delete(m.id)) rec.status = "interrupted";
    this.emit("run", rec);
  }

  /** X1: the language entry for `mode` in this worker, made pending if there
   * is none (synchronously: a storm of triggers finds it); null for Python,
   * which loads nothing.  `fresh`: whether it was just made. */
  modeEntry(mode) {
    if (mode !== "sage" && mode !== "magma" && mode !== "matlab" && mode !== "r") return null;
    let e = this.modeState.get(mode);
    const fresh = !e || e.gen !== this.generation;
    if (fresh) this.modeState.set(mode, (e = { gen: this.generation, token: ++this.modeToken, state: "pending" }));
    return { e, fresh };
  }
  /** Settle request id's language entry: ready, or gone (the next trigger tries again), if it is still that entry. */
  settleMode(id, ready) {
    const c = this.modeClaims.get(id);
    if (!c) return;
    this.modeClaims.delete(id);
    if (this.modeState.get(c.mode) !== c.e) return;
    if (ready) c.e.state = "ready";
    else this.modeState.delete(c.mode);
  }
  claim(id, mode) {
    const r = this.modeEntry(mode);
    if (r) this.modeClaims.set(id, { mode, e: r.e });
  }
  /** X1: load `mode`'s environment now, for a user's action (selecting the
   * mode, pointing at or typing in a code cell): at most one warm-up while
   * its entry is pending or ready; resolves to the worker's answer, or null
   * if nothing was sent. */
  warm(mode) {
    if (!this.worker) return Promise.resolve(null);
    // (a worker whose start failed is replaced first, so the entry is the new
    // interpreter's, the correctness review's X1-CODE-START)
    this.retryStart();
    const r = this.modeEntry(mode);
    if (!r || !r.fresh) return Promise.resolve(null);
    return this.ask({ warm: true }, mode, { warmed: null, restarted: true }, r.e);
  }

  /** After a Magma run: import what its first elliptic curve or number field would wait for (src/notebook-session.ts
   * READ_AHEAD), a step a request, each only when nothing is in flight and nothing has ended for `ms`. Never before the
   * first run, whose wait it would add to; a Stop ends it until the next Magma run. */
  readAhead(ms = Number(globalThis.__sbAheadMs) || AHEAD_MS) {
    this.stopAhead();
    const gen = this.generation;
    if (this.aheadOver === gen) return;
    this.aheadOn = true;
    const timer = this.aheadTimer = setTimeout(async () => {
      if (gen !== this.generation) return;
      if (!this.worker || !aheadFits()) return this.stopAhead();
      if (this.pending.size) return this.readAhead();
      const got = this.aheadGot;
      this.aheadGot = false;
      const r = await this.ask({ warm: true, ahead: true, ...(got ? { got } : {}) }, "magma", {});
      if (gen !== this.generation || r.interrupted || !this.aheadOn) return;
      this.aheadGot = !!r.need;
      if (!(r.ahead > 0)) {
        this.stopAhead();
        this.aheadOver = gen;
      } else if (timer === this.aheadTimer) this.readAhead(this.pending.size ? undefined : Math.min(ms, AHEAD_STEP_MS));
      // (else something ended meanwhile, and its wait holds)
    }, ms);
  }
  stopAhead() {
    clearTimeout(this.aheadTimer);
    this.aheadOn = false;
  }

  /** Ask the interpreter a question ({complete: text}, {check: source} or {warm: true}); resolves to its reply, or `fallback` if it restarts. */
  ask(msg, mode, fallback, entry0 = null) {
    return new Promise((resolve) => {
      // (a question about code in a language this interpreter doesn't run has no answer here)
      if (!this.worker || this.worker.dead || ((msg.complete !== undefined || msg.check !== undefined) && WorkerKernel.cantRun(mode))) return resolve(fallback);
      this.retryStart();
      const id = this.nextId++;
      const entry = { reply: resolve, stopped: () => resolve(fallback), ahead: !!msg.ahead };
      this.pending.set(id, entry);
      if (entry0) this.modeClaims.set(id, { mode, e: entry0 });
      else if (msg.complete !== undefined || msg.check !== undefined) this.claim(id, mode);
      this.whenStarted(id, entry, () => this.worker.postMessage({ id, sage: mode === "sage", magma: mode === "magma", matlab: mode === "matlab", r: mode === "r", ...msg }));
    });
  }

  /** Rerun an @interact's function with new values (opts.clock: TimeTravel replay; opts.unkept: its controls whose
   *  values the journal never keeps in full, {name: "password" | "upload"}). */
  interact(iid, values, sink, opts = {}) {
    if (!this.worker || this.worker.dead) return sink.stopped?.("\nThe interpreter was stopped.\n");
    this.retryStart();
    const id = this.nextId++;
    this.pending.set(id, sink);
    // (a copy: the journal's document freezes what it is given, and the notebook keeps changing its own values
    // object.  A password is journaled as "" (William, Dec 12 2026: "we definitely should not save passwords in the
    // history"), an uploaded file without its bytes (up to 10 MB, again with each run of its group): named in
    // `unkept`, so a replay says it can differ)
    const kept = JSON.parse(JSON.stringify(values ?? {}));
    const unkept = Object.create(null); // (a control may be named __proto__)
    for (const [n, kind] of Object.entries(opts.unkept && typeof opts.unkept === "object" ? opts.unkept : {})) {
      if (!(n in kept)) continue;
      if (kind === "password" && kept[n] !== "") { kept[n] = ""; unkept[n] = kind; }
      else if (kind === "upload" && Array.isArray(kept[n]) && kept[n].some((f) => f?.content)) {
        kept[n] = kept[n].map((f) => (f && typeof f === "object" ? { ...f, content: "" } : f));
        unkept[n] = kind;
      }
    }
    this.track(id, { kind: "interact", iid, values: kept, ...(Object.keys(unkept).length ? { unkept } : {}), ...(opts.figures ? { figures: opts.figures } : {}) });
    this.whenStarted(id, sink, () => this.worker.postMessage({ id, interact: iid, values, ...(opts.clock ? { clock: opts.clock } : {}), ...(opts.figures ? { figures: opts.figures } : {}) }));
  }

  /**
   * A board question's check, or a computed hint (src/notebook-session.ts
   * `evaluate`): `code` run seeing the board's names, with `answer` bound;
   * resolves to its verdict ({ok, value | error, timedOut?}).  Within `ms` of
   * its start (else interrupted: out of time), and all of it, its wait to be
   * taken up too, by `by` (an absolute Date.now deadline) if given, else
   * that wait within 30 s.  Not a run of the notebook's: not in the journal.
   */
  evaluate(code, answer, mode, ms, by) {
    return new Promise((resolve) => {
      if (!this.worker || this.worker.dead) return resolve({ ok: false, error: "the interpreter is not running" });
      this.retryStart();
      const id = this.nextId++;
      let timer = null, over = false, waiting = null;
      const finish = (r) => { clearTimeout(timer); clearTimeout(waiting); resolve(r); };
      const nothing = () => {};
      const entry = {
        // (its deadline from when it starts: not while the board's own code still runs before it)
        start: () => {
          clearTimeout(waiting);
          // (within `ms` of its start, and by `by` if given)
          const left = by === undefined ? ms : Math.min(ms, by - Date.now());
          if (ms > 0 && !timer) timer = setTimeout(() => { over = true; this.interrupt(); }, Math.max(0, left));
        },
        out: nothing, display: nothing, interact: nothing, clear: nothing,
        done: (_ms, x) => {
          if (over) return finish({ ok: false, error: `it ran out of time (${ms} ms)`, timedOut: true });
          try { finish(x?.evaluated ? JSON.parse(x.evaluated) : { ok: false, error: "it could not run" }); } catch { finish({ ok: false, error: "it could not run" }); }
        },
        stopped: () => finish(over ? { ok: false, error: `it ran out of time (${ms} ms)`, timedOut: true } : { ok: false, error: "the interpreter stopped" }),
      };
      this.pending.set(id, entry);
      this.whenStarted(id, entry, () => this.worker.postMessage({ id, code: "", evaluate: { code, answer }, sage: mode === "sage", magma: mode === "magma", matlab: mode === "matlab", r: mode === "r" }));
      // (an interpreter that never takes it up: given up after evaluateStartMs,
      // or at `by`, an absolute deadline (Date.now) for the whole of it, the
      // caller's remaining allowance, HARD-729-1)
      const pickup = by === undefined ? evaluateStartMs() : Math.max(0, by - Date.now());
      waiting = setTimeout(() => { this.pending.delete(id); finish({ ok: false, error: "the interpreter did not take it up" }); }, pickup);
    });
  }

  /** Send the worker anything else (files). */
  post(msg) { this.worker?.postMessage(msg); }
  /** What this document may change ({epoch, state, trees}: confinement phase 2, web/worker.ts): the new epoch stored
   * FIRST (a plain worker's word here, a runner's in its frame), then the policy posted, so a run in flight refuses at
   * its next change; the worker adopts the policy when its next run begins. */
  setPolicy(p) {
    if (this.epochWord) Atomics.store(this.epochWord, 0, p.epoch);
    this.post({ fsWrite: p });
  }
  /** The answer to a worker's {fsAsk, buffer} (web/worker.ts: a change it waits on): `policy` ({epoch, state, trees})
   * allows it, null doesn't. A plain worker's buffer is here: the epoch stored in this page's word FIRST, then the
   * answer written, and only for the current worker; a runner's or the engine's buffer is with its holder, which does
   * the same on {runnerAsk} (web/runner/index.html, app/engine/serve.mjs). Answered once per request. `declined`, where it
   * is the person who said no: why nothing after this run is run (endRuns), before its code goes on, caught or not. */
  answerAsk(m, w, policy, declined = null) {
    const key = m?.fsAsk?.key, e = typeof key === "string" ? this.asks.get(key) : undefined;
    if (!e || e.m !== m || e.w !== w) return;
    const live = this.askLive(m);
    this.asks.delete(key);
    if (live && !policy) this.fileRefused(m.fsAsk.path);
    if (live && !policy && declined !== null) this.endRuns(declined);
    this.answerRaw(m, w, live ? policy : null);
  }
  /** Whether `m`, an {fsAsk} this kernel admitted, is still a request of the run in flight in the current worker: not
   * answered, not retired, its run neither stopped nor over, the same interpreter. The page asks it when the request
   * arrives and again before it grants or widens anything for it. */
  askLive(m) {
    const key = m?.fsAsk?.key, e = typeof key === "string" ? this.asks.get(key) : undefined;
    return !!e && e.m === m && e.w === this.worker && e.gen === this.generation && e.id > this.stoppedThrough && !!this.pending.get(e.id) && !this.pending.get(e.id).reply;
  }
  // (an {fsAsk} arriving: its fields checked and bounded, then admitted only as the one open request of the run in
  // flight in the current worker, one no Stop reached and with a key never seen; anything else, and one the page
  // doesn't take, answered no at once)
  takeAsk(m, w) {
    const a = m.fsAsk;
    const valid = !!a && typeof a === "object" && typeof a.key === "string" && a.key.length >= 1 && a.key.length <= 64 && Number.isInteger(a.id) && a.id >= 1
      && typeof a.path === "string" && a.path.length <= 4096 && (a.what === undefined || (typeof a.what === "string" && a.what.length <= 32))
      && Number.isInteger(a.epoch) && a.epoch >= 1 && a.epoch <= 2 ** 31 - 2;
    const fresh = valid && w === this.worker && !this.askKeys.has(a.key) && this.askKeys.size < 1 << 20;
    if (fresh) this.askKeys.add(a.key);
    const p = fresh ? this.pending.get(a.id) : undefined;
    if (!p || p.reply || a.id <= this.stoppedThrough || this.asks.size) return this.answerRaw(m, w, null);
    this.asks.set(a.key, { m, id: a.id, w, gen: this.generation });
    if (!this.onMessage?.(m, w)) this.retireAsks((e) => e.m === m);
  }
  // (requests waiting, those `which` picks or all: retired, answered no; the page's prompt for one closes)
  retireAsks(which = () => true) {
    for (const [key, e] of [...this.asks]) {
      if (!which(e)) continue;
      this.asks.delete(key);
      this.answerRaw(e.m, e.w, null);
      this.emit("ask-retired", key);
    }
  }
  fileRefused(path) { this.refusedFiles = [...this.refusedFiles.slice(-63), path]; }
  answerRaw(m, w, policy) {
    const key = m?.fsAsk?.key;
    if (typeof key !== "string") { if (typeof SharedArrayBuffer === "function" && m?.buffer instanceof SharedArrayBuffer) answerInput(m.buffer, () => {})(null); return; }
    const answer = policy ? JSON.stringify({ key, policy }) : null;
    if (typeof SharedArrayBuffer === "function" && m.buffer instanceof SharedArrayBuffer) {
      const allow = !!answer && w === this.worker && !!this.epochWord;
      if (allow) Atomics.store(this.epochWord, 0, policy.epoch);
      answerInput(m.buffer, () => {})(allow ? answer : null);
    } else w?.postMessage({ runnerAsk: key, epoch: policy ? policy.epoch : null, answer });
  }
  /** Whether a run in flight sees a new epoch at once (a word shared with this page, or with the runner's frame); false
   * without SharedArrayBuffer, where only ending the interpreter stops a run's changes at once. */
  get sharesEpoch() { return !!this.epochShared; }

  /** Whether a Stop ends this interpreter and starts another, its variables gone (no shared memory to interrupt it by);
   * known once it is ready. */
  get stopRestarts() { return !!this.ready && !this.interruptFlag && !this.worker?.interrupt; }

  // Interrupt what is running: KeyboardInterrupt in the worker (Python loops
  // and the Rust engines check a flag shared with this page), keeping every
  // variable; queued runs are skipped.  Where that is impossible (no
  // SharedArrayBuffer), or if the program does not stop within 2 s (a loop
  // that never checks), restart the interpreter.
  interrupt(message = STOPPED) {
    // (every Stop, whichever route reached it (the page's, a cell's, the keyboard's, an agent's): told first, so what was
    // asked of the person for this run (confinement phase 2's prompt) closes with it)
    this.emit("interrupt");
    // (a question shown before the Stop is over, answered or not: what the
    // program asks after catching the KeyboardInterrupt is a new one)
    this.retireInputs();
    // (live data asked for before the Stop: aborted, never answered)
    this.live.abort();
    // (a change asked about by a run the Stop reaches, now or arriving later: answered no)
    this.stoppedThrough = Math.max(this.stoppedThrough, this.nextId - 1);
    this.retireAsks();
    if ((!this.interruptFlag && !this.worker.interrupt) || this.pending.size === 0) return this.restart(message);
    // (a step read ahead is over for the page now: its download may outlast the 2 s below, and nobody waits for it)
    this.stopAhead();
    for (const [id, p] of this.pending) if (p.ahead) { this.pending.delete(id); p.reply({ interrupted: true }); }
    const waiting = [...this.pending.keys()];
    for (const id of waiting) if (this.runs.has(id)) this.interrupted.add(id); // (the journal: not exactly replayable)
    if (this.interruptFlag) {
      Atomics.store(this.interruptFlag, 1, this.nextId - 1);
      // (bit 0 of a word of bits, src/runtime/interrupt.ts: or'd, so a frame
      // request, a soft stop or an armed allowance stays; the notify wakes a
      // time.sleep)
      Atomics.or(this.interruptFlag, 0, 1);
      Atomics.notify(this.interruptFlag, 0);
    } else this.worker.interrupt(this.nextId - 1);
    // (the runs waiting behind the one under way: skipped here and at once, each as the interpreter would answer it, so
    // that however many there are, the 2 s below are the running one's alone)
    if (this.pending.has(this.sentRun)) for (const entry of this.dropUnsent()) entry.skipped ? entry.skipped() : entry.stopped("");
    const gen = this.generation;
    setTimeout(() => {
      if (this.generation === gen && waiting.some((id) => this.pending.has(id))) this.restart(message);
    }, 2000);
  }

  // input() questions still shown, of run `id` or all, closed unanswered
  retireInputs(id) {
    for (const [reply, rid] of this.inputs) {
      if (id !== undefined && rid !== id) continue;
      this.inputs.delete(reply);
      reply.retire();
    }
  }

  /** Forget or sign-out (the key broker): every live-data call in flight is aborted, none answered. */
  forgetLiveData() {
    this.live.abort();
  }

  /** A fresh interpreter; what was running or queued is told `message`. */
  restart(message = "\nInterpreter restarted.\n") {
    this.live.abort();
    this.worker?.terminate();
    this.retireInputs();
    this.retireAsks();
    this.askKeys.clear();
    const pending = [...this.pending.values()];
    this.pending.clear();
    this.runs.clear();
    this.interrupted.clear();
    for (const p of pending) p.stopped(message);
    this.start();
    this.emit("restart");
  }

  /** Stop for good: what was running or queued is told `message`. */
  close(message = "\nThe interpreter was stopped.\n") {
    clearInterval(this.flushTimer);
    clearTimeout(this.startTimer);
    this.live.abort();
    this.worker?.terminate();
    this.worker = null;
    // (nothing is ready any more, and what was asked for before this doesn't begin in another started after it)
    this.ready = false;
    this.unready = message.trim();
    this.countRefusal(message);
    this.retireInputs();
    this.retireAsks();
    this.askKeys.clear();
    pkgPins.delete(this.uid);
    const pending = [...this.pending.values()];
    this.pending.clear();
    this.runs.clear();
    this.interrupted.clear();
    this.emit("unready", this.unready);
    for (const p of pending) (p.stopped ?? p.reply)?.(message);
  }
}
