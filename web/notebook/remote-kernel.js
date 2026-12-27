// Only the older fleet page (/agents/fleet/) still uses this; it goes with that page once the new hosts are on in production, so build nothing on it.
// A notebook kernel on CoCalc's compute gateway (remote-client.js): the
// notebook's Kernel interface (web/notebook/types.ts), with the code running
// in a Python kernel of the person's own invisible CoCalc compute project
// (later, on a GPU pod).  Parsing and the reactive engine stay in the page.
//
// One request at a time: the page's own queue is the only queue (the
// gateway keeps none, and refuses a run while the kernel is busy), and each
// request ends in exactly one terminal: done(ms, {error}), stopped(message)
// or skipped().  Nothing is ever resubmitted automatically, except the one
// identical resend of a run whose answer was lost (the gateway admits a
// request at most once, by its id and digest).
//
// Lifecycle.  The kernel's state is one immutable record, `lc` (binding,
// epoch, generation, incarnation, phase), replaced as a whole on every
// change.  Every asynchronous step captures the record it started under and,
// after each await, does nothing unless it is still current: a late answer
// for an old binding, generation or epoch never changes, stops or replaces
// what came after it.  Lifecycle operations (bind, restart, takeover,
// replacement) run one at a time, and no run starts while one is pending.
// When the binding or generation changes, or the kernel closes or moves to
// another tab, the running request is told why and released at once, and
// everything it was waiting for is aborted, so a reply that never comes can't
// hold the queue.
//
//   const kernel = new RemoteKernel({ client, notebook: fid, path, kernel: "python3" });
//   kernel.on("status", (text) => ...);
//   await kernel.start();
//
// The wire shapes (the gateway implements the same):
//   POST /bindings {notebook, kernel, path, client} -> {binding, epoch, incarnation, state}
//   POST /bindings/{b}/runs {request, epoch, generation, incarnation, kind: "run", payload} -> {request, state}
//     refused: 409 busy | epoch | fencing | conflict; 410 quarantined; 429/503 with Retry-After
//   GET  /bindings/{b}/runs/{request}/events?after=<seq> -> a text/event-stream of
//     {seq, type: "start" | "stream" | "display" | "clear" | "terminal", ...}, seq = 1, 2, 3, ...
//   GET  /bindings/{b}/runs/{request} -> {request, state, outcome?}; a 404 is not proof that the
//     request was never admitted (nothing promises a late copy can't still be), so the page never reads it as such
//   POST /bindings/{b}/interrupt | /restart {epoch, op_id} -> {outcome: {status: "done", incarnation} | {status: "refused", reason}}
//   POST /bindings/{b}/complete {epoch, op_id, code, cursor_pos} -> {matches, prefix}
//   POST /bindings/{b}/takeover {client} -> {state: "fencing" | "quarantined"} or
//     {state: "ready", epoch, applied_before_takeover: [{op_id, kind}], in_flight: [{op_id, kind}], incarnation}
//     (when ready, both lists are required, every entry with string op_id and kind; incarnation is
//     required whenever a restart or delete was applied; anything less is not evidence of anything)
// A terminal's outcome is {status, reason?, detail?, ms?, ename?, incarnation?}.
//
// Approval (web/notebook/remote-gate.js):
// a run given `opts.gate` is checked when it is dispatched, and admitted by
// a guard the client calls synchronously right before the fetch that sends
// it (after the token and the proof are ready), so nothing can change
// between its last check and its send.  Until it is admitted, anything that
// ends it is "not run" (skipped with {notRun}), never a stopped run.  With
// `requireGate`, code is never sent without a gate, and an empty-code request
// (forgetting names) only with its `forgetGuard`.

import { GatewayError, StreamError, NotSentError, AmbiguousError } from "./remote-client.js";
import { newWaveState, waveDecide, waveRecord, waveRunResult, waveStop, sameDecision, waveEnvelopeInvalid } from "../../src/wave-policy.ts";

const ENVELOPE_MIME = "application/vnd.sagebrush.envelope.v1+json";
// (a stream event's kind, as the gateway says it: the run's error ({exception: {ename, evalue}}) or its value
//  ({result: true}), with its mark, for the sink to keep as Jupyter's error or execute_result, as a local kernel's
//  (worker-kernel.js); checked here too, as the gateway is another machine's: anything else, the text unmarked)
// (the first n code points of s, as Python's s[:n]: never half of a surrogate pair)
const clipPoints = (s, n) => {
  if (s.length <= n) return s;
  let i = 0;
  for (let k = 0; k < n && i < s.length; k++) i += s.codePointAt(i) > 0xffff ? 2 : 1;
  return s.slice(0, i);
};
function streamKind(ev) {
  const mark = Number.isSafeInteger(ev.mark) && ev.mark > 0 ? ev.mark : undefined;
  const x = ev.exception;
  if (x && typeof x === "object" && typeof x.ename === "string" && typeof x.evalue === "string") return { exception: { ename: clipPoints(x.ename, 64), evalue: clipPoints(x.evalue, 4096) }, mark };
  if (ev.result === true) return { result: true, mark };
  return undefined;
}
const clip = (s, n = 300) => String(s ?? "").slice(0, n);
const ID_RE = /^[A-Za-z0-9._~-]{1,128}$/;
const isInt = (n) => Number.isInteger(n) && n >= 0;
// (an applied control op, or a run still executing: {op_id, kind}, both strings)
const isOpEntry = (a) => !!a && typeof a === "object" && !Array.isArray(a) && typeof a.op_id === "string" && typeof a.kind === "string";
// A takeover's answer, complete: a known state; when ready, its epoch and
// both lists, every entry well formed, and the new incarnation whenever a
// restart or delete is among the applied ops.  Missing evidence is never
// read as an empty list.
function validTakeover(r) {
  if (!r || !["ready", "fencing", "quarantined"].includes(r.state)) return false;
  if (r.state !== "ready") return true;
  if (!isInt(r.epoch)) return false;
  if (!Array.isArray(r.applied_before_takeover) || !r.applied_before_takeover.every(isOpEntry)) return false;
  if (!Array.isArray(r.in_flight) || !r.in_flight.every(isOpEntry)) return false;
  if (r.applied_before_takeover.some((a) => a.kind === "restart" || a.kind === "delete") && !isInt(r.incarnation)) return false;
  // (continuity, when the gateway sends it: the epoch it was asked from and whether this client was its sole owner since)
  if (r.continuity !== undefined && !(r.continuity && typeof r.continuity === "object" && isInt(r.continuity.from_epoch) && typeof r.continuity.sole === "boolean")) return false;
  return true;
}

/**
 * The loss recovery's bounds (plan r8 F3/F4): a run's record asked at most 3 times, 10 s each, 500 then 1000 ms
 * apart (31.5 s at most); a fence's takeover POSTs 15 s each, one transaction of 100 s for all of them.
 */
export const RECOVERY = Object.freeze({ submitPostMs: 10_000, reconcileGetMs: 10_000, reconcileWaits: Object.freeze([500, 1000]), fencePostMs: 15_000, fenceTotalMs: 100_000 });
// (F3's window, from the first attempt's lost answer: the resend and the record GETs all end inside it, 31.5 s)
const RECONCILE_WINDOW_MS = RECOVERY.reconcileWaits.reduce((a, b) => a + b, 0) + (RECOVERY.reconcileWaits.length + 1) * RECOVERY.reconcileGetMs;

// (the page's timers, which don't keep a process alive; tests inject a clock)
const REAL_TIMERS = Object.freeze({
  setTimeout: (f, ms) => { const t = setTimeout(f, ms); t?.unref?.(); return t; },
  clearTimeout: (t) => clearTimeout(t),
  now: () => Date.now(),
});
// (a signal aborted when any of `signals` is; its listeners removed by the returned off())
function anySignal(signals) {
  const ctl = new AbortController();
  const offs = [];
  for (const s of signals) {
    if (s.aborted) { ctl.abort(); break; }
    const f = () => ctl.abort();
    s.addEventListener("abort", f, { once: true });
    offs.push(() => s.removeEventListener("abort", f));
  }
  return { signal: ctl.signal, off: () => offs.splice(0).forEach((f) => f()) };
}

/** What the page says when a request ends without running, or is stopped (the plan's §9.4 notes). */
export const NOTES = {
  busy: "\nNot run: the kernel is busy with another tab's run.\n",
  moved: "\nNot run: this notebook's kernel moved to another tab.\n",
  inFlight: "\nNot run: a run from the previous tab is still executing; stop it or wait, then run again.\n",
  deadline: "\nNot run: access expired before it started.\n",
  sendRefused: "\nNot run: the kernel didn't accept it.\n",
  notHanded: "\nNot run: it couldn't be handed to the kernel. Run it again.\n",
  noProcess: "\nNot run: the kernel wasn't running.\n",
  beforeCode: "\nNot run: interrupted before your code ran.\n",
  stoppedRestart: "\nStopped: the kernel was restarted.\n",
  restartedBeforeRun: "\nNot run: the remote kernel restarted before your code ran; variables are gone. Run it again.\n",
  kernelReplaced: "\nStopped: this notebook's kernel was replaced; variables are gone.\n",
  unknown: "\nThe connection to the remote kernel was lost; whether this ran is unknown.\n",
  unreachable: "\nNot run: the remote kernel could not be reached.\n",
  restarted: "\nInterpreter restarted.\n",
  closed: "\nThe remote kernel was disconnected.\n",
  tooLarge: "(an output message was over the size limit, so it was not shown; the rest of this run's output is not shown either)\n",
  changed: "\nNot run: it changed since it was checked.\n",
  checkFailed: "\nNot run: it couldn't be checked.\n",
  noGate: "\nNot run: a remote run must be approved first.\n",
  notReady: "\nNot run: the remote kernel isn't ready.\n",
  stoppedBeforeStart: "\nStopped before it ran.\n",
  // (a shared session, design/shared-kernel-session.md §5: who drives is the session's, and a page never takes over by
  // itself)
  notDriver: (who) => `\nNot run: ${who} is driving this kernel. Take over to run.\n`,
  barrier: "\nNot run: the run that was interrupted when the driver changed is still ending. Run it again in a moment.\n",
  stale: "\nNot run: the driver changed while it was being sent.\n",
};

/** How a shared session's actor is named to the person: their own pages are "you", an agent by its id. */
export function actorName(actor, self) {
  if (!actor) return "nobody";
  if (actor === "person") return self?.actor === "person" ? "your other tab" : "the person";
  return /^agent:/.test(actor) ? `agent ${actor.slice(6)}` : String(actor);
}
const isActorRef = (x) => !!x && typeof x === "object" && typeof x.actor === "string" && x.actor.length > 0 && Number.isSafeInteger(x.page) && x.page > 0;
const isDriver = (x) => x === null || (isActorRef(x) && Number.isSafeInteger(x.epoch));
const sameRef = (a, b) => !!a && !!b && a.actor === b.actor && a.page === b.page;

// (a refusal's reason -> its note: the gateway's no-effect terminals, [G] §6.2.3)
const REFUSED = {
  deadline: NOTES.deadline,
  "send-refused": NOTES.sendRefused,
  "crash-before-handoff": NOTES.notHanded,
  "reset-before-handoff": NOTES.notHanded,
  "restart-before-handoff": NOTES.notHanded,
  cancelled: NOTES.notHanded,
  "stale-generation": NOTES.notHanded,
  "stale-incarnation": NOTES.notHanded,
  "no-prep": NOTES.notHanded,
  "no-process": NOTES.noProcess,
  "interrupted before your code ran": NOTES.beforeCode,
  busy: NOTES.busy,
};

/** The note for an outcome that is not a completed run: a string, or null for ok/error. */
export function outcomeNote(o) {
  switch (o?.status) {
    case "ok":
    case "error":
      return null;
    case "refused":
      return REFUSED[o.reason] ?? `\nNot run: the gateway refused it (${clip(o.reason, 80) || "no reason given"}).\n`;
    case "stopped":
      return /restart/.test(o.reason ?? "") ? NOTES.stoppedRestart : NOTES.beforeCode;
    case "setup-failed":
      return `\nNot run: the remote kernel's setup failed${o.detail || o.reason ? ` (${clip(o.detail || o.reason)})` : ""}.\n`;
    case "restarted-before-run":
      return NOTES.restartedBeforeRun;
    default:
      return NOTES.unknown;
  }
}

// A sink that takes exactly one terminal (done, stopped or skipped); output
// after it is ignored, so a late event can never write into a finished cell.
function once(sink) {
  let ended = false;
  const live = (f) => (...a) => { if (!ended) return f?.(...a); };
  const end = (f) => (...a) => { if (ended) return; ended = true; return f?.(...a); };
  return {
    get ended() { return ended; },
    start: live(sink.start?.bind(sink)),
    out: live(sink.out.bind(sink)),
    display: live(sink.display.bind(sink)),
    interact: live(sink.interact?.bind(sink)),
    clear: live(sink.clear.bind(sink)),
    done: end(sink.done.bind(sink)),
    stopped: end(sink.stopped.bind(sink)),
    skipped: end(sink.skipped ? sink.skipped.bind(sink) : () => sink.stopped("")),
  };
}

// The run payload of a checked spec (remote-approval.ts RunSpec): exactly its bytes.
export function payloadOf(spec) {
  const op = spec.options;
  return {
    code: spec.source,
    mode: spec.mode,
    cell: spec.id,
    ...(op.forget?.length ? { forget: [...op.forget] } : {}),
    ...(op.mangle ? { mangle: op.mangle } : {}),
    ...(op.seed ? { seed: op.seed } : {}),
    ...(op.scoped && Object.keys(op.scoped).length ? { scoped: { ...op.scoped } } : {}),
  };
}
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

export class RemoteKernel {
  /**
   * @param {object} o
   * @param {import("./remote-client.js").RemoteClient} o.client
   * @param {string} o.notebook the notebook's stable file id
   * @param {string} [o.path] its path (for the binding's name only)
   * @param {string} [o.kernel] the kernel spec (default python3)
   * @param {string} [o.clientId] this page's id in request ids (default: random)
   * @param {(ms: number) => Promise<void>} [o.sleep] (tests: a faster clock)
   * @param {{setTimeout, clearTimeout, now}} [o.timers] the loss recovery's clock (tests: a virtual one)
   */
  constructor({ client, notebook, path = "", kernel = "python3", clientId, sleep, requireGate = false, timers, shared = false }) {
    this.client = client;
    this.notebook = notebook;
    this.path = path;
    this.kernelName = kernel;
    this.clientId = clientId ?? Math.random().toString(36).slice(2, 10);
    this.sleep = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.timers = timers ?? REAL_TIMERS;
    this.clocked = !!timers; // (a recovery's waits on the injected clock; else on `sleep`, as before)
    this.requireGate = !!requireGate;
    // phase: "idle" (no binding), "ready", "moved" (another tab took it), "closed"
    // (own: the page's lineage, changed by every transition but a fence the gateway attests as continuous: plan r8 F1)
    this.lc = Object.freeze({ serial: 0, binding: null, epoch: null, own: 0, generation: 0, incarnation: null, phase: "idle" });
    // aborted whenever the binding, generation or phase changes: everything begun under the old one
    this.abortCtl = new AbortController();
    this.lifeChain = Promise.resolve();
    this.lifeOps = 0;
    this.fenceTx = null; // the loss recovery's fence transaction while needsFence holds (plan r8 F2/F4)
    this.recoveryEndedAt = null; // when the last one ended unproved (its deadline), until a fence succeeds
    this.fenceWanted = false;
    this.queue = []; // {code, opts, sink, generation (null: asked before its binding existed)}
    this.current = null; // the job being run: {..., lc, request}
    this.nextN = 1;
    this.nextOp = 1;
    this.recoveredAt = null; // the incarnation an observed restart was last recovered from (one recovery each)
    this.listeners = { status: [], restart: [], ready: [], loading: [], lifecycle: [], driver: [], watch: [] };
    // (a shared session in --pages mode: this page's own attachment, the session's driver and barrier, the watch's
    // cursor; set by bind and kept by the watch)
    this.shared = !!shared;
    this.session = { self: null, driver: null, barrier: null, seq: 0 };
    this.watchCtl = null;
    this.targetSink = () => null;
    // (what a run asked of this kernel while it is not ready is told: its own note when the page set one, e.g.
    // a preview whose connect failed; NOTES.notReady otherwise)
    this.notReadyNote = null;
  }

  // After an unknown outcome: take the binding over (fence) before more work.  Setting it opens the fence
  // transaction (one id, the epoch held, one RECOVERY.fenceTotalMs deadline) that every job taken while it lasts
  // joins; clearing it closes the transaction.
  get needsFence() { return this.fenceWanted; }
  set needsFence(v) {
    // (a shared session never fences: a fence ends in a takeover, and a page takes over only on the person's click, §5;
    // an unknown outcome there is said, and the watch tells the session's state)
    if (this.shared) { this.fenceWanted = false; return; }
    this.fenceWanted = !!v;
    if (!v) this.recoveryEndedAt = null;
    // (no transaction for a kernel that is gone: moved to another tab, or closed)
    if (v && !this.fenceTx && !this.moved && !this.closed) this.openFence();
    if (!v && this.fenceTx) this.closeFence(this.fenceTx);
  }
  openFence() {
    const tx = { id: `f.${this.clientId}.${Math.random().toString(36).slice(2, 10)}`, from: this.lc.epoch, ctl: new AbortController(), closed: false, deadline: this.timers.now() + RECOVERY.fenceTotalMs, timer: null };
    tx.timer = this.timers.setTimeout(() => this.expireFence(tx), RECOVERY.fenceTotalMs);
    this.fenceTx = tx;
    return tx;
  }
  closeFence(tx) {
    tx.closed = true;
    this.timers.clearTimeout(tx.timer);
    if (this.fenceTx === tx) this.fenceTx = null;
  }
  // The transaction's deadline, unproved: it is closed and the queue detached first, then every job queued, or
  // waiting for this fence, is refused together; the fence is still wanted (a later Run opens a new transaction).
  expireFence(tx) {
    if (tx.closed) return;
    this.closeFence(tx);
    this.recoveryEndedAt = tx.deadline;
    const queued = this.queue.splice(0);
    tx.ctl.abort();
    this.emit("status", "error: the remote kernel could not be reached");
    for (const j of queued) this.notSent(j, NOTES.unreachable);
  }
  // A fence backoff: ended early by the transaction's end or by a lifecycle change, so no timer outlives either.
  async fenceWait(ms, tx) {
    const sig = anySignal([this.abortCtl.signal, tx.ctl.signal]);
    try {
      await this.wait(ms, sig.signal);
    } finally {
      sig.off();
    }
  }
  // A wait that `signal` ends early (resolving); on the injected clock when there is one.
  wait(ms, signal) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      let t = null;
      const done = () => { signal?.removeEventListener?.("abort", done); if (t !== null) this.timers.clearTimeout(t); resolve(); };
      signal?.addEventListener?.("abort", done, { once: true });
      if (this.clocked) t = this.timers.setTimeout(done, ms);
      else this.sleep(ms).then(done);
    });
  }

  get generation() { return this.lc.generation; }
  get binding() { return this.lc.binding; }
  get epoch() { return this.lc.epoch; }
  get incarnation() { return this.lc.incarnation; }
  get ready() { return this.lc.phase === "ready"; }
  get moved() { return this.lc.phase === "moved"; }
  get closed() { return this.lc.phase === "closed"; }
  /** A remote kernel: the notebook runs it only through a gate (remote-gate.js) and only in the reactive notebook. */
  get remote() { return true; }

  on(event, f) { (this.listeners[event] ??= []).push(f); return () => { this.listeners[event] = this.listeners[event].filter((g) => g !== f); }; }
  emit(event, ...args) { for (const f of this.listeners[event] ?? []) f(...args); }

  // A new lifecycle record.  If the binding, generation or phase changed:
  // everything begun under the old one is aborted, and the running request
  // is told `note` and released now (its late answers are stale).
  setLc(patch, note, { preserve = false } = {}) {
    const old = this.lc;
    // (the lineage follows the binding and its epoch, where approvals always started over; a fence whose continuity
    // the gateway attested changes the wire epoch only, and the lineage stays)
    const moved = ["binding", "epoch"].some((k) => k in patch && patch[k] !== old[k]);
    const own = moved && !preserve ? old.own + 1 : old.own;
    const lc = Object.freeze({ ...old, ...patch, own, serial: old.serial + 1 });
    this.lc = lc;
    // (a kernel that moved away or closed ends its recovery: its deadline would refuse nothing, only tell a stale status)
    if ((lc.phase === "moved" || lc.phase === "closed") && this.fenceTx) this.closeFence(this.fenceTx);
    // (synchronously, before anything else: approvals and records follow the kernel)
    this.emit("lifecycle", old, lc);
    if (lc.binding !== old.binding || lc.generation !== old.generation || lc.phase !== old.phase) {
      this.abortCtl.abort();
      this.abortCtl = new AbortController();
      const j = this.current;
      this.current = null;
      if (j) this.notSent(j, note ?? NOTES.restarted);
    }
    return lc;
  }

  // A job ended before it ran: a gated job not yet admitted is not run (no attempt
  // exists); anything else (ungated, or admitted) is stopped, as before.
  notSent(job, note) {
    if (job.opts.gate && !job.admitted) job.sink.skipped({ notRun: "skip", note });
    else job.sink.stopped(note);
  }

  // Lifecycle operations, one at a time; no run starts while one is pending.
  lifecycle(fn) {
    this.lifeOps++;
    const p = this.lifeChain.then(() => fn());
    this.lifeChain = p.catch(() => {});
    return p.finally(() => {
      this.lifeOps--;
      this.pump();
    });
  }

  opId() { return `op.${this.clientId}.${this.nextOp++}`; }

  /** Bind to a kernel in the compute project (a new binding): a new generation. */
  start() { return this.lifecycle(() => this.bind()); }

  async bind() {
    const lc0 = this.lc;
    if (lc0.phase === "closed" || lc0.phase === "moved") return false;
    this.emit("status", "connecting…");
    let r, err = null;
    try {
      r = await this.client.request("POST", "/bindings", { notebook: this.notebook, kernel: this.kernelName, path: this.path, client: this.clientId }, { signal: this.abortCtl.signal });
    } catch (e) {
      err = e;
    }
    if (this.lc !== lc0) return false; // (closed meanwhile: this answer is stale)
    if (!err && !(typeof r.binding === "string" && ID_RE.test(r.binding) && isInt(r.epoch) && (r.incarnation == null || isInt(r.incarnation)))) {
      err = new AmbiguousError("the gateway's answer to bind was not valid");
    }
    // (a shared session: bound as an observer, with this page's own attachment and the driver, or it isn't one)
    if (!err && this.shared && !(r.role === "observer" && isActorRef(r.self) && isDriver(r.driver ?? null))) {
      err = new AmbiguousError("the gateway's answer to bind was not a shared session's");
    }
    if (err) {
      this.emit("status", `error: the remote kernel did not start: ${clip(err?.message ?? err)}`);
      for (const j of this.queue.splice(0)) this.notSent(j, `\nThe remote kernel did not start: ${clip(err?.message ?? err)}\n`);
      return false;
    }
    this.needsFence = false;
    this.setLc({ binding: r.binding, epoch: r.epoch, incarnation: r.incarnation ?? null, generation: lc0.generation + 1, phase: "ready" }, NOTES.kernelReplaced);
    if (this.shared) {
      this.setSession({ self: { actor: r.self.actor, page: r.self.page }, driver: r.driver ?? null, barrier: null });
      this.startWatch(r.binding);
    }
    this.emit("status", "ready (remote)");
    this.emit("ready");
    return true;
  }

  /**
   * Run code; `sink` receives what happens to it (types.ts OutputSink).
   * opts: {mode, cell, forget, mangle, seed, scoped}, as for WorkerKernel;
   * `gate` (remote-gate.js) to check and admit it; `forgetGuard` for an
   * empty-code request, called right before it is sent.
   */
  execute(code, opts, sink) {
    const s = once(sink);
    const o = opts ?? {};
    // (a gated run may have any code, an empty cell's too; without a gate, only a forget's empty code with its guard)
    if (this.requireGate && !o.gate && !(code === "" && o.forgetGuard)) return s.stopped(NOTES.noGate);
    if (o.gate) {
      // (a gated run is checked against the kernel it is queued for: only a ready one)
      if (!this.ready) return s.skipped({ notRun: "skip", note: this.notReadyNote ?? NOTES.notReady });
    }
    if (this.closed) return s.stopped(NOTES.closed);
    if (this.moved) return s.stopped(NOTES.moved);
    // (no binding, and none being made: nothing would ever run it)
    if (this.lc.phase === "idle" && !this.lifeOps) return s.stopped(NOTES.unreachable);
    // (asked while no binding exists, being made: it runs on the kernel that comes next, so its
    // generation is the one current when it is sent, not the one before the binding)
    this.queue.push({ code, opts: o, sink: s, generation: this.lc.phase === "idle" ? null : this.lc.generation, askedAt: o.gate?.askedAt ?? this.timers.now() });
    this.pump();
  }

  /**
   * One wave (the waves design r3; web/notebook/remote-gate.js host.executeWave): the whole action in one request.
   * `w`: {entries: [{cell, auto, est, parents, desc, defs} and either {place, note?} (a placeholder: never sent) or
   * {code, opts, sink} (opts as for execute; the sink, the cell's)], policy, forget ({names} or null), mode}; `gate`:
   * the wave's ({check, sameRun, admitWave, stillAdmitted}).  Resolves to {refused} (checked, nothing sent), or to
   * {decisions, ran, submits, roundTrips, ms, kept?} (`kept`: it wasn't all done): each entry's decision as the gateway made it and this page replayed
   * it (src/wave-policy.ts; a difference is a protocol error: the entries not yet ended are unknown, and the
   * binding fenced).  Each sendable entry's sink gets its run's events and terminal; one that doesn't run is
   * skipped, silently (the scheduler shows why).
   */
  executeWave(w, gate) {
    return new Promise((resolve) => {
      const entries = w.entries.map((e) => (e.place ? { ...e } : { ...e, sink: once(e.sink) }));
      const sendable = entries.filter((e) => !e.place);
      let settled = false;
      const result = { decisions: entries.map(() => undefined), ran: 0, submits: 0, roundTrips: 0, ms: 0 };
      const t0 = Date.now();
      const finish = (extra = {}) => {
        if (settled) return;
        settled = true;
        result.ms = Date.now() - t0;
        resolve({ ...result, ...extra });
      };
      // (the job's own sink: what is told to the whole wave goes to every entry not yet ended)
      const fan = {
        get ended() { return settled; },
        start() {},
        out() {},
        display() {},
        interact() {},
        clear() {},
        done() { finish(); },
        stopped(note) {
          entries.forEach((e, k) => {
            if (e.place || e.sink.ended) return;
            result.decisions[k] ??= { kind: "run" };
            e.sink.stopped(note);
          });
          finish({ kept: true }); // (not done: the names it was to delete may still be there)
        },
        skipped(info) {
          for (const e of sendable) e.sink.skipped(info);
          finish(info?.note ? { refused: info.note } : { refused: "\nNot run.\n" });
        },
      };
      if (!gate) return fan.stopped(NOTES.noGate);
      if (!this.ready) return fan.skipped({ notRun: "skip", note: this.notReadyNote ?? NOTES.notReady });
      if (this.closed) return fan.stopped(NOTES.closed);
      if (this.moved) return fan.stopped(NOTES.moved);
      this.queue.push({ wave: { ...w, entries }, result, started: t0, code: null, opts: { gate }, sink: fan, generation: this.lc.generation, askedAt: gate.askedAt ?? this.timers.now() });
      this.pump();
    });
  }

  // the next queued run, once the one before it has its terminal, and no lifecycle operation is pending
  pump() {
    if (this.current || this.lifeOps || this.lc.phase !== "ready" || !this.queue.length) return;
    const job = this.queue.shift();
    this.current = job;
    // (job.settled: the whole run, its finally included, settled; tests use it)
    job.settled = this.runJob(job)
      .catch((e) => { if (this.current === job) this.notSent(job, `\nThe remote kernel failed: ${clip(e?.message ?? e)}\n`); })
      .finally(() => {
        if (this.current === job) this.current = null;
        this.pump();
      });
  }

  async runJob(job) {
    // (queued before a restart: its kernel is gone)
    if (job.generation !== null && job.generation !== this.lc.generation) return this.notSent(job, NOTES.restarted);
    if (job.generation === null) job.generation = this.lc.generation;
    // (a shared session: only the driver runs, and this page never takes over by itself (§5): it says who drives)
    if (this.shared && !this.driving) return this.notSent(job, NOTES.notDriver(actorName(this.session.driver?.actor, this.session.self)));
    if (this.needsFence && !this.shared) {
      // (asked before a loss recovery's deadline passed unproved: refused with it, never a new transaction's)
      if (this.recoveryEndedAt !== null && job.askedAt <= this.recoveryEndedAt) return this.notSent(job, NOTES.unreachable);
      const ok = await this.lifecycle(() => this.takeover(job));
      if (!ok || this.current !== job) return;
    }
    if (job.generation !== this.lc.generation) return this.notSent(job, NOTES.kernelReplaced);
    const lc = (job.lc = this.lc);
    const signal = this.abortCtl.signal;
    const request = (job.request = `rq.${this.clientId}.${lc.generation}.${this.nextN++}`);
    if (job.wave) return this.runWave(job, lc, signal, request);
    const o = job.opts;
    let payload, guard;
    if (o.gate) {
      // the check, on one snapshot (approvals, document, kernel, the cell and its ancestors)
      let v;
      try {
        v = await o.gate.check(request);
      } catch {
        return this.current === job ? this.notSent(job, NOTES.checkFailed) : undefined;
      }
      if (this.current !== job) return; // (already told why)
      if (this.lc !== lc) return this.notSent(job, NOTES.changed);
      if (!v.send) return job.sink.skipped({ notRun: "wait" in v ? "wait" : "skip", note: `\nNot run: ${"wait" in v ? v.wait : v.skip}.\n` });
      const planned = v.plan[0];
      // the bytes sent are the bytes checked: the payload is the checked spec's, and the job's own must agree
      if (!o.gate.sameRun(job.code, o, planned.run)) return this.notSent(job, NOTES.changed);
      payload = payloadOf(planned.run);
      // admitted at the first fetch, synchronously before it; a nonce retry or the identical
      // resend only if that admission still holds (never admitted again)
      guard = () => {
        if (job.admitted) return o.gate.stillAdmitted(v);
        if (!o.gate.admit(v)) return false;
        job.admitted = true;
        job.planned = planned;
        o.gate.admitted?.(planned);
        return true;
      };
    } else {
      payload = {
        code: job.code,
        mode: o.mode ?? "python",
        ...(o.cell ? { cell: String(o.cell) } : {}),
        ...(o.forget?.length ? { forget: [...o.forget] } : {}),
        ...(o.mangle && o.cell ? { mangle: String(o.cell).replace(/[^A-Za-z0-9]/g, "") } : {}),
        ...(o.seed ? { seed: o.seed } : {}),
        ...(o.scoped && Object.keys(o.scoped).length ? { scoped: { ...o.scoped } } : {}),
      };
      // (forgetting names: whatever was computed with them is invalidated right before they go)
      if (o.forgetGuard) guard = () => { o.forgetGuard(); return true; };
    }
    const body = deepFreeze({ request, epoch: lc.epoch, generation: lc.generation, incarnation: lc.incarnation, kind: "run", payload });
    if (!(await this.submit(job, body, signal, guard))) return;
    if (this.current !== job) return;
    await this.follow(job, signal);
  }

  // A wave's check, its one submit and its stream.  The check is the batch's (every sendable entry, in order, on one
  // snapshot); the bytes sent are the bytes checked, entry by entry; admission is the gate's one transition
  // (admitWave), at the first fetch, and a retry of that same send only while stillAdmitted holds.
  async runWave(job, lc, signal, request) {
    const w = job.wave, g = job.opts.gate;
    let v;
    try {
      v = await g.check(request);
    } catch {
      return this.current === job ? this.notSent(job, NOTES.checkFailed) : undefined;
    }
    if (this.current !== job) return;
    if (this.lc !== lc) return this.notSent(job, NOTES.changed);
    if (!v.send) return job.sink.skipped({ notRun: "wait" in v ? "wait" : "skip", note: `\nNot run: ${"wait" in v ? v.wait : v.skip}.\n` });
    const sendable = w.entries.filter((e) => !e.place);
    if (v.plan.length !== sendable.length || sendable.some((e, i) => !g.sameRun(e.code, e.opts ?? {}, v.plan[i].run))) return this.notSent(job, NOTES.changed);
    let i = 0;
    const entries = w.entries.map((e) => {
      const policy = { cell: e.cell, auto: e.auto, est: e.est, parents: e.parents, desc: e.desc, defs: e.defs ?? [] };
      return e.place ? { ...policy, place: e.place, ...(e.note ? { note: e.note } : {}) } : { ...policy, ...payloadOf(v.plan[i++].run) };
    });
    const body = deepFreeze({
      request, epoch: lc.epoch, generation: lc.generation, incarnation: lc.incarnation, kind: "wave",
      payload: { mode: w.mode, forget: [...(w.forget?.names ?? [])], policy: { budget: w.policy.budget, all: w.policy.all }, entries }, // (as the scheduler gave them: validated below, never coerced)
    });
    // (the whole envelope, as the gateway validates it, before anything is admitted)
    const bad = waveEnvelopeInvalid(body.payload);
    if (bad !== null) return this.notSent(job, `\nNot run: the wave was malformed (${bad}).\n`);
    await g.sending?.(body.payload); // (the audit: the bytes about to be sent)
    if (this.current !== job) return;
    if (this.lc !== lc) return this.notSent(job, NOTES.changed);
    job.st = newWaveState();
    job.next = 0;
    const guard = () => {
      job.result.submits++;
      job.result.roundTrips++;
      if (job.admitted) {
        const ok = g.stillAdmitted(v);
        g.attempt?.("resend", ok);
        return ok;
      }
      if (!g.admitWave(v)) {
        g.attempt?.("send", false);
        return false;
      }
      g.attempt?.("send", true);
      job.admitted = true;
      g.admitted?.(v);
      return true;
    };
    if (!(await this.submit(job, body, signal, guard))) return;
    if (this.current !== job) return;
    await this.follow(job, signal);
  }

  // One entry's end, in order: replayed (the same decision, from the same state), recorded, and told to its cell.
  // false: a protocol error (out of order, or another decision than the replay's).
  waveEnd(job, k, end) {
    const w = job.wave;
    if (k !== job.next || !end || typeof end.decision !== "object") return false;
    const e = w.entries[k];
    const mine = waveDecide(w.policy, job.st, k, e);
    if (!sameDecision(mine, end.decision)) return false;
    job.next++;
    job.result.decisions[k] = end.decision;
    if (mine.kind !== "run") {
      waveRecord(job.st, k, e, mine);
      e.sink?.skipped({ notRun: "skip" });
      return true;
    }
    const o = end.outcome && typeof end.outcome === "object" && !Array.isArray(end.outcome) ? end.outcome : { status: "unknown" };
    waveRecord(job.st, k, e, mine, waveRunResult(o));
    job.result.ran++;
    const ms = Number.isFinite(o.ms) ? o.ms : 0;
    if (o.status === "ok") e.sink.done(ms, { error: false });
    else if (o.status === "error") {
      if (o.ename === "KeyboardInterrupt" && !e.sawErrorText) e.sink.out("KeyboardInterrupt\n", true);
      e.sink.done(ms, { error: true, ...(o.ename === "KeyboardInterrupt" ? { interrupted: true } : {}) });
    } else {
      e.sink.stopped(outcomeNote(o));
      if (!["refused", "stopped", "setup-failed", "restarted-before-run"].includes(o.status)) this.needsFence = true;
    }
    return true;
  }

  // The wave's terminal: done (every entry ended before it), or the run's outcome for whatever hadn't ended.
  waveTerminal(job, outcome) {
    const o = outcome && typeof outcome === "object" && !Array.isArray(outcome) ? outcome : { status: "unknown" };
    if (o.status === "done" && job.next === job.wave.entries.length) {
      this.emit("status", `ready (remote) · ${job.result.ran} cell${job.result.ran === 1 ? "" : "s"}, ${job.result.submits} submit${job.result.submits === 1 ? "" : "s"}, ${job.result.roundTrips} round trips, ${((Date.now() - job.started) / 1000).toFixed(1)} s`);
      return job.sink.done();
    }
    if (o.status === "done") return this.waveBroken(job);
    job.sink.stopped(outcomeNote(o));
    if (!["refused", "stopped", "setup-failed", "restarted-before-run"].includes(o.status)) this.needsFence = true;
    if (o.status === "restarted-before-run") this.recover(job.lc, isInt(o.incarnation) ? o.incarnation : null);
  }

  // A wave that answered something this page doesn't agree with: what hadn't ended is unknown, and the binding fenced.
  waveBroken(job) {
    this.needsFence = true;
    job.sink.stopped(NOTES.unknown);
  }

  // POST the run; true once the gateway has it.  On the first attempt: not
  // sent is not run, and a typed refusal is not run (or moved, fenced,
  // replaced).  Sent without a valid answer (lost, unreadable, oversized):
  // the run may have been admitted, and that stays so (latched) whatever a
  // later attempt hears: it is resent once, identically (the gateway admits
  // a request at most once), and if that doesn't succeed, only the
  // request's own record decides; without it, the outcome is unknown and
  // the binding is fenced.
  // (`guard`: the client calls it right before each fetch; both attempts share it)
  async submit(job, body, signal, guard) {
    const path = `/bindings/${job.lc.binding}/runs`;
    let mayBeAdmitted = false, windowEnd = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      let err = null;
      try {
        // (the POST admits the run, its output comes on the events stream, so no deadline here bounds a user
        // program: the first attempt has its own, an answer that never comes being a lost one; the resend's is
        // F3's window, so a resend that never settles can't keep the reconcile from ending)
        const timeoutMs = attempt === 0 ? RECOVERY.submitPostMs : Math.min(RECOVERY.reconcileGetMs, windowEnd - this.timers.now());
        await this.client.request("POST", path, body, { signal, timeoutMs, ...(guard ? { guard } : {}) });
      } catch (e) {
        err = e;
      }
      if (this.current !== job) return false; // (stale: the job was already told why)
      if (!err) return true;
      // (a retry's refusal, or a failure to send it, says nothing about the first attempt)
      if (mayBeAdmitted) return this.reconcileSubmit(job, err, signal, windowEnd);
      if (err instanceof NotSentError) {
        // (not admitted: not run; admitted, then refused before a retry was sent: stopped)
        if (job.opts.gate && !job.admitted) job.sink.skipped({ notRun: "skip", note: err.stale ? NOTES.changed : `\nNot run: ${clip(err.message)}\n` });
        else job.sink.stopped(err.stale ? NOTES.changed : `\nNot run: ${clip(err.message)}\n`);
        return false;
      }
      if (err instanceof GatewayError) {
        await this.notAdmitted(job, err);
        return false;
      }
      mayBeAdmitted = true;
      windowEnd = this.timers.now() + RECONCILE_WINDOW_MS;
    }
    return false;
  }

  // A typed refusal of a request that was never admitted: its note, and what it means for the kernel.
  async notAdmitted(job, err) {
    if (this.shared && ["not-driver", "not-allowed", "stale", "barrier"].includes(err.code)) {
      // (§5: never retried, never a takeover; the driver it names is the session's now)
      if (isDriver(err.body?.driver ?? null) && "driver" in (err.body ?? {})) this.setSession({ driver: err.body.driver });
      if (err.code === "barrier") this.setSession({ barrier: typeof err.body?.run === "string" ? err.body.run : this.session.barrier });
      const who = actorName(this.session.driver?.actor, this.session.self);
      return job.sink.stopped(err.code === "barrier" ? NOTES.barrier : err.code === "stale" ? NOTES.stale : NOTES.notDriver(who));
    }
    if (err.code === "busy") job.sink.stopped(NOTES.busy);
    else if (err.code === "epoch") {
      // (only an answer for the current record means another tab has it)
      if (this.lc === job.lc) this.movedAway();
      else job.sink.stopped(NOTES.notHanded);
    } else if (err.code === "fencing") {
      this.needsFence = true;
      job.sink.stopped(NOTES.notHanded);
    } else if (err.code === "quarantined") {
      job.sink.stopped(NOTES.kernelReplaced);
      const lc = job.lc;
      await this.lifecycle(() => this.replace(lc));
    } else if (err.code === "conflict") {
      this.needsFence = true;
      job.sink.stopped(NOTES.unknown);
    } else job.sink.stopped(`\nNot run: ${clip(err.message)}\n`);
  }

  // After an attempt that may have been admitted, the request's own record:
  // found, it was admitted (follow it).  Anything else, a "not-found"
  // included, proves nothing (the gateway doesn't promise that a request id
  // it hasn't seen yet can never be admitted later), so the outcome is
  // unknown, and fenced (and if the retry said another tab has the binding,
  // this one stops taking work).
  async reconcileSubmit(job, retryErr, signal, windowEnd) {
    const path = `/bindings/${job.lc.binding}/runs/${encodeURIComponent(job.request)}`;
    // (plan r8 F3: asked up to 3 times, RECOVERY.reconcileWaits apart, each with its own deadline, all inside the
    // window the lost answer opened; only a record of this request is proof, and nothing else, a not-found
    // included, ends the asking early)
    for (let i = 0; i <= RECOVERY.reconcileWaits.length; i++) {
      if (i) {
        // (each wait clipped to the window, so nothing waits past it: the bound holds by construction)
        await this.wait(Math.min(RECOVERY.reconcileWaits[i - 1], Math.max(0, windowEnd - this.timers.now())), signal);
        if (this.current !== job || signal.aborted) return false;
      }
      const left = windowEnd - this.timers.now();
      if (left <= 0) break;
      let r = null, err = null;
      try {
        r = await this.client.request("GET", path, undefined, { signal, timeoutMs: Math.min(RECOVERY.reconcileGetMs, left) });
      } catch (e) {
        err = e;
      }
      if (this.current !== job) return false;
      if (!err && r?.request === job.request) return true;
      if (signal.aborted) return false;
    }
    this.needsFence = true;
    if (retryErr instanceof GatewayError && retryErr.code === "epoch" && this.lc === job.lc) this.movedAway(NOTES.unknown);
    else job.sink.stopped(NOTES.unknown);
    return false;
  }

  // The run's events until its terminal, each exactly once and in order
  // (seq 1, 2, 3, ...; a replayed one is skipped, a gap reconnects from the
  // last one seen); after a break, reconnecting; if it can't, the run's
  // recorded outcome; if that is unreachable too, unknown (and fenced).
  async follow(job, signal) {
    const sink = job.sink;
    const path = `/bindings/${job.lc.binding}/runs/${encodeURIComponent(job.request)}`;
    let after = 0, failures = 0, started = false;
    while (this.current === job && !sink.ended) {
      try {
        if (job.wave) job.result.roundTrips++;
        for await (const ev of this.client.events(path, after, signal)) {
          if (this.current !== job || sink.ended) return;
          if (!Number.isInteger(ev.seq) || ev.seq <= after) continue; // (a replay or a duplicate)
          if (ev.seq !== after + 1) break; // (a gap: reconnect from the last one seen)
          after = ev.seq;
          failures = 0;
          if (job.wave) {
            // (a wave's events: each entry's to its cell, in order; its end replayed; the wave's terminal last)
            if (ev.type === "terminal") return this.waveTerminal(job, ev.outcome);
            // (a Stop the gateway latched with no entry running: the entries after it are not run, as the policy says)
            if (ev.type === "stop") {
              if (!Number.isInteger(ev.before) || ev.before !== job.next) return this.waveBroken(job);
              waveStop(job.st);
              continue;
            }
            const e = Number.isInteger(ev.entry) ? job.wave.entries[ev.entry] : undefined;
            // (a placeholder has only its end; any other entry's events are the next one's)
            if (!e || (ev.type !== "end" && (e.place || ev.entry !== job.next))) return this.waveBroken(job);
            if (ev.type === "end") {
              if (!this.waveEnd(job, ev.entry, ev)) return this.waveBroken(job);
            } else if (ev.type === "start") {
              if (!e.started) { e.started = true; e.sink.start(); }
            } else if (ev.type === "stream") {
              if (ev.name === "stderr") e.sawErrorText = true;
              e.sink.out(String(ev.text ?? ""), ev.name === "stderr", streamKind(ev));
            } else if (ev.type === "display") {
              if (ev.data && typeof ev.data === "object" && !Array.isArray(ev.data) && !(ENVELOPE_MIME in ev.data)) e.sink.display(ev.data, ev.metadata, ev.result === true);
            } else if (ev.type === "clear") e.sink.clear();
            continue;
          }
          if (ev.type === "start") { if (!started) { started = true; sink.start(); } }
          else if (ev.type === "stream") {
            if (ev.name === "stderr") job.sawErrorText = true;
            sink.out(String(ev.text ?? ""), ev.name === "stderr", streamKind(ev));
          }
          else if (ev.type === "display") {
            // (a hidden run's envelope is the gateway's, never output: refused if it appears)
            if (ev.data && typeof ev.data === "object" && !Array.isArray(ev.data) && !(ENVELOPE_MIME in ev.data)) sink.display(ev.data, ev.metadata, ev.result === true);
          } else if (ev.type === "clear") sink.clear();
          else if (ev.type === "terminal") return this.finish(job, ev.outcome);
        }
        failures++;
      } catch (e) {
        if (this.current !== job || sink.ended) return;
        if (e instanceof StreamError && e.tooLarge) {
          sink.out(NOTES.tooLarge, true);
          return this.awaitOutcome(job, signal);
        }
        if (e instanceof GatewayError && (e.status === 404 || e.status === 410)) return this.awaitOutcome(job, signal);
        failures++;
      }
      if (failures > 5) return this.awaitOutcome(job, signal);
      await this.sleep(Math.min(8000, 500 * 2 ** (failures - 1)));
    }
  }

  // The run's outcome without its events: asked until it is terminal (the
  // run may still be going), giving up as unknown after repeated failures.
  async awaitOutcome(job, signal) {
    const path = `/bindings/${job.lc.binding}/runs/${encodeURIComponent(job.request)}`;
    let failures = 0, wait = 500;
    while (this.current === job && !job.sink.ended) {
      let r = null;
      try {
        if (job.wave) job.result.roundTrips++;
        r = await this.client.request("GET", path, undefined, { signal });
        failures = 0;
      } catch {
        failures++;
      }
      if (this.current !== job || job.sink.ended) return;
      if (job.wave && r?.outcome && typeof r.outcome === "object") {
        // (the entries' ends the stream didn't bring, from the record, without their output; then the terminal)
        const ends = Array.isArray(r.entries) ? r.entries : [];
        // (a Stop latched before an entry: replayed there, as the stream's stop event)
        const stopAt = (k) => { if (r.stop === k && !job.st.stopped) waveStop(job.st); };
        stopAt(job.next);
        while (job.next < job.wave.entries.length && ends[job.next]) {
          if (!this.waveEnd(job, job.next, ends[job.next])) return this.waveBroken(job);
          stopAt(job.next);
        }
        return this.waveTerminal(job, r.outcome);
      }
      if (r?.outcome && typeof r.outcome === "object") return this.finish(job, r.outcome);
      if (failures > 5) break;
      await this.sleep(wait);
      wait = Math.min(5000, wait * 2);
    }
    if (this.current !== job || job.sink.ended) return;
    this.needsFence = true;
    job.sink.stopped(NOTES.unknown);
  }

  // A terminal, to the cell: only a user-phase ok is a success (done without error).
  finish(job, outcome) {
    if (this.current !== job || job.sink.ended) return;
    const o = outcome && typeof outcome === "object" && !Array.isArray(outcome) ? outcome : { status: "unknown" };
    const ms = Number.isFinite(o.ms) ? o.ms : 0;
    if (o.status === "ok") return job.sink.done(ms, { error: false });
    if (o.status === "error") {
      // (an interrupted run whose stream carried no error text says so, as an interpreter's traceback would)
      if (o.ename === "KeyboardInterrupt" && !job.sawErrorText) job.sink.out("KeyboardInterrupt\n", true);
      return job.sink.done(ms, { error: true, ...(o.ename === "KeyboardInterrupt" ? { interrupted: true } : {}) });
    }
    job.sink.stopped(outcomeNote(o));
    if (!["refused", "stopped", "setup-failed", "restarted-before-run"].includes(o.status)) this.needsFence = true;
    if (o.status === "restarted-before-run") this.recover(job.lc, isInt(o.incarnation) ? o.incarnation : null);
  }

  // An observed restart (the helper was missing, or another incarnation
  // answered): one recovery, a restart that bootstraps the helper; a second
  // in a row is left to the person (the status says so).
  recover(lc, incarnation) {
    const key = `${lc.binding}:${incarnation ?? lc.incarnation}`;
    if (this.recoveredAt === key) {
      this.emit("status", "error: the remote kernel keeps restarting; restart it, or reconnect");
      return;
    }
    this.recoveredAt = key;
    // (exactly the record the failed run saw: if anything changed before it runs, it is not needed)
    this.lifecycle(() => (this.lc === lc ? this.restartOp(NOTES.restartedBeforeRun, lc) : undefined));
  }

  /** Interrupt what is running (the gateway signals the kernel); queued runs, never sent, are stopped before they ran. */
  interrupt() {
    if (this.shared && !this.driving) return this.emit("status", `error: Stop: ${actorName(this.session.driver?.actor, this.session.self)} is driving`);
    this.emit("interrupt"); // (told first, as Sagebrush's own kernel does)
    for (const j of this.queue.splice(0)) j.sink.stopped(NOTES.stoppedBeforeStart);
    const job = this.current, lc = this.lc;
    if (!job?.lc || lc.phase !== "ready") return;
    this.client.request("POST", `/bindings/${lc.binding}/interrupt`, { epoch: lc.epoch, op_id: this.opId() }, { signal: this.abortCtl.signal })
      .catch((e) => { if (this.lc === lc) this.emit("status", `error: Stop failed: ${clip(e?.message ?? e)}`); });
  }

  /**
   * A fresh kernel (the gateway restarts it and bootstraps its helper).
   * Once the gateway reports the restart done: a new generation, queued runs
   * are told `message`, and the running one is told the kernel was
   * restarted.  A refusal changes nothing but the status; an invalid or lost
   * answer is checked with the gateway (a takeover lists what was applied)
   * before anything else runs.
   */
  // ---- a shared session (design/shared-kernel-session.md §5-6)

  /** Whether this page drives the shared session: the driver is this page's own attachment. Single-page: always. */
  get driving() {
    if (!this.shared) return true;
    const { self, driver } = this.session;
    return !!(self && driver && driver.page === self.page);
  }

  /** The session's state changed: kept, and told as {self, driver, barrier, driving}. */
  setSession(patch) {
    // (self is the attachment bind was told, and never changes: anything naming another is not this session's)
    if ("self" in patch && this.session.self && !sameRef(patch.self, this.session.self)) {
      const { self, ...rest } = patch;
      patch = rest;
    }
    const before = JSON.stringify(this.session);
    this.session = { ...this.session, ...patch };
    // (driving: this page's requests carry the driver's epoch)
    if (this.driving && isInt(this.session.driver.epoch) && this.lc.epoch !== this.session.driver.epoch) this.setLc({ epoch: this.session.driver.epoch });
    if (JSON.stringify(this.session) !== before) {
      const { self, driver, barrier } = this.session;
      this.emit("driver", { self, driver, barrier, driving: this.driving });
    }
  }

  /** The person's Take over (§5): this page drives at once; it may run when the barrier, if any, clears. Never called
   *  by the kernel itself. Resolves true if this page drives. */
  async takeDriver() {
    if (!this.shared) return false;
    const lc = this.lc;
    if (!lc.binding) return false;
    let r;
    try {
      r = await this.client.request("POST", `/bindings/${lc.binding}/takeover`, {}, { signal: this.abortCtl.signal });
    } catch (e) {
      if (e instanceof GatewayError && isDriver(e.body?.driver ?? null) && "driver" in (e.body ?? {})) this.setSession({ driver: e.body.driver });
      this.emit("status", `error: Take over: ${clip(e?.code === "barrier" ? "the interrupted run is still ending; try again in a moment" : e?.message ?? e)}`);
      return false;
    }
    // (stale only if the binding or its generation changed: the epoch moving under the watch is this takeover's own)
    if (this.lc.binding !== lc.binding || this.lc.generation !== lc.generation || this.closed) return false;
    if (!(r?.role === "owner" && isActorRef(r.self) && sameRef(r.self, this.session.self) && isActorRef(r.driver) && sameRef(r.driver, r.self) && isInt(r.epoch))) {
      this.emit("status", "error: Take over: the gateway's answer was not valid");
      return false;
    }
    this.setSession({ self: { actor: r.self.actor, page: r.self.page }, driver: { actor: r.driver.actor, page: r.driver.page, epoch: r.epoch }, barrier: typeof r.barrier === "string" ? r.barrier : null });
    return this.driving;
  }

  /** The person, driving, hands the session to agent `agentId` (§5's Let <agent> drive). Resolves true if handed. */
  async handOver(agentId) {
    if (!this.shared || !this.driving) return false;
    const lc = this.lc;
    let r;
    try {
      r = await this.client.request("POST", `/bindings/${lc.binding}/handover`, { to: String(agentId) }, { signal: this.abortCtl.signal });
    } catch (e) {
      this.emit("status", `error: Let ${clip(String(agentId))} drive: ${clip(e?.code === "no-attachment" ? "that agent isn't in this notebook's session" : e?.message ?? e)}`);
      return false;
    }
    if (this.lc.binding !== lc.binding || this.lc.generation !== lc.generation || this.closed || !(isActorRef(r?.driver) && isInt(r.epoch))) return false;
    this.setSession({ driver: { actor: r.driver.actor, page: r.driver.page, epoch: r.epoch } });
    return true;
  }

  /** A run in the session that this page didn't start (another driver's): its events, to show it live, read-only. */
  observe(request, after = 0, signal = this.abortCtl.signal) {
    return this.client.events(`/bindings/${this.lc.binding}/runs/${encodeURIComponent(request)}`, after, signal);
  }

  // The session's watch (§6): its snapshot or replay, then every driver change, run, transition and barrier; reopened
  // from the last seq when it ends (a slow watch, a dropped stream), until the binding changes or the kernel closes.
  startWatch(binding) {
    this.watchCtl?.abort();
    const ctl = (this.watchCtl = new AbortController());
    this.session.seq = 0;
    (async () => {
      let failures = 0;
      while (!ctl.signal.aborted && this.lc.binding === binding && !this.closed) {
        try {
          for await (const ev of this.client.watch(binding, this.session.seq, ctl.signal)) {
            if (ctl.signal.aborted) return;
            if (!Number.isSafeInteger(ev.seq) || ev.seq < this.session.seq) continue;
            if (ev.streamError) break; // ("slow": reopen from the last seq)
            this.applyWatch(ev);
            failures = 0;
          }
        } catch {
          if (ctl.signal.aborted) return;
          failures++;
        }
        if (ctl.signal.aborted) return;
        await this.sleep(Math.min(8000, failures ? 500 * 2 ** (failures - 1) : 0));
      }
    })();
  }

  applyWatch(ev) {
    const isSnapshot = "self" in ev;
    if (!isSnapshot && ev.seq <= this.session.seq) return; // (a replayed duplicate)
    this.session.seq = ev.seq;
    if (isSnapshot) {
      if (!isActorRef(ev.self) || (this.session.self && !sameRef(ev.self, this.session.self))) {
        this.emit("status", "error: the session's watch named another page as this one; it was stopped");
        this.watchCtl?.abort();
        return;
      }
      if (isDriver(ev.driver ?? null)) this.setSession({ self: { actor: ev.self.actor, page: ev.self.page }, driver: ev.driver ?? null, barrier: typeof ev.barrier === "string" ? ev.barrier : null });
      if (typeof ev.run === "string") this.emit("watch", { run: { request: ev.run, actor: ev.driver?.actor ?? null, state: "running" } });
      return;
    }
    if ("driver" in ev && isDriver(ev.driver)) this.setSession({ driver: ev.driver });
    if ("barrier" in ev && (ev.barrier === null || typeof ev.barrier === "string")) this.setSession({ barrier: ev.barrier });
    if (ev.run && typeof ev.run.request === "string") this.emit("watch", { run: { request: ev.run.request, actor: ev.run.actor ?? null, state: ev.run.state, mine: this.current?.request === ev.run.request } });
    if (ev.transition) this.emit("watch", { transition: ev.transition });
  }

  restart(message = NOTES.restarted) {
    if (this.shared && !this.driving) return this.emit("status", `error: Restart: ${actorName(this.session.driver?.actor, this.session.self)} is driving`);
    const lc = this.lc;
    return this.lifecycle(() => this.restartOp(message, lc));
  }

  async restartOp(message, lcAsked) {
    const lc0 = this.lc;
    // (asked of a kernel that has changed since: already restarted, replaced or closed)
    if (lc0.phase !== "ready" || lc0.binding !== lcAsked.binding || lc0.generation !== lcAsked.generation) return;
    this.emit("status", "restarting…");
    const opId = this.opId();
    let r, err = null;
    try {
      r = await this.client.request("POST", `/bindings/${lc0.binding}/restart`, { epoch: lc0.epoch, op_id: opId }, { signal: this.abortCtl.signal });
    } catch (e) {
      err = e;
    }
    if (this.lc !== lc0) return; // (stale: closed, moved or replaced meanwhile)
    if (!err) {
      const o = r.outcome;
      if (o && o.status === "done" && isInt(o.incarnation)) return this.restarted(message, o.incarnation);
      if (o && o.status === "refused" && typeof o.reason === "string") {
        this.emit("status", `error: the restart failed: ${outcomeNote(o).trim()}`);
        return;
      }
      err = new AmbiguousError("the gateway's answer to restart was not valid");
    }
    if (err instanceof NotSentError || err instanceof GatewayError) {
      this.emit("status", `error: the restart failed: ${clip(err.message)}`);
      return;
    }
    // (a shared session: never a takeover (§5): said, and the next run or the watch tells whether it restarted)
    if (this.shared) {
      this.emit("status", "error: the restart's answer was lost; whether the kernel restarted is unknown");
      return;
    }
    // (sent, without a valid answer: whether it restarted is found out first)
    this.emit("status", "the restart's answer was lost; checking with the gateway…");
    this.needsFence = true;
    await this.takeover(null, { opId, message });
  }

  // The gateway reported the restart done.
  restarted(message, incarnation) {
    for (const j of this.queue.splice(0)) this.notSent(j, message);
    this.setLc({ generation: this.lc.generation + 1, incarnation }, NOTES.stoppedRestart);
    this.emit("status", "ready (remote)");
    this.emit("restart");
  }

  // (a control op's request: the current epoch, its own op id)
  control(kind, lc, opId) {
    return this.client.request("POST", `/bindings/${lc.binding}/${kind}`, { epoch: lc.epoch, op_id: opId }, { signal: this.abortCtl.signal });
  }

  /** Questions: {complete: text} -> {matches, prefix}; anything else, a failure, or a kernel that changed meanwhile: `fallback`. */
  async ask(msg, mode, fallback) {
    const lc0 = this.lc;
    if (msg?.complete === undefined || lc0.phase !== "ready") return fallback;
    // (a shared session: completion is the driver's, like a run: nothing is sent from a page that doesn't drive)
    if (this.shared && !this.driving) return fallback;
    try {
      const code = String(msg.complete);
      const r = await this.client.request("POST", `/bindings/${lc0.binding}/complete`, { epoch: lc0.epoch, op_id: this.opId(), code, cursor_pos: code.length }, { signal: this.abortCtl.signal });
      if (this.lc !== lc0) return fallback;
      return { matches: Array.isArray(r.matches) ? r.matches.slice(0, 500).map(String) : [], prefix: String(r.prefix ?? "") };
    } catch {
      return fallback;
    }
  }

  /** @interact needs the in-page engine: not on a remote kernel. */
  interact(_id, _values, sink) {
    once(sink).stopped("\n@interact is not available on a remote kernel.\n");
  }

  /**
   * Take the binding over (fence), as a lifecycle operation: after an
   * unknown outcome, a lost restart answer, or in a new tab.  true once the
   * gateway's fence is acknowledged, nothing applied meanwhile changed the
   * kernel, and nothing from before is still executing.  `job`: the run
   * waiting for it (told why if it can't go ahead); `lost`: a restart whose
   * answer was lost, looked for among the applied control ops.
   */
  async takeover(job, lost = null) {
    if (job && this.current !== job) return false;
    // (plan r8 F2/F4: the recovery's one transaction; a job taken while it lasts joins it, never a new one)
    const tx = this.fenceTx ?? this.openFence();
    let wait = 500;
    for (;;) {
      const lc0 = this.lc;
      if (lc0.phase !== "ready") return false;
      if (tx.closed) {
        if (job) this.notSent(job, NOTES.unreachable);
        return false;
      }
      const sig = anySignal([this.abortCtl.signal, tx.ctl.signal]);
      let r, err = null;
      try {
        r = await this.client.request("POST", `/bindings/${lc0.binding}/takeover`, { client: this.clientId, fence: tx.id, from_epoch: tx.from }, { signal: sig.signal, timeoutMs: RECOVERY.fencePostMs });
      } catch (e) {
        err = e;
      } finally {
        sig.off();
      }
      if (this.lc !== lc0 || (job && this.current !== job)) return false;
      // (an answer after the transaction ended, or from an earlier one, is inert)
      if (tx.closed || this.fenceTx !== tx) {
        if (job) this.notSent(job, NOTES.unreachable);
        return false;
      }
      if (err instanceof GatewayError && err.code === "quarantined") return this.replace(lc0);
      const invalid = !err && !validTakeover(r);
      if (invalid) err = new AmbiguousError("the gateway's answer to takeover was incomplete or not valid");
      if (err instanceof GatewayError || invalid) {
        // (a typed refusal, or an answer that isn't valid: nothing is concluded, and the fence stays)
        this.emit("status", `error: the remote kernel could not be checked: ${clip(err?.message ?? err)}`);
        if (job) this.notSent(job, NOTES.unreachable);
        return false;
      }
      if (err) {
        // (no answer at all, or none in time: the same fence again, while the transaction lasts)
        if (this.timers.now() + wait > tx.deadline) {
          this.expireFence(tx);
          if (job) this.notSent(job, NOTES.unreachable);
          return false;
        }
        this.emit("status", "the remote kernel didn't answer; trying again…");
        await this.fenceWait(wait, tx);
        if (this.lc !== lc0 || (job && this.current !== job)) return false;
        wait = Math.min(5000, wait * 2);
        continue;
      }
      if (r.state === "quarantined") return this.replace(lc0);
      if (r.state === "ready") {
        const applied = r.applied_before_takeover;
        const controlOps = applied.some((a) => a.kind === "restart" || a.kind === "delete");
        // (plan r8 F1: the lineage is kept only on the gateway's word: sole since the epoch this transaction held,
        // the same binding and incarnation, no restart or delete applied, nothing in flight)
        const preserve = r.continuity?.sole === true && r.continuity.from_epoch === tx.from && this.lc === lc0 && r.incarnation === lc0.incarnation && !controlOps && r.in_flight.length === 0;
        // (a run still in flight keeps the transaction open: the same fence id and deadline, never renewed)
        if (controlOps || r.in_flight.length === 0) this.needsFence = false;
        this.setLc({ epoch: r.epoch }, undefined, { preserve });
        if (lost && applied.some((a) => a.op_id === lost.opId && a.kind === "restart")) {
          this.restarted(lost.message, r.incarnation);
          return false;
        }
        if (controlOps) {
          for (const j of this.queue.splice(0)) this.notSent(j, NOTES.kernelReplaced);
          this.setLc({ generation: this.lc.generation + 1, incarnation: r.incarnation }, NOTES.kernelReplaced);
          this.emit("status", "the remote kernel was restarted before this tab took it over; variables are gone");
          this.emit("restart");
          return false;
        }
        if (r.in_flight.length) {
          this.emit("status", "a run from the previous tab is still executing");
          // (asked again before the next run, in the same transaction)
          if (job) this.notSent(job, NOTES.inFlight);
          return false;
        }
        if (lost) this.emit("status", "ready (remote); the restart did not happen");
        return true;
      }
      // fencing: the gateway refuses new work until its fence is acknowledged
      if (this.timers.now() + wait > tx.deadline) return this.replace(lc0);
      await this.fenceWait(wait, tx);
      if (this.lc !== lc0 || (job && this.current !== job)) return false;
      wait = Math.min(5000, wait * 2);
    }
  }

  // The binding could not be handed over safely: a new one (a fresh kernel,
  // a new generation), if `lc0`'s binding is still the current one.  Run
  // inside a lifecycle operation.  Always false: nothing from before goes ahead.
  async replace(lc0) {
    // (exactly the record it was asked for: queued behind a restart, it must
    // never replace the kernel that restart made, even on the same binding)
    if (this.lc !== lc0 || this.lc.phase !== "ready") return false;
    this.emit("status", "This notebook's kernel couldn't be handed over safely; starting a fresh kernel");
    for (const j of this.queue.splice(0)) this.notSent(j, NOTES.kernelReplaced);
    this.setLc({ binding: null, phase: "idle" }, NOTES.kernelReplaced);
    if (await this.bind()) this.emit("restart");
    return false;
  }

  // Another tab owns the binding now: this one stops, its queue skipped.
  // (`note`: what the running request is told; NOTES.moved unless its own outcome is unknown)
  movedAway(note = NOTES.moved) {
    for (const j of this.queue.splice(0)) this.notSent(j, NOTES.moved);
    this.setLc({ phase: "moved" }, note);
    this.emit("status", "this notebook's kernel is in use in another tab");
  }

  /** Disconnect: what was running or queued is told `message` (the kernel itself is the gateway's). */
  close(message = NOTES.closed) {
    if (this.closed) return;
    for (const j of this.queue.splice(0)) this.notSent(j, message);
    this.watchCtl?.abort();
    this.setLc({ phase: "closed" }, message);
  }
}
