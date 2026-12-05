// "Run on my CoCalc project": a notebook's kernel in the person's own CoCalc project, through their own CoCalc
// session in their own browser (the kernel bridge, its spec agreed with CoCalc: cocalc-kernel-bridge-spec v2-v4).
//
// The notebook page is cross-origin isolated (web/_headers: COOP same-origin), so a cocalc.ai window it opens is
// severed from it.  So the page opens Sagebrush's relay window instead (web/bridge/cocalc.html, served without
// isolation), which opens the CoCalc bridge window on the person's click and holds its MessagePort; the page and the
// relay speak over a BroadcastChannel named by a nonce only they know.  This module is the page's half:
//
//   bridgeInterpreter(link)  an interpreter (worker-kernel.js's execute/interrupt/restart/close) whose cells run in
//                            the CoCalc kernel: the spec's §3 messages, sent and received through `link`
//                            ({send(msg), onmessage}); the PreviewGateway (remote-ui.js) runs it as a remote kernel's
//                            local interpreter, so the notebook's Run, Stop, Restart and output paths are the
//                            remote kernel's own.
//   openRelay(...)           the relay window and its channel: a link once CoCalc is connected.
//
// What a Python cell needs that the bridge has no silent run for (forget, seed: spec v2 B2) goes before its code,
// as statements that bind no name of their own.  Cell-local `_` names (mangle) are not rewritten on this kernel.

export const BRIDGE = {
  option: "Run on my CoCalc project",
  relayPath: "/bridge/cocalc/",
  channelPrefix: "sb-bridge-",
  // (spec v2: the kernels the bridge allows, by the notebook's language)
  kernelOf: { python: "python3", sage: "sagemath", r: "ir" },
  closedNote: "\nNot run: the CoCalc connection closed. Reconnect, or switch to This browser.\n",
  displayMax: 768 * 1024, // (one display's JSON, as `sagebrush remote` caps it)
  pingMs: 10000,
  missedPings: 3,
};

/** A nonce: 128 random bits, base64url. */
export function bridgeNonce(crypto = globalThis.crypto) {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SEED = /^[0-9a-fA-F]{64}$/;

/** The statements a Python cell's forget and seed need, run before it (no name of their own is bound). */
export function preamble(opts = {}) {
  const pre = [];
  const forget = Array.isArray(opts.forget) ? opts.forget.filter((n) => typeof n === "string" && NAME.test(n)) : [];
  if (forget.length) pre.push(`(lambda g: [g.pop(n, None) for n in ${JSON.stringify(forget)}])(globals())`);
  if (typeof opts.seed === "string" && SEED.test(opts.seed)) {
    const words = Array.from({ length: 8 }, (_, i) => parseInt(opts.seed.slice(8 * i, 8 * i + 8), 16));
    pre.push(`__import__('random').seed(int('${opts.seed}', 16))`);
    pre.push(`(lambda m: m['numpy.random'].seed(${JSON.stringify(words)}) if 'numpy.random' in m else None)(__import__('sys').modules)`);
  }
  return pre.length ? pre.join("\n") + "\n" : "";
}

function capped(data) {
  const b = data && typeof data === "object" ? data : {};
  let n = 0;
  try {
    n = JSON.stringify(b).length;
  } catch {
    return { "text/plain": String(b["text/plain"] ?? "(an output that could not be shown)") };
  }
  if (n <= BRIDGE.displayMax) return b;
  const plain = typeof b["text/plain"] === "string" ? b["text/plain"].slice(0, 4096) + "\n" : "";
  return { "text/plain": `${plain}(an output of ${n} bytes, over this kernel's limit of ${BRIDGE.displayMax} for one output)` };
}

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

/**
 * An interpreter on the bridge.  `link`: {send(msg), onmessage} (set here), the relay's channel; `language`: the
 * notebook's ("python", "sage", "r"), so a Sage cell's code goes as written to the sagemath kernel.  Each execute is
 * one cell (spec v2: one per execute; the bridge queues them).  The sink is worker-kernel.js's.
 */
export function bridgeInterpreter(link, { language = "python" } = {}) {
  const runs = new Map(); // id -> {sink, t0, error, ename}
  let n = 0;
  let closed = null; // (why, once the bridge closed)
  const end = (id, how, ...args) => {
    const r = runs.get(id);
    if (!r) return;
    runs.delete(id);
    r.sink[how](...args);
  };
  link.onmessage = (m) => {
    if (!m || typeof m !== "object") return;
    const r = typeof m.id === "string" ? runs.get(m.id) : null;
    switch (m.type) {
      case "stream":
        if (r) r.sink.out(String(m.text ?? ""), m.name === "stderr");
        return;
      case "display_data":
      case "execute_result":
      case "update_display_data": // (shown as a new display: the page has no display ids yet)
        if (r) r.sink.display(capped(m.data));
        return;
      case "clear_output":
        if (r) r.sink.clear();
        return;
      case "error":
        if (m.code) return; // (a protocol error, not a cell's: an unsupported type, a bad shape)
        if (r) {
          r.error = true;
          r.ename = String(m.ename ?? "Exception");
          const tb = Array.isArray(m.traceback) && m.traceback.length ? m.traceback.join("\n") : `${r.ename}: ${m.evalue ?? ""}`;
          r.sink.out(tb.replace(ANSI, "") + "\n", true);
        }
        return;
      case "input_request": // (stdin is off: hello's stdin:false; a kernel that asks anyway is answered empty)
        link.send({ type: "input_reply", id: m.id, value: "" });
        return;
      case "done": {
        if (!r) return;
        const ms = Date.now() - r.t0;
        if (m.status === "aborted") return end(m.id, "skipped", { notRun: "skip", note: "Not run: an earlier cell was stopped.\n" });
        const error = m.status === "error" || r.error;
        const ename = m.ename ?? r.ename;
        return end(m.id, "done", ms, { error, ...(error && ename === "KeyboardInterrupt" ? { interrupted: true } : {}) });
      }
      case "closed":
        closed = String(m.reason ?? "closed");
        for (const id of [...runs.keys()]) end(id, "stopped", BRIDGE.closedNote);
        return;
      default:
        return;
    }
  };
  return {
    get closed() { return closed; },
    start() {},
    execute(code, opts, sink) {
      if (closed) return sink.stopped(BRIDGE.closedNote);
      const o = opts ?? {};
      const id = `c${++n}`;
      const sage = o.mode === "sage";
      let src = String(code ?? "");
      // (a Sage cell is the sagemath kernel's to preparse; a Python cell gets its forget and seed first)
      if (!sage && language !== "r") src = preamble(o) + src;
      runs.set(id, { sink, t0: Date.now(), error: false, ename: null });
      sink.start?.();
      link.send({ type: "execute", id, code: src, ...(o.cell ? { cell_id: String(o.cell) } : {}) });
    },
    interrupt() { if (!closed) link.send({ type: "interrupt", id: `i${++n}` }); },
    restart() {
      if (closed) return;
      for (const id of [...runs.keys()]) end(id, "stopped", "");
      link.send({ type: "restart", id: `r${++n}` });
    },
    close() {
      if (!closed) link.send({ type: "close" });
      closed = closed ?? "closed here";
    },
  };
}

/**
 * The relay window and its channel (web/bridge/cocalc/): call it in the click handler of "Run on my CoCalc project"
 * (a pop-up opened from a click is allowed).  `kernel`: the spec's kernel name (BRIDGE.kernelOf); `course`, `title`:
 * the hello's app fields.  Resolves to {link, kernel, project, close()} once the person has connected a project in
 * the CoCalc window, or rejects with the reason (blocked, denied, closed).  `link` is bridgeInterpreter's; its
 * onmessage also gets {type: "closed"} when the relay ends.  `win`, `Channel`, `origin`: tests.
 */
export function openRelay({ kernel = "python3", course, title, cocalc, win = globalThis, Channel = globalThis.BroadcastChannel, origin = globalThis.location?.origin ?? "" } = {}) {
  const n = bridgeNonce();
  // (`cocalc`: tests only; the relay takes it on a loopback host only)
  const relay = win.open(`${origin}${BRIDGE.relayPath}#n=${n}${cocalc ? `&cocalc=${encodeURIComponent(cocalc)}` : ""}`, `sb-relay-${n}`, "popup,width=520,height=420");
  if (!relay) return Promise.reject(new Error("the browser blocked the window: allow pop-ups for this site, then try again"));
  const ch = new Channel(BRIDGE.channelPrefix + n);
  const link = { onmessage: null, send: (msg) => ch.postMessage({ type: "to-bridge", msg }) };
  let settle;
  const result = new Promise((resolve, reject) => (settle = { resolve, reject }));
  let connected = false;
  ch.onmessage = (e) => {
    const m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "relay-ready") ch.postMessage({ type: "hello-page", kernel, course, notebook_title: title });
    else if (m.type === "connected" && !connected) {
      connected = true;
      settle.resolve({ link, kernel: m.kernel, project: m.project, close() { ch.postMessage({ type: "close" }); ch.close(); } });
    } else if (m.type === "from-bridge") link.onmessage?.(m.msg);
    else if (m.type === "closed") {
      if (!connected) settle.reject(new Error(m.reason === "denied" ? "the connection was denied in CoCalc" : `the CoCalc window closed (${m.reason})`));
      else link.onmessage?.({ type: "closed", reason: m.reason });
      ch.close();
    }
  };
  return result;
}
