// The relay window of "Run on my CoCalc project" (web/notebook/cocalc-bridge.js; the kernel bridge spec v2-v4, §2).
// The notebook page is cross-origin isolated, so the CoCalc window it would open is severed from it; this page is
// served without isolation (web/_headers), opens the CoCalc bridge on the person's click, holds its MessagePort, and
// passes messages between it and the notebook over a BroadcastChannel named by the nonce in this page's fragment
// (only the notebook that opened this window knows it).  Closing this window ends the session.

export const COCALC_ORIGINS = ["https://cocalc.ai"];
const PING_MS = 10000;
const MISSED = 3;

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const nonce = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return b64url(b); };

/** The relay, in a page: `doc`, `win` and `origins` are for tests (a fake CoCalc on a loopback origin). */
export function startRelay({ win = window, doc = document, origins = COCALC_ORIGINS } = {}) {
  const frag = new URLSearchParams(win.location.hash.slice(1));
  const relayNonce = frag.get("n") ?? "";
  // (the CoCalc to open: the allowlisted one; on a loopback host only (tests), a loopback CoCalc the fragment names)
  const asked = frag.get("cocalc") ?? "";
  const loopback = /^(localhost|127\.0\.0\.1)$/.test(win.location.hostname) && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(asked);
  const cocalc = origins.includes(asked) || loopback ? asked : origins[0];
  const say = (text) => { doc.querySelector("#status").textContent = text; };
  const button = doc.querySelector("#connect");
  const stop = doc.querySelector("#stop");
  if (!/^[A-Za-z0-9_-]{22,}$/.test(relayNonce)) {
    say("This window was opened without a notebook. Close it, and choose Run on my CoCalc project in a notebook.");
    button.disabled = true;
    return null;
  }
  const page = new BroadcastChannel("sb-bridge-" + relayNonce);
  const post = (m) => page.postMessage(m);
  let config = null; // (the notebook's hello: {kernel, course, notebook_title})
  let bridge = null; // (the CoCalc window)
  let openerNonce = null;
  let port = null;
  let session = null;
  let pinger = null;
  let watcher = null;
  let missed = 0;
  let ended = false;

  const end = (reason) => {
    if (ended) return;
    ended = true;
    clearInterval(pinger);
    clearInterval(watcher);
    try { port?.postMessage({ v: 1, session_id: session, type: "close" }); } catch {}
    port?.close();
    post({ type: "closed", reason });
    say(`Disconnected (${reason}). You can close this window.`);
    button.disabled = true;
    stop.disabled = true;
  };

  page.onmessage = (e) => {
    const m = e.data;
    if (!m || typeof m !== "object" || ended) return;
    if (m.type === "hello-page") {
      config = { kernel: String(m.kernel ?? "python3"), course: m.course ? String(m.course) : undefined, notebook_title: m.notebook_title ? String(m.notebook_title) : undefined };
      button.disabled = false;
      say(`A notebook wants to run on a ${config.kernel} kernel in one of your CoCalc projects. Click Connect to CoCalc to choose the project there.`);
    } else if (m.type === "to-bridge" && port && m.msg && typeof m.msg === "object") {
      port.postMessage({ ...m.msg, v: 1, session_id: session });
    } else if (m.type === "close") {
      end("user_stop");
    }
  };
  post({ type: "relay-ready" });

  button.onclick = () => {
    if (!config || bridge) return;
    openerNonce = nonce();
    bridge = win.open(`${cocalc}/bridge/kernel#n=${openerNonce}&v=1`, "cocalc-bridge", "popup,width=520,height=640");
    if (!bridge) return say("The browser blocked the CoCalc window. Allow pop-ups for this site, then click Connect again.");
    button.disabled = true;
    say("Waiting for CoCalc: choose the project there, and click Allow.");
    watcher = setInterval(() => { if (bridge.closed) end("window_closed"); }, 1000);
  };
  stop.onclick = () => end("user_stop");
  win.addEventListener("beforeunload", () => end("window_closed"));

  win.addEventListener("message", (e) => {
    // (only the CoCalc window this page opened, from its exact origin)
    if (e.origin !== cocalc || e.source !== bridge || ended) return;
    const m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "cocalc-bridge/ready" && !port) {
      bridge.postMessage({ type: "cocalc-bridge/hello", v: 1, nonce: openerNonce, app: { name: "Sagebrush", course: config.course, notebook_title: config.notebook_title }, kernel: config.kernel, stdin: false }, cocalc);
    } else if (m.type === "cocalc-bridge/connected" && !port && e.ports.length === 1 && typeof m.session_id === "string") {
      port = e.ports[0];
      session = m.session_id;
      port.onmessage = (pe) => {
        const msg = pe.data;
        if (!msg || typeof msg !== "object" || msg.session_id !== session) return;
        if (msg.type === "pong") { missed = 0; return; }
        if (msg.type === "ping") { port.postMessage({ v: 1, session_id: session, type: "pong" }); return; }
        if (msg.type === "closed") { post({ type: "from-bridge", msg }); return end(String(msg.reason ?? "closed")); }
        post({ type: "from-bridge", msg });
      };
      port.start?.();
      pinger = setInterval(() => {
        if (++missed > MISSED) return end("peer_gone");
        port.postMessage({ v: 1, session_id: session, type: "ping" });
      }, PING_MS);
      stop.disabled = false;
      const project = m.project_title ?? m.project_id ?? "your project";
      say(`Connected: this notebook runs in CoCalc project ${project} (${m.kernel?.display_name ?? config.kernel}). Keep this window open; Stop or closing it ends the connection.`);
      post({ type: "connected", kernel: m.kernel ?? null, project: String(project) });
    } else if (m.type === "cocalc-bridge/denied") {
      end("denied");
    }
  });
  return { end };
}

// (this page's own start; a test imports the module with globalThis.__SB_RELAY_TEST__ set, and starts it itself)
if (typeof document !== "undefined" && document.querySelector("#status") && !globalThis.__SB_RELAY_TEST__) startRelay();
