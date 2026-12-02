// The step-1 in-page driver (plan-sync-fuzz phase 2 r1 §2): window.__driver over master's index-and-files SyncClient,
// with milestone §3's SyncDriver shape, until sync-client's real driver (the PR right after 2c-3) replaces this file.
// Only connect, disconnect, restart (the harness reloads the page), quiesce, events and writeFile (an index op, so a
// mid-ops reset can fire) are real here; every document
// method rejects with a typed {unsupported: "documents"} answer, so a run can never count them as exercised.
// The page loads it as a module beside ws.js, core's web/workspace bundle (as the core sync-client test builds it).
import * as W from "./ws.js";

const events = [];
let w = null, client = null, run = null, status = { state: "off" };
const unsupported = (what) => Promise.reject({ unsupported: "documents", what });

async function workspace() {
  if (!w) w = await W.Workspace.open({ name: "fuzz", mainName: "fuzz-main" });
  return w;
}

window.__driver = {
  ready: false,
  async connect() {
    if (client) return { already: true };
    const ws = await workspace();
    // (the socket is the page's own: the front taps it, and holds the session; nothing secret is in the page)
    client = new W.SyncClient(ws, { origin: location.origin, WebSocket: window.WebSocket });
    client.onStatus((s) => { status = s; events.push({ t: "status", state: s.state, waiting: s.waiting ?? 0 }); });
    run = client.start();
    return { ok: true };
  },
  async disconnect() {
    if (!client) return { already: true };
    await client.stop();
    await run;
    client = run = null;
    return { ok: true };
  },
  /** settled: synced with nothing waiting, within timeoutMs; else a typed rejection naming what's pending */
  async quiesce(timeoutMs = 60_000) {
    const t0 = Date.now();
    for (;;) {
      if (status.state === "synced" && !(status.waiting > 0)) return { ok: true };
      if (Date.now() - t0 > timeoutMs) throw { pending: { state: status.state, waiting: status.waiting ?? 0, reason: status.reason ?? null } };
      await new Promise((r) => setTimeout(r, 50));
    }
  },
  events() { return events.splice(0); },
  /** (step 1 only) an index op: a new file in the workspace, so the client sends an ops frame the front can fault */
  async writeFile(name, text) {
    const ws = await workspace();
    await ws.create("/" + name, { content: new TextEncoder().encode(text) });
    events.push({ t: "wrote", name });
    return { ok: true };
  },
  open: (doc) => unsupported("open " + doc),
  close: (doc) => unsupported("close " + doc),
  edit: (doc) => unsupported("edit " + doc),
  flush: (doc) => unsupported("flush " + doc),
  pull: (doc) => unsupported("pull " + doc),
  clear: (doc) => unsupported("clear " + doc),
  fence: (doc) => unsupported("fence " + doc),
  detach: () => unsupported("detach"),
  rebind: () => unsupported("rebind"),
  value: (doc) => unsupported("value " + doc),
};
window.__driver.ready = true;
