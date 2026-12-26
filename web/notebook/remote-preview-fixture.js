// The tests' stand-in for a remote kernel's gateway with a real interpreter behind it: remote-fake.js's in-memory
// gateway, whose runs execute on a local Kernel, over a simulated network ({latency, jitter} in ms, loss 0..1).  It was
// the page's preview (?remote=1) until that was taken out; no page loads it now.
import { RemoteClient } from "./remote-client.js";
import { RemoteKernel } from "./remote-kernel.js";
import { FakeGateway } from "./remote-fake.js";
import { BIND_TRIES, NOT_CONNECTED, sha256Hex } from "./remote-ui.js";

// (the simulated gateway's address: https, as the client requires; never fetched, its fetch is the fake's)
const PREVIEW_BASE = "https://compute.preview.invalid/api/compute/v1";
const NO_NETWORK = Object.freeze({ latency: 0, jitter: 0, loss: 0 });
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
export async function startPreview({ notebook, local, onStatus = () => {}, network = NO_NETWORK }) {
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
    onStatus(statusText(text, network));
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

/** The status line's text for a remote kernel's status (the preview says so, and what network it simulates). */
export function statusText(text, network = NO_NETWORK) {
  const t = String(text ?? "");
  return /^ready \(remote\)/.test(t)
    ? `Remote compute (preview, simulated${networkText(network)}) · ${t.replace(/^ready \(remote\)/, "ready")}`
    : `Remote compute (preview): ${t}`;
}
