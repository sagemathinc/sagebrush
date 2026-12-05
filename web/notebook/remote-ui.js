// The remote kernel's UI, as a preview (sagebrush-remote.js, loaded only by
// a page opened with ?remote=1; web/build.ts builds it, and it is served
// wherever the page is: the site, `sagebrush notebook`, the app).  It joins what P1a and P1b built: a RemoteKernel
// (remote-kernel.js) on a RemoteClient (remote-client.js, DPoP), with every
// run approved by a RemoteGate (remote-gate.js), to a gateway.
//
// There is no gateway yet, so the preview's is simulated, in this page: the
// in-memory gateway of the tests (remote-fake.js), whose runs execute on a
// second interpreter in this browser, apart from the notebook's own (as a
// remote kernel's variables are apart).  Everything up to the gateway is the
// real path: the Connect sheet, the person's consent at each Run, each run
// checked and admitted right before it is sent, DPoP-signed requests, the
// event stream and the notes.  Nothing leaves the page, and nothing is billed.
//
// The network between the page and the gateway is simulated too, from the
// address (parseNetwork): &latency=MS (the round trip; each way gets half),
// &jitter=MS (each one-way delay varies by up to +-half of it) and
// &loss=PERCENT (0..50: each reply, and each streamed event, is lost with that
// chance; a lost reply was processed, a lost event breaks its stream).
// Every request and every answer is delayed, interrupts and restarts too,
// and a stream's events stay in order, as on one connection.
//
//   const remote = await import("sagebrush-remote.js");
//   const sw = remote.remoteSwitch(page);    // the page: see remoteSwitch
//   await sw.connect(notebookId);            // the Connect sheet, then the kernel, installed on that notebook
//   sw.leave();                              // on any switch: whatever is pending or installed ends
//   (createNotebook({remoteGate: remote.gateFor}) gives each remote kernel the page's gate)

import { RemoteClient } from "./remote-client.js";
import { RemoteKernel } from "./remote-kernel.js";
import { RemoteGate } from "./remote-gate.js";
import { FakeGateway } from "./remote-fake.js";
import { pairTunnel, parsePairLink, SYNTHETIC_BASE, TunnelNotSent, PairError } from "./pair-tunnel.js";
import { relayTunnel } from "./relay-tunnel.js";
import { streamTunnel } from "./stream-tunnel.js";
import { canonicalPath, sessionKey, sessionTitle } from "./kernel-session.js";
import { BRIDGE, bridgeInterpreter, openRelay } from "./cocalc-bridge.js";

// (the simulated gateway's address: https, as the client requires; never fetched, its fetch is the fake's)
const PREVIEW_BASE = "https://compute.preview.invalid/api/compute/v1";
const NO_NETWORK = Object.freeze({ latency: 0, jitter: 0, loss: 0 });
const BIND_TRIES = 4;
/** A remote kernel whose connect failed: what a Run is told (the shared NOTES constant is not changed). */
export const NOT_CONNECTED = "\nNot run: remote compute isn't connected. Retry, or switch to This browser.\n";
const abortError = () => Object.assign(new Error("The operation was aborted."), { name: "AbortError" });

/**
 * The simulated network, from the page's address: {latency, jitter} in ms (latency is the round trip) and
 * loss, a probability (the address gives it in percent: &loss=10 is 0.1).  Missing, empty or malformed
 * values are 0; each is clamped to its range (loss to 0..50%).
 */
export function parseNetwork(search) {
  const q = new URLSearchParams(search ?? "");
  const num = (k, hi) => {
    const v = q.get(k);
    if (v === null || v.trim() === "") return 0;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(0, n)) : 0;
  };
  return Object.freeze({ latency: num("latency", 10000), jitter: num("jitter", 5000), loss: num("loss", 50) / 100 });
}

/** The network's description for the status line: "", or " · 200 ms" (+ jitter, loss). */
export function networkText(net) {
  if (!net || !(net.latency || net.jitter || net.loss)) return "";
  return ` · ${net.latency} ms` + (net.jitter ? ` ±${net.jitter / 2}` : "") + (net.loss ? ` · ${+(net.loss * 100).toFixed(1)}% loss` : "");
}
const INTERACT_NOTE = "(interactive controls aren't shown from a remote kernel yet)\n";

/** SHA-256, hex: the approvals' hash (remote-approval.ts). */
export async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let s = "";
  for (const b of d) s += b.toString(16).padStart(2, "0");
  return s;
}

/** The page's remote gate for a remote kernel: createNotebook's opts.remoteGate. */
export function gateFor(kernel, page) {
  return new RemoteGate({ kernel, hash: sha256Hex, page });
}

/**
 * The simulated gateway: the tests' fake, whose kernel is `local` (a
 * Kernel, web/notebook/types.ts), each run executed there with exactly the
 * options the run's payload carries, its output streamed as the gateway's
 * events while it runs.  Stop and Restart reach the local interpreter too.
 */
export class PreviewGateway extends FakeGateway {
  /** (tests) how many binds the next gateway made refuses */
  static failNextBinds = 0;

  constructor(local, { network = NO_NETWORK, random = Math.random, ...opts } = {}) {
    super({ base: PREVIEW_BASE, ...opts });
    this.local = local;
    this.payloads = new Map(); // request -> its payload, until its run starts
    this.kernel = (code, run, entry, k) => this.runLocal(code, run, entry, k);
    // (a wave's forgets: the names deleted in the interpreter, as a forget request does)
    this.forget = (names, run) => new Promise((resolve) => {
      const done = () => resolve();
      this.local.execute("", { mode: typeof run?.wave?.mode === "string" ? run.wave.mode : "python", forget: [...names] }, { start() {}, out() {}, display() {}, interact() {}, clear() {}, done, stopped: done, skipped: done });
    });
    this.net = network;
    this.random = random;
    this.lost = 0; // (replies and stream events the simulated network lost)
    // (the page's tests: the next gateway made refuses its first N binds, as an unavailable gateway would)
    this.failBinds = PreviewGateway.failNextBinds;
    PreviewGateway.failNextBinds = 0;
    if (network.latency || network.jitter || network.loss) this.fetch = (url, init) => this.netFetch(String(url), init ?? {});
  }

  // ---- the simulated network

  // one way's delay, in ms
  oneWay() {
    const { latency, jitter } = this.net;
    return Math.max(0, latency / 2 + (jitter ? (this.random() * 2 - 1) * (jitter / 2) : 0));
  }
  lose() {
    if (!(this.net.loss > 0 && this.random() < this.net.loss)) return false;
    this.lost++;
    return true;
  }
  // (a wait that an abort ends at once, as a real request's would)
  wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      const t = setTimeout(() => { signal?.removeEventListener?.("abort", onAbort); resolve(); }, ms);
      const onAbort = () => { clearTimeout(t); reject(abortError()); };
      signal?.addEventListener?.("abort", onAbort, { once: true });
    });
  }
  async netFetch(url, init) {
    await this.wait(this.oneWay(), init.signal); // (the request, on its way)
    const res = await this.handle(url, init);
    const stream = (res.headers.get("Content-Type") ?? "").startsWith("text/event-stream");
    // (a lost reply: the gateway did the work; the page never hears of it)
    if (!stream && this.lose()) {
      await this.wait(this.oneWay(), init.signal);
      throw new TypeError("network error (the simulated network lost this reply)");
    }
    await this.wait(this.oneWay(), init.signal); // (the answer's head, on its way back)
    if (!stream || !res.body) return res;
    return new Response(this.delayed(res.body, init.signal), { status: res.status, headers: res.headers });
  }
  // A stream's chunks, each delayed by its own one-way delay, delivered in order (one connection): a chunk
  // is due at the later of its own arrival and the one before it.  A lost chunk breaks the stream.
  delayed(body, signal) {
    const net = this;
    const reader = body.getReader();
    let last = 0, chain = Promise.resolve(), stopped = false;
    return new ReadableStream({
      start(controller) {
        const fail = (e) => { if (!stopped) { stopped = true; reader.cancel().catch(() => {}); controller.error(e); } };
        signal?.addEventListener?.("abort", () => fail(abortError()), { once: true });
        (async () => {
          for (;;) {
            const { value, done } = await reader.read();
            const due = (last = Math.max(last, performance.now() + net.oneWay()));
            chain = chain.then(async () => {
              if (stopped) return;
              await net.wait(Math.max(0, due - performance.now()), signal);
              if (stopped) return;
              if (done) { stopped = true; return controller.close(); }
              if (net.lose()) return fail(new TypeError("network error (the simulated network broke this stream)"));
              controller.enqueue(value);
            }).catch(fail);
            if (done) return;
          }
        })().catch((e) => { chain = chain.then(() => fail(e)); });
      },
      cancel(reason) { stopped = true; return reader.cancel(reason); },
    });
  }

  bind(body) {
    if (this.failBinds > 0) {
      this.failBinds--;
      return this.json(503, { error: "unavailable" });
    }
    return super.bind(body);
  }

  post_runs(b, body) {
    if (body && typeof body.request === "string" && !this.runs.has(body.request) && body.payload) this.payloads.set(body.request, body.payload);
    const res = super.post_runs(b, body);
    // (a run the fake refused never starts: its payload isn't kept)
    if (!this.runs.has(body?.request)) this.payloads.delete(body?.request);
    return res;
  }

  // (`entry`, `k`: a wave's entry and its index: its own options; its output goes to it, and nowhere once it ended)
  runLocal(code, run, entry, k) {
    const p = entry ?? this.payloads.get(run.request) ?? {};
    if (!entry) this.payloads.delete(run.request);
    const opts = {
      mode: typeof p.mode === "string" ? p.mode : "python",
      ...(p.cell ? { cell: String(p.cell) } : {}),
      ...(Array.isArray(p.forget) && p.forget.length ? { forget: [...p.forget] } : {}),
      ...(p.mangle ? { mangle: true } : {}),
      ...(p.seed ? { seed: p.seed } : {}),
      ...(p.scoped && typeof p.scoped === "object" ? { scoped: { ...p.scoped } } : {}),
    };
    // (output after the run's terminal, e.g. once a restart settled it, goes nowhere)
    const emit = (ev) => {
      if (run.outcome) return;
      if (entry) {
        if (!run.ends[k]) this.emitEvent(run, { ...ev, entry: k });
      } else this.emitEvent(run, ev);
    };
    return new Promise((resolve) => {
      let ended = false;
      const end = (outcome) => { if (!ended) { ended = true; resolve({ events: [], outcome }); } };
      this.local.execute(code, opts, {
        start() {},
        out: (text, isError) => emit({ type: "stream", name: isError ? "stderr" : "stdout", text: String(text) }),
        display: (data) => emit({ type: "display", data }),
        interact: () => emit({ type: "stream", name: "stderr", text: INTERACT_NOTE }),
        clear: () => emit({ type: "clear" }),
        done: (ms, info) => end(info?.error ? { status: "error", ms, ...(info.interrupted ? { ename: "KeyboardInterrupt" } : {}) } : { status: "ok", ms }),
        stopped: () => end({ status: "error", ename: "KeyboardInterrupt", ms: 0 }),
        skipped: () => end({ status: "refused", reason: "cancelled" }),
      });
    });
  }

  post_interrupt(b, body) {
    // (the interpreter is interrupted only while it runs something: a run delivered and not ended, or a wave's
    // entry; a Stop latched with nothing running leaves no interrupt pending for whatever runs next)
    const run = b.busy && this.runs.get(b.busy);
    const running = !!run && !run.outcome && (run.wave ? run.current >= 0 : run.delivered);
    // (a run, not a wave: it ends when the interpreter says it stopped, from runLocal, as a real kernel's run does;
    // ended here, at the Stop, the binding would take the next Run while this one still stops, and the
    // interpreter's fallback (a restart: every run pending told stopped) would stop that one too)
    if (running && !run.wave && body?.epoch === b.epoch) {
      this.acknowledge(b, body);
      this.local.interrupt();
      return this.json(200, { ok: true });
    }
    const res = super.post_interrupt(b, body);
    if (body?.epoch === b.epoch && running) this.local.interrupt();
    return res;
  }

  post_restart(b, body) {
    const before = b.incarnation;
    const res = super.post_restart(b, body);
    if (b.incarnation !== before) this.local.restart();
    return res;
  }
}

/**
 * Start a remote kernel on the simulated gateway, for the notebook `notebook`
 * (its id), running on `local` (a fresh interpreter: its variables are the
 * remote kernel's).  Resolves to {kernel, gateway, close(), retry(), failed}:
 * `failed` is null once it is bound, or why it could not bind (a few binds
 * asked); then the kernel stays unbound, runs nothing (a Run is told
 * NOT_CONNECTED), and retry() asks again.  Rejects only if it could not be
 * made at all (the caller closes `local` then).
 */
export async function startPreview({ notebook, local, onStatus = () => {}, network = NO_NETWORK, words = (text) => statusText(text, network) }) {
  const gateway = new PreviewGateway(local, { network });
  let token = null;
  const client = await RemoteClient.create({ base: gateway.base, token: () => token, fetch: gateway.fetch });
  token = gateway.issueToken(client.jkt);
  local.start?.();
  const kernel = new RemoteKernel({ client, notebook: String(notebook ?? "notebook"), requireGate: true });
  kernel.preview = true;
  kernel.gateway = gateway; // (the simulated gateway, for the page's tests: what it was asked and ran)
  let why = "";
  const off = kernel.on("status", (text) => {
    const m = /^error: the remote kernel did not start: (.*)$/.exec(String(text));
    if (m) why = m[1];
    onStatus(words(text));
  });
  // (a bind whose answer was lost, or refused, is asked again a few times)
  const bind = async () => {
    for (let i = 0; i < BIND_TRIES && !kernel.ready && !kernel.closed; i++) await kernel.start();
    kernel.notReadyNote = kernel.ready ? null : NOT_CONNECTED;
    r.failed = kernel.ready ? null : why || "the remote kernel did not start";
    return kernel.ready;
  };
  const r = {
    kernel,
    gateway,
    failed: null,
    retry: bind,
    close() {
      off();
      kernel.close();
      local.close?.();
    },
  };
  await bind();
  return r;
}

/**
 * A remote kernel that could not be made at all (the preview's client, gateway or interpreter failed): installed
 * so that the person's choice stands and nothing runs anywhere else; every Run is told NOT_CONNECTED.
 */
export function unboundPreview(notebook, why) {
  const fail = () => Promise.reject(new Error(why));
  const kernel = new RemoteKernel({ client: { request: fail, async *events() { await fail(); } }, notebook: String(notebook ?? "notebook"), requireGate: true });
  kernel.preview = true;
  kernel.notReadyNote = NOT_CONNECTED;
  return { kernel, gateway: null, failed: why, retry: null, close() { kernel.close(); } };
}

/** The status line's text for a remote kernel's status (the preview says so, and what network it simulates). */
export function statusText(text, network = NO_NETWORK) {
  const t = String(text ?? "");
  return /^ready \(remote\)/.test(t)
    ? `Remote compute (preview, simulated${networkText(network)}) · ${t.replace(/^ready \(remote\)/, "ready")}`
    : `Remote compute (preview): ${t}`;
}

// ------------------------------------------------------------- your computer (paired)

/** The status line's words for the paired runner (local-kernel plan r2 §6). */
export const PAIRED = {
  label: "Your computer",
  ready: "Your computer · ready",
  sessionGone: "this page needs a new link from your computer: run uvx sagebrush@latest remote --loopback again, then choose Your computer and paste it",
  upgrade: "Run the newest version: uvx sagebrush@latest remote --loopback (it always fetches the latest).",
  config: "Use This browser for now, and please let us know.",
  blocked: "If you blocked this site's access to apps on this device, allow it in the site settings (the icon left of the address), then Retry.",
};

/** The status line's text for a paired kernel's status. */
export function pairedStatusText(text) {
  const t = String(text ?? "");
  return /^ready \(remote\)/.test(t) ? `${PAIRED.ready}${t.replace(/^ready \(remote\)/, "")}` : `${PAIRED.label}: ${t}`;
}

/**
 * The paired runner's start, for remoteSwitch (deps.start): one per page, holding the pairing it made (its port and
 * remembered session, in memory only; never stored).  `answer` is the pairing sheet's {code, port} (a code is used
 * once); without one (Retry, Reconnect), it pairs again by the remembered session.  Resolves as startPreview does:
 * {kernel, failed, retry(), close()}; `onLost(why)` is told when the socket goes.  `WebSocket`: tests.
 */
export function pairedStarter({ WebSocket, helloMs, min } = {}) {
  let remembered = null; // {port, session, incarnation}
  return async function startPaired({ notebook, answer, onStatus = () => {}, onLost = () => {} }) {
    let tunnel = null;
    let closed = false;
    const client = await RemoteClient.create({
      base: SYNTHETIC_BASE,
      token: () => (tunnel ? tunnel.tokenSource() : Promise.reject(new Error("your computer isn't connected"))),
      fetch: (url, init) => {
        if (!tunnel) throw new TunnelNotSent("your computer isn't connected");
        return tunnel.fetch(url, init);
      },
    });
    const kernel = new RemoteKernel({ client, notebook: String(notebook ?? "notebook"), requireGate: true });
    kernel.paired = true;
    let why = "";
    const off = kernel.on("status", (text) => {
      const m = /^error: the remote kernel did not start: (.*)$/.exec(String(text));
      if (m) why = m[1];
      onStatus(pairedStatusText(text));
    });
    let pending = answer ? { code: answer.code, port: answer.port } : null;
    const pair = async () => {
      const how = pending ? { code: pending.code, remember: true } : remembered ? { session: remembered.session } : null;
      const port = pending?.port ?? remembered?.port;
      if (!how) return PAIRED.sessionGone;
      r.hint = null;
      try {
        tunnel = await pairTunnel({ port, jwk: client.jwk, jkt: client.jkt, WebSocket, timeoutMs: helloMs, ...(min !== undefined ? { min } : {}), ...how, onClose: (w) => { tunnel = null; if (!closed) onLost(w); } });
        pending = null; // (a code pairs once)
      } catch (e) {
        // (a code that may have reached the runner is never sent again (astra's RETRY-2): only one whose hello was
        // never handed to a socket (nothing listening, blocked, or no answer before it opened) is kept for Retry)
        if (e?.sent !== false) pending = null;
        r.hint = e?.kind === "unreachable" ? PAIRED.blocked : e?.kind === "old" ? PAIRED.upgrade : e?.kind === "config" ? PAIRED.config : null;
        r.noRetry = e?.kind === "config"; // (board's V-1: nothing the person can retry; This browser only)
        if (how.session && e?.kind === "refused") remembered = null; // (the runner forgot it: a new code is needed)
        return how.session && e?.kind === "refused" ? PAIRED.sessionGone : e?.message ?? String(e);
      }
      if (closed) {
        tunnel.close();
        return "closed";
      }
      client.nonce = tunnel.nonce;
      remembered = { port, session: tunnel.session ?? remembered?.session ?? null, incarnation: tunnel.incarnation };
      if (!remembered.session) remembered = null;
      return null;
    };
    const bind = async () => {
      if (!tunnel) {
        const failed = await pair();
        if (failed) {
          kernel.notReadyNote = NOT_CONNECTED;
          r.failed = failed;
          return false;
        }
      }
      for (let i = 0; i < BIND_TRIES && !kernel.ready && !kernel.closed; i++) await kernel.start();
      kernel.notReadyNote = kernel.ready ? null : NOT_CONNECTED;
      r.failed = kernel.ready ? null : why || "the kernel on your computer did not start";
      return kernel.ready;
    };
    const r = {
      kernel,
      gateway: null,
      failed: null,
      hint: null, // (a way forward said after the failure, outside its parentheses)
      noRetry: false,
      retry: bind,
      get tunnel() { return tunnel; },
      close() {
        closed = true;
        off();
        kernel.close();
        tunnel?.close();
        tunnel = null;
      },
    };
    await bind();
    return r;
  };
}

// ------------------------------------------------------------- one of your computers, over the site's relay

/** The words for a notebook running on one of your enrolled computers through the relay (`sagebrush remote`). */
export const RELAYED = {
  option: (name) => `Remote: ${name}`,
  ready: (name) => `Remote: ${name} · ready`,
  // (what running there means, said plainly; the page's About… dialog says the same)
  help: "Runs this notebook's cells in Python on that computer, in the folder sagebrush remote started in, with that computer's files (this browser's files aren't copied there). A computer runs one notebook at a time: choosing it in another notebook or tab takes it over.",
  // (the relay doesn't say why a leg ended, so a lost one names the likely cause without claiming it)
  maybeReplaced: "another notebook or tab may have chosen this computer",
};

/** The status line's text for a relayed kernel's status, on the computer `name`. */
export function relayedStatusText(name, text) {
  const t = String(text ?? "");
  // (ready says only that: the kernel's counts and round trips are for debugging, not the page)
  return /^ready \(remote\)/.test(t) ? RELAYED.ready(name) : `${RELAYED.option(name)} · ${t}`;
}

/**
 * A runner's start over a tunnel the page opens itself, for remoteSwitch (deps.start): one notebook's kernel on the
 * computer the picker chose.  `answer` is the picker's {remoteId, name}; without one (Retry, Reconnect) it opens the
 * last computer's tunnel again.  `openTunnel({target, jwk, jkt, onClose})` resolves to a paired Tunnel, or rejects
 * with PairError (kind "config": no Retry); `lostNote` is added to a lost tunnel's reason.  `sessionOf(shared)`, when
 * given, turns the page's {path, name} for a notebook into the stream's {session, title} (or null: a private kernel);
 * with one the kernel is a shared session's (RemoteKernel's shared mode) and openTunnel gets it as `session`.
 * Resolves as pairedStarter does: {kernel, failed, retry(), close()}.
 */
function tunnelStarter({ openTunnel, lostNote = "", sessionOf = null }) {
  let last = null; // {remoteId, name}: the computer this page last chose
  return async function startOverTunnel({ notebook, shared = null, answer, onStatus = () => {}, onLost = () => {} }) {
    if (answer) last = { remoteId: answer.remoteId, name: answer.name };
    const target = last;
    // (fixed for this kernel: its stream names this session, every time it is opened again)
    const session = sessionOf && shared ? await sessionOf(shared) : null;
    let tunnel = null;
    let closed = false;
    const client = await RemoteClient.create({
      base: SYNTHETIC_BASE,
      token: () => (tunnel ? tunnel.tokenSource() : Promise.reject(new Error("your computer isn't connected"))),
      fetch: (url, init) => {
        if (!tunnel) throw new TunnelNotSent("your computer isn't connected");
        return tunnel.fetch(url, init);
      },
    });
    const kernel = new RemoteKernel({ client, notebook: String(notebook ?? "notebook"), requireGate: true, ...(session ? { shared: true, path: shared.path } : {}) });
    kernel.paired = true;
    kernel.relayed = target?.name ?? null;
    let why = "";
    const off = kernel.on("status", (text) => {
      const m = /^error: the remote kernel did not start: (.*)$/.exec(String(text));
      if (m) why = m[1];
      onStatus(relayedStatusText(target?.name ?? "your computer", text));
    });
    const open = async () => {
      if (!target) return "choose one of your computers";
      r.hint = null;
      try {
        tunnel = await openTunnel({
          target, session, jwk: client.jwk, jkt: client.jkt,
          onClose: (w) => { tunnel = null; if (!closed) onLost(lostNote ? `${w}; ${lostNote}` : w); },
        });
      } catch (e) {
        r.noRetry = e?.kind === "config";
        return e?.message ?? String(e);
      }
      if (closed) {
        tunnel.close();
        return "closed";
      }
      client.nonce = tunnel.nonce;
      return null;
    };
    const bind = async () => {
      if (!tunnel) {
        const failed = await open();
        if (failed) {
          kernel.notReadyNote = NOT_CONNECTED;
          r.failed = failed;
          return false;
        }
      }
      for (let i = 0; i < BIND_TRIES && !kernel.ready && !kernel.closed; i++) await kernel.start();
      kernel.notReadyNote = kernel.ready ? null : NOT_CONNECTED;
      r.failed = kernel.ready ? null : why || "the kernel on your computer did not start";
      return kernel.ready;
    };
    const r = {
      kernel,
      gateway: null,
      failed: null,
      hint: null,
      noRetry: false,
      retry: bind,
      get tunnel() { return tunnel; },
      close() {
        closed = true;
        off();
        kernel.close();
        tunnel?.close();
        tunnel = null;
      },
    };
    await bind();
    return r;
  };
}

/**
 * The relayed runner's start: the kernel of one of your enrolled computers, through the relay's kernel page leg
 * (relay-tunnel.js).  No code and no session: the site's session and the account's enrollment of that computer are
 * what the relay checks, and the runner pairs with this page's key.  `legUrl(remoteId)`: the leg's URL (pageLegUrl);
 * `WebSocket`, `helloMs`, `origin`: tests.
 */
export function relayedStarter({ legUrl, WebSocket, helloMs, origin } = {}) {
  return tunnelStarter({
    // (the runner keeps one kernel page: a newer one replaces this one, and this leg just ends)
    lostNote: RELAYED.maybeReplaced,
    openTunnel: ({ target, jwk, jkt, onClose }) => relayTunnel({ url: legUrl(target.remoteId), jwk, jkt, WebSocket, origin, timeoutMs: helloMs, onClose }),
  });
}

/**
 * The host runner's start: the kernel of one of your hosts, over its agent channel (stream-tunnel.js): no relay.
 * `openKernelSocket(target)` resolves to that host's `kernel` stream, shaped as a WebSocket (the page channel
 * library's streamSocket), or rejects; the host channel has authenticated the person, and the gateway behind the
 * stream pairs with this page's key.  Each stream is its own gateway session, so a lost one names no other page.
 * A notebook the page offers to share (remoteSwitch's page.sessionOf) opens its stream as
 * `openKernelSocket(target, {session, title})`, the open meta's (design/shared-kernel-session.md §1): the key of its
 * canonical path and its name as a label (left out when it would be empty).  A path with no canonical form (sessionKey's null) opens a private kernel,
 * as every other notebook does: `openKernelSocket(target)`.  `helloMs`: tests.
 */
export function hostStarter({ openKernelSocket, helloMs } = {}) {
  return tunnelStarter({
    sessionOf: async ({ path, name } = {}) => {
      const key = await sessionKey(path);
      if (key === null) return null;
      // (the name, else the file's name, from the canonical path the key is of (so `a/B.ipynb/.` is `B.ipynb`); a host
      // refuses an empty title, so none is sent then)
      const title = sessionTitle(name) || sessionTitle(canonicalPath(path).split("/").pop());
      return title ? { session: key, title } : { session: key };
    },
    openTunnel: async ({ target, session, jwk, jkt, onClose }) => {
      let socket;
      try {
        socket = await (session ? openKernelSocket(target, session) : openKernelSocket(target));
      } catch (e) {
        throw new PairError(`couldn't open a kernel stream to your host: ${String(e?.message ?? e).slice(0, 120)}`, { kind: "unreachable", sent: false });
      }
      return streamTunnel({ socket, jwk, jkt, onClose, ...(helloMs ? { timeoutMs: helloMs } : {}) });
    },
  });
}

/**
 * The relayed choice on a branch preview (sagebrush.cloud, the "remote-kernel" preview mock): the picker's words and
 * flow, with the simulated gateway of startPreview in place of the relay, so its cells run on a second interpreter in
 * this browser.  The status says so.  Never offered on the site: the page asks for it only with the preview mock on.
 */
export function previewRelayedStarter() {
  let last = null;
  return function startPreviewRelayed(o) {
    if (o.answer) last = o.answer.name;
    const name = `${last ?? "your computer"} (preview: simulated, in this browser)`;
    return startPreview({ ...o, words: (text) => relayedStatusText(name, text) });
  };
}

// ------------------------------------------------------------- one of your CoCalc projects, through the kernel bridge

/** The words for a notebook running in one of your CoCalc projects (web/notebook/cocalc-bridge.js). */
export const COCALC = {
  label: "CoCalc",
  ready: (project) => `CoCalc: ${project} · ready`,
  waiting: "CoCalc: waiting for you to connect a project in the window that opened",
  unsupported: (language) => `a ${language} notebook can't run in CoCalc yet (Python, Sage and R can)`,
};

/** The status line's text for a bridged kernel's status, in the CoCalc project `project`. */
export function cocalcStatusText(project, text) {
  const t = String(text ?? "");
  return /^ready \(remote\)/.test(t) ? COCALC.ready(project) : `${COCALC.label}: ${t}`;
}

/**
 * The CoCalc runner's start, for remoteSwitch (deps.start): the notebook's kernel in one of the person's CoCalc
 * projects, through the kernel bridge (openRelay: the relay window, which the person connects to CoCalc).  `answer`:
 * {language, title} (the notebook's); without one (Retry, Reconnect) the last one's.  The relay window is opened
 * before anything is awaited, so a start called from a click (the picker's, Retry's) may open it.  The kernel runs on
 * the simulated gateway with the bridge's interpreter (startPreview), so the notebook's Run, Stop, Restart and gate
 * are a remote kernel's; a CoCalc session that ends is told to onLost, and Retry is always a fresh connection (a
 * CoCalc kernel's variables don't outlive its session).  `openRelay`: tests.
 */
export function cocalcStarter({ openRelay: open = openRelay } = {}) {
  let last = null; // {language, title}
  return async function startCoCalc({ notebook, answer, onStatus = () => {}, onLost = () => {} }) {
    if (answer) last = { language: String(answer.language ?? "python"), title: answer.title };
    if (!last) throw new Error("choose Run on my CoCalc project again");
    const kernel = BRIDGE.kernelOf[last.language];
    if (!kernel) throw new Error(COCALC.unsupported(last.language));
    const opening = open({ kernel, title: last.title }); // (before any await: the click's pop-up)
    onStatus(COCALC.waiting);
    const conn = await opening;
    const local = bridgeInterpreter(conn.link, { language: last.language });
    let ended = false;
    const theirs = conn.link.onmessage;
    conn.link.onmessage = (m) => {
      theirs(m);
      if (m?.type === "closed" && !ended) {
        ended = true;
        onLost(`the CoCalc connection closed: ${m.reason ?? "closed"}`);
      }
    };
    const project = conn.project || "your project";
    let r;
    try {
      r = await startPreview({ notebook, local, onStatus, words: (text) => cocalcStatusText(project, text) });
    } catch (e) {
      conn.close();
      throw e;
    }
    r.kernel.cocalc = project;
    const close = r.close;
    return Object.assign(r, {
      gateway: null,
      retry: null, // (Retry: a fresh connection, as Reconnect)
      close() {
        ended = true;
        close();
        conn.close();
      },
    });
  };
}

/** The pairing sheet's text (local-kernel plan r2 §6). */
export const PAIR_SHEET = {
  title: "Run on your computer",
  consent: "Code you run will run on your computer, with your files and permissions.",
  how: "Run this in a terminal on this computer. It prints a link: open it, or paste it here.",
  // (one way to run the runner: uvx, which always fetches the newest; every message that names the command names this
  // one, since uvx installs no `sagebrush` command (board's #782 B-1))
  // (one command, uvx: William, Nov 6)
  quickLabel: "This fetches the newest Sagebrush and runs it in its own Python:",
  getUv: "No uv? Install it first: curl -LsSf https://astral.sh/uv/install.sh | sh (or see docs.astral.sh/uv).",
  command: "uvx sagebrush@latest remote --loopback",
  windows: "On Windows, run it in WSL (Windows Subsystem for Linux); this browser pairs with it as usual.",
  paste: "The link (or its pairing code and port)",
  lna: "Your browser may ask to let this site access apps on this device: click Allow.",
  safari: "Safari doesn't let a website connect to programs on your computer. On a Mac, open this page in Chrome, Edge or Firefox. (On an iPhone or iPad every browser is Safari underneath, and running on your computer needs a Mac or PC.)",
  bad: "That isn't the link uvx sagebrush@latest remote --loopback printed.",
  copied: "Copied",
  copy: "Copy",
  allow: "Connect",
  cancel: "Cancel",
};

/**
 * Show the pairing sheet (a real dialog, never connecting by itself: Connect is the person's); resolves to
 * {code, port} or null (Cancel, Escape, closeSheet()).  `prefill`: a link's {code, port}, from ?kpair= .
 */
export function pairSheet(doc = document, prefill = null, userAgent = globalThis.navigator?.userAgent ?? "") {
  closeSheet();
  if (!doc.getElementById("remotedlgcss")) {
    const st = doc.createElement("style");
    st.id = "remotedlgcss";
    st.textContent = CSS;
    doc.head.append(st);
  }
  const el = (tag, text, props = {}) => Object.assign(doc.createElement(tag), text == null ? {} : { textContent: text }, props);
  const dlg = el("dialog", null, { id: "remotedlg" });
  dlg.setAttribute("aria-labelledby", "pairtitle");
  const row = (label, command, copyLabel, note) => {
    const copy = el("button", PAIR_SHEET.copy, { type: "button" });
    copy.setAttribute("aria-label", copyLabel);
    copy.addEventListener("click", () => {
      const cb = globalThis.navigator?.clipboard;
      if (typeof cb?.writeText !== "function") return; // (no clipboard here: nothing is said to have been copied)
      cb.writeText(command).then(() => { said.textContent = PAIR_SHEET.copied; }, () => {});
    });
    const p = el("p", null, { className: "cap" });
    p.append(el("code", command), copy);
    const box = el("div", null, { className: "cmd" });
    box.append(el("div", label, { className: "note" }), p);
    if (note) box.append(el("div", note, { className: "note" }));
    return box;
  };
  const windows = /Windows/.test(userAgent);
  const field = el("input", null, { type: "text", id: "pairlink", autocomplete: "off", spellcheck: false });
  field.setAttribute("aria-label", PAIR_SHEET.paste);
  field.placeholder = PAIR_SHEET.paste;
  if (prefill) field.value = `?kpair=${prefill.code}&kport=${prefill.port}`;
  const said = el("p", "", { className: "note", id: "pairstatus" });
  said.setAttribute("role", "status");
  const safari = /Safari\//.test(userAgent) && !/Chrome\/|Chromium\/|Edg\/|Firefox\//.test(userAgent);
  const ok = el("button", PAIR_SHEET.allow, { className: "primary", id: "pairallow", disabled: safari });
  const no = el("button", PAIR_SHEET.cancel, { id: "paircancel" });
  const acts = el("div", null, { className: "acts" });
  acts.append(no, ok);
  dlg.append(el("h2", PAIR_SHEET.title, { id: "pairtitle" }), el("p", PAIR_SHEET.consent, { className: "preview" }), el("p", PAIR_SHEET.how),
    row(PAIR_SHEET.quickLabel, PAIR_SHEET.command, "Copy the command", PAIR_SHEET.getUv),
    ...(windows ? [el("p", PAIR_SHEET.windows, { className: "note" })] : []), field,
    el("p", safari ? PAIR_SHEET.safari : PAIR_SHEET.lna, { className: "note" }), said, acts);
  doc.body.append(dlg);
  return new Promise((resolve) => {
    let settled = false;
    const sheet = {
      settle(answer) {
        if (settled) return;
        settled = true;
        if (openSheet === sheet) openSheet = null;
        if (dlg.open) dlg.close();
        dlg.remove();
        resolve(answer);
      },
    };
    openSheet = sheet;
    ok.addEventListener("click", () => {
      const v = field.value.trim();
      // (the whole link, or "CODE PORT" as pasted from the runner's two lines)
      const m = /^([A-Za-z2-7]{26})[\s:]+(\d{1,5})$/.exec(v);
      const got = parsePairLink(m ? `?kpair=${m[1]}&kport=${m[2]}` : v);
      if (!got) {
        said.textContent = PAIR_SHEET.bad;
        return;
      }
      sheet.settle(got);
    });
    no.addEventListener("click", () => sheet.settle(null));
    dlg.addEventListener("close", () => sheet.settle(null));
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
    dlg.tabIndex = -1;
    dlg.focus?.();
  });
}

// ------------------------------------------------------------- the switch

/**
 * The page's switch to and from remote compute: at most one connection
 * attempt is current, and only the current one may change anything.  Every
 * attempt takes a new token, with its notebook, before its first await;
 * leave() (the person chose This browser, opened another notebook, or the
 * page replaced the kernel) and every newer attempt end it, pending or not:
 * its sheet is settled as cancelled, and a kernel it binds afterwards is
 * closed, never installed.  After each await, and in its status callback,
 * an attempt does nothing unless it is still current.
 *
 * A connect that fails never switches kernels by itself: the remote kernel
 * is installed unbound (a Run is told NOT_CONNECTED; nothing runs anywhere
 * else), and the status line offers Retry and Switch to browser.  A kernel
 * another tab took over offers Reconnect (a fresh kernel, without the sheet:
 * only for a notebook the person connected in this page) and Switch to
 * browser.  Each offered action belongs to its owner (the attempt, the
 * notebook, the kernel installed) and to that offer: it does nothing unless
 * all of them are still current, checked before it starts anything and
 * again after each await; Retry, Reconnect and Switch are taken once (the
 * offer's actions are disabled while one is pending).
 *
 *   page: {
 *     currentId()       the notebook shown
 *     picked()          the picker's value ("local" | "gpu")
 *     pickLocal()       set the picker to This browser (nothing else)
 *     status(text)      the status line
 *     actions(list)     (optional) the status line's actions: [{label, run, disabled}], [] for none
 *     switchLocal()     (optional) the person's choice of This browser, as the picker does it
 *     reactive()        whether the notebook is reactive (a remote kernel runs only there)
 *     makeLocal()       a fresh interpreter for the simulated gateway
 *     network()         (optional) the simulated network, parseNetwork's
 *     setKernel(k)      make k the shown notebook's kernel
 *     sessionOf(id)     (optional) {path, name} for a notebook a host may share: its project-relative path and its
 *                       name; null (or absent) for a private kernel
 *   }
 * `deps` replaces the sheet, its cancellation, startPreview and unboundPreview (tests).
 */
export function remoteSwitch(page, deps = {}) {
  // (the paired runner is the same switch: its own picker value, sheet, start and words; no preview interpreter)
  const kind = deps.kind ?? "gpu";
  // (the label before each status: a string, or for the relayed choice an object naming the computer chosen now;
  // `sep` between it and the message: ": ", or " · " for the relayed one)
  const label = deps.label ?? "Remote compute (preview)";
  const sep = deps.sep ?? ": ";
  const sheet = deps.sheet ?? (() => connectSheet());
  const cancelSheet = deps.cancelSheet ?? closeSheet;
  const start = deps.start ?? startPreview;
  const unbound = deps.unbound ?? unboundPreview;
  let attempt = 0; // (the current attempt's token; every leave and every new attempt changes it)
  let on = null; // {id, r}: the kernel installed now
  let offerGen = 0; // (the current offer of actions; every offer and every clear changes it)
  const connected = new Set(); // (notebooks the person connected in this page, by the sheet: memory only)
  const network = () => page.network?.() ?? NO_NETWORK;
  const clearActions = () => {
    offerGen++;
    page.actions?.([]);
  };
  // the owner's actions, for as long as the owner and this offer are current
  const offer = (owner, kinds) => {
    const owned = () => owner.attempt === attempt && on?.r === owner.r && page.currentId() === owner.id;
    if (!owned()) return;
    const gen = ++offerGen;
    let pending = false;
    const live = () => gen === offerGen && owned();
    const show = (disabled) => page.actions?.(list.map((a) => ({ ...a, disabled })));
    const act = (label, work) => ({
      label,
      run() {
        // (checked synchronously, before anything starts; taken once)
        if (pending || !live()) return false;
        pending = true;
        show(true);
        work(live).catch(() => {});
        return true;
      },
    });
    const kinds2 = {
      retry: () => act("Retry", async (live) => {
        if (!owner.r.retry) {
          // (a kernel that could not be made: made again, as the person already connected this notebook)
          await sw.connect(owner.id, { again: true });
          return;
        }
        const ok = await owner.r.retry();
        if (!live()) return; // (stale meanwhile: changes nothing)
        if (ok) clearActions();
        else {
          page.status(`${label}${sep}couldn't connect (${owner.r.failed}).${owner.r.hint ? " " + owner.r.hint : ""}`);
          offer(owner, owner.r.noRetry ? ["switch"] : ["retry", "switch"]);
        }
      }),
      reconnect: () => act("Reconnect (a fresh kernel: its variables are lost)", async () => {
        await sw.connect(owner.id, { again: true });
      }),
      switch: () => act("Switch to browser", async () => {
        clearActions();
        if (page.switchLocal) page.switchLocal();
        else {
          sw.leave();
          page.pickLocal();
        }
      }),
    };
    const list = kinds.map((k) => kinds2[k]());
    show(false);
  };
  const sw = {
    get attempt() { return attempt; },
    active: () => on !== null,
    installed: () => on,
    /** End the current attempt and the installed kernel, whatever their state; its actions go. */
    leave() {
      attempt++;
      cancelSheet();
      clearActions();
      if (on) {
        const { r } = on;
        on = null;
        r.close();
      }
    },
    /**
     * Connect the notebook `id`: resolves to the installed {kernel, close, failed} (failed: why it isn't bound,
     * or null) or null (cancelled, superseded).  `again`: Reconnect or Retry, without the sheet, only for a
     * notebook connected by the sheet in this page.
     */
    async connect(id, { again = false } = {}) {
      sw.leave(); // (a newer attempt supersedes any other)
      const mine = attempt;
      const current = () => mine === attempt;
      const live = () => current() && page.currentId() === id && page.picked() === kind;
      // (only the current attempt may touch the picker or the status line)
      const back = (why) => {
        if (!current()) return null;
        attempt++;
        page.pickLocal();
        if (why) page.status(why);
        return null;
      };
      if (!page.reactive()) return back("remote compute runs only in the reactive notebook");
      const skipSheet = again && connected.has(id);
      let answer = null;
      if (!skipSheet) {
        try {
          answer = await sheet();
        } catch (e) {
          return back(`${label}${sep}${e?.message ?? e}`);
        }
        if (!current()) return null; // (superseded: whoever did it settled this sheet and owns the picker)
        if (!answer || !live()) return back();
        connected.add(id); // (the person's Connect, for this notebook, in this page)
      } else if (!live()) return back();
      let r, local = null;
      // (the paired runner: a lost socket offers Retry (pairing again by the remembered session) and This browser)
      let owner = null;
      const onLost = (why) => {
        if (!owner || !current()) return;
        page.status(`${label}${sep}disconnected (${why}).`);
        offer(owner, ["retry", "switch"]);
      };
      try {
        local = deps.noLocal ? null : page.makeLocal();
        r = await start({ notebook: id, shared: page.sessionOf?.(id) ?? null, local, network: network(), answer: skipSheet ? null : answer, onLost, onStatus: (t) => { if (current()) page.status(t); } });
      } catch (e) {
        local?.close?.(); // (the preview interpreter made for it is not leaked)
        if (!live()) return back();
        // (it could not be made at all: installed unbound, so the choice stands and nothing runs elsewhere)
        r = unbound(id, String(e?.message ?? e));
      }
      if (!live()) {
        r.close(); // (a stale bind: closed, never installed)
        return back();
      }
      on = { id, r };
      page.setKernel(r.kernel);
      owner = { attempt: mine, id, r };
      // (another tab took this notebook's kernel: Reconnect, or This browser)
      r.kernel.on?.("lifecycle", (_old, lc) => { if (lc.phase === "moved") offer(owner, ["reconnect", "switch"]); });
      if (r.failed) {
        page.status(`${label}${sep}couldn't connect (${r.failed}).${r.hint ? " " + r.hint : ""}`);
        offer(owner, r.noRetry ? ["switch"] : ["retry", "switch"]);
      } else if (skipSheet) {
        page.status(`${deps.readyText ?? statusText("ready (remote)", network())} · a fresh kernel: earlier variables are gone`);
      }
      return r;
    },
  };
  return sw;
}

// ------------------------------------------------------------- the Connect sheet

const CSS = `
#remotedlg { border: 1px solid var(--line); border-radius: 10px; background: var(--cell); color: var(--fg); padding: 16px 18px; width: min(560px, 92vw); }
#remotedlg::backdrop { background: rgba(0,0,0,.35); }
#remotedlg h2 { margin: 0 0 8px; font-size: 17px; }
#remotedlg .preview { margin: 0 0 10px; padding: 8px 10px; border-radius: 6px; background: var(--code); font-size: 13px; }
#remotedlg ul { margin: 6px 0 10px; padding-left: 20px; font-size: 14px; }
#remotedlg li { margin: 3px 0; }
#remotedlg .cap { display: flex; gap: 8px; align-items: center; font-size: 14px; }
#remotedlg .cap input { width: 5em; font: inherit; }
#remotedlg .note { color: var(--muted); font-size: 12px; margin: 4px 0 12px; }
#remotedlg .acts { display: flex; gap: 8px; justify-content: flex-end; }
#remotedlg #pairlink { width: 100%; box-sizing: border-box; font: inherit; margin: 4px 0; }
#remotedlg .cmd { margin: 4px 0 6px; }
#remotedlg .cmd .note { margin: 0; }
#remotedlg .cmd .cap { align-items: flex-start; }
#remotedlg .cmd code { white-space: pre; overflow-x: auto; min-width: 0; flex: 1; padding-bottom: 2px; }
`;

/** The Connect sheet's text (the plan's §5 consent copy and §9.1 cap field, marked as a preview). */
export const SHEET = {
  title: "Connect remote compute",
  backend: "Backend: simulated, in this browser (later: RunPod (GPU), an SSH host, a cluster)",
  preview: "Preview: this connects to a simulated gateway in this page. Your cells run through the remote kernel's path, approvals included, but execute in this browser. Nothing is sent anywhere, and nothing is billed.",
  intro: "When it is real, connecting gives Sagebrush:",
  points: [
    "full control of the Sagebrush compute space, which all of your account's notebooks share;",
    "code that runs there can read the sandbox's keys;",
    "you can revoke access in CoCalc at any time; new code stops within a few seconds.",
  ],
  approve: "Only the cells you run are sent, each exactly as it is on screen when you run it. A cell that changes before it is sent isn't run.",
  cap: "Proposed spending cap: $",
  capNote: "You'll confirm the cap on CoCalc's page; that's the one that counts.",
  allow: "Connect",
  cancel: "Cancel",
};

// (the sheet shown now: {settle}; a newer sheet, or closeSheet, settles it with null)
let openSheet = null;

/** Settle the Connect sheet shown now, if any, as cancelled (it closes, and its promise resolves to null). */
export function closeSheet() {
  openSheet?.settle(null);
}

/**
 * Show the Connect sheet; resolves to {cap} if the person connects, or null
 * (Cancel, Escape, or a newer sheet or closeSheet() settled it).
 * `doc` is the page's document (tests give their own).
 */
export function connectSheet(doc = document) {
  closeSheet();
  if (!doc.getElementById("remotedlgcss")) {
    const st = doc.createElement("style");
    st.id = "remotedlgcss";
    st.textContent = CSS;
    doc.head.append(st);
  }
  const el = (tag, text, props = {}) => Object.assign(doc.createElement(tag), text == null ? {} : { textContent: text }, props);
  const dlg = el("dialog", null, { id: "remotedlg" });
  dlg.setAttribute("aria-labelledby", "remotetitle");
  const ul = el("ul");
  for (const p of SHEET.points) ul.append(el("li", p));
  const capIn = el("input", null, { type: "number", min: "1", max: "1000", step: "1", value: "10", id: "remotecap" });
  capIn.setAttribute("aria-label", "Proposed spending cap in dollars");
  const cap = el("label", null, { className: "cap" });
  cap.append(SHEET.cap, capIn);
  const ok = el("button", SHEET.allow, { className: "primary", id: "remoteallow" });
  const no = el("button", SHEET.cancel, { id: "remotecancel" });
  const acts = el("div", null, { className: "acts" });
  acts.append(no, ok);
  dlg.append(el("h2", SHEET.title, { id: "remotetitle" }), el("p", SHEET.backend, { className: "note" }), el("p", SHEET.preview, { className: "preview" }), el("div", SHEET.intro), ul, el("p", SHEET.approve), cap, el("p", SHEET.capNote, { className: "note" }), acts);
  doc.body.append(dlg);
  return new Promise((resolve) => {
    // (exactly once: the dialog goes, and the answer is given; a later click or close does nothing)
    let settled = false;
    const sheet = {
      settle(answer) {
        if (settled) return;
        settled = true;
        if (openSheet === sheet) openSheet = null;
        if (dlg.open) dlg.close();
        dlg.remove();
        resolve(answer);
      },
    };
    openSheet = sheet;
    ok.addEventListener("click", () => {
      const n = Number(capIn.value);
      sheet.settle({ cap: Number.isFinite(n) && n >= 1 ? Math.min(1000, Math.floor(n)) : 10 });
    });
    no.addEventListener("click", () => sheet.settle(null));
    dlg.addEventListener("close", () => sheet.settle(null));
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
    // (focus on the text first, not on Connect: Enter doesn't connect)
    dlg.tabIndex = -1;
    dlg.focus?.();
  });
}
