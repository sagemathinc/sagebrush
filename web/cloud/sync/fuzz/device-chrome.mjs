// Phase 2's device (plan-sync-fuzz phase 2 r1 §1): one headless Chrome browser context per device (its own IndexedDB,
// Web Locks and BroadcastChannel), driven over the Chrome DevTools Protocol from here.  The page is the front's
// (front.mjs): it carries the in-page driver, sync-client's SyncDriver (milestone §3), or until then the step-1 shim
// over master's SyncClient (driver-shim.js).  Each driver call is one Runtime.evaluate with the action deadline
// (phase 1 r3 §8: 10 s); a page crash, a hang past the deadline or a thrown error is a DeviceFailure, with the
// page's console tail, never a silent pass.  restart() reloads the page in the same context: memory lost, storage
// kept.  CDP listens on loopback only, on a port the system chooses (a reviewer).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ACTION_MS = 10_000;
export class DeviceFailure extends Error {
  constructor(device, what, why, tail = []) {
    super(`${device}: ${what}: ${why}`);
    Object.assign(this, { device, what, why, tail });
  }
}

/** A CDP connection (flattened sessions) over a WebSocket URL: send(method, params, sessionId), on(event, f). */
export function cdpClient(url, { WebSocket = globalThis.WebSocket } = {}) {
  const u = new URL(url);
  if (u.hostname !== "127.0.0.1") throw new Error("CDP must be on loopback, not " + u.hostname);
  const ws = new WebSocket(url);
  let id = 0;
  const waiting = new Map(), handlers = new Map();
  const opened = new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id != null && waiting.has(m.id)) {
      const { res, rej } = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? rej(new Error(`${m.error.message} (${m.error.code})`)) : res(m.result);
    } else if (m.method) for (const f of handlers.get(m.method) ?? []) f(m.params ?? {}, m.sessionId);
  });
  ws.addEventListener("close", () => { for (const { rej } of waiting.values()) rej(new Error("CDP connection closed")); waiting.clear(); });
  return {
    opened,
    async send(method, params = {}, sessionId) {
      await opened;
      const n = ++id;
      return new Promise((res, rej) => { waiting.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) })); });
    },
    on(method, f) { handlers.set(method, [...(handlers.get(method) ?? []), f]); },
    close() { try { ws.close(); } catch {} },
  };
}

/** Chrome, headless, CDP on 127.0.0.1 at a port the system picks; its own profile directory, removed on close. */
/** Chrome's environment: no session bus and no accessibility bridge, so it never activates at-spi or other dbus
 *  services in the user's session (they'd outlive the run outside its own process session, and on a VM every agent
 *  is the same user: cleanup may kill only the run's own session, never by name; the coordinator, Oct 28). */
const CHROME_ENV = { ...process.env, DBUS_SESSION_BUS_ADDRESS: "disabled:", NO_AT_BRIDGE: "1" };

export async function launchChrome({ chrome = process.env.CHROME ?? "google-chrome", startMs = 20_000 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "sb-fuzz-chrome-"));
  const p = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], env: CHROME_ENV });
  const url = await new Promise((res, rej) => {
    let err = "";
    const t = setTimeout(() => rej(new Error("Chrome didn't start within " + startMs + " ms: " + err.slice(-400))), startMs);
    p.stderr.on("data", (d) => {
      err += d;
      const m = err.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)/);
      if (m) { clearTimeout(t); res(m[1]); }
    });
    p.once("exit", (c) => { clearTimeout(t); rej(new Error("Chrome exited " + c + ": " + err.slice(-400))); });
  });
  const cdp = cdpClient(url);
  await cdp.opened;
  return {
    cdp, pid: p.pid,
    async close() {
      cdp.close();
      p.kill("SIGKILL");
      await new Promise((r) => (p.exitCode != null ? r() : p.once("exit", r)));
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}

/** One device: a browser context entered through the front for an account, its page carrying window.__driver. */
export class ChromeDevice {
  constructor({ cdp, front, account, name, transcript, actionMs = ACTION_MS }) {
    Object.assign(this, { cdp, front, account, name, transcript, actionMs });
    this.tail = [];
    this.crashed = null;
  }
  log(rec) { this.transcript?.write({ device: this.name, ...rec }); }
  async start() {
    const { browserContextId } = await this.cdp.send("Target.createBrowserContext", { disposeOnDetach: true });
    this.contextId = browserContextId;
    const entry = this.front.enter(this.account);
    this.ctx = entry.id;
    const { targetId } = await this.cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await this.cdp.send("Target.attachToTarget", { targetId, flatten: true });
    Object.assign(this, { targetId, sessionId });
    const mine = (s) => s === sessionId;
    this.cdp.on("Runtime.consoleAPICalled", (p, s) => mine(s) && this.keep(`console.${p.type}: ` + (p.args ?? []).map((a) => a.value ?? a.description ?? "").join(" ")));
    this.cdp.on("Runtime.exceptionThrown", (p, s) => mine(s) && this.keep("exception: " + (p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? "?")));
    this.cdp.on("Inspector.targetCrashed", (_p, s) => { if (mine(s)) { this.crashed = "the page crashed"; this.keep("CRASH"); } });
    await this.send("Runtime.enable");
    await this.send("Page.enable");
    await this.send("Page.navigate", { url: entry.url });
    await this.ready("start");
    this.log({ t: "device.start", ctx: this.ctx, account: this.account });
  }
  keep(line) {
    this.tail.push(String(line).slice(0, 300));
    if (this.tail.length > 50) this.tail.shift();
  }
  send(method, params) { return this.cdp.send(method, params, this.sessionId); }
  /** The page's driver is up (the front's redirect, the page's load, the driver's own ready flag), within the deadline. */
  async ready(what) {
    const t0 = Date.now();
    for (;;) {
      if (this.crashed) throw new DeviceFailure(this.name, what, this.crashed, this.tail);
      const r = await this.send("Runtime.evaluate", { expression: "!!(window.__driver && window.__driver.ready)", returnByValue: true }).catch(() => null);
      if (r?.result?.value === true) return;
      if (Date.now() - t0 > this.actionMs) throw new DeviceFailure(this.name, what, `the driver wasn't ready within ${this.actionMs} ms`, this.tail);
      await new Promise((r2) => setTimeout(r2, 50));
    }
  }
  /** One driver call: window.__driver[method](...args), awaited, by value, within the action deadline. */
  async call(method, ...args) { return this.callWithin(this.actionMs, method, ...args); }
  /** one call within `ms` (quiesce's own timeout plus a margin: the plan's Tq, 60 s, is longer than an action's 10 s) */
  async callWithin(ms, method, ...args) {
    if (this.crashed) throw new DeviceFailure(this.name, method, this.crashed, this.tail);
    const expression = `window.__driver[${JSON.stringify(method)}](...${JSON.stringify(args)})`;
    let timer;
    const deadline = new Promise((_, rej) => { timer = setTimeout(() => rej(new DeviceFailure(this.name, method, `no answer within ${ms} ms`, this.tail)), ms); });
    try {
      const r = await Promise.race([this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), deadline]);
      if (r.exceptionDetails) {
        const d = r.exceptionDetails.exception?.value ?? r.exceptionDetails.exception?.description ?? r.exceptionDetails.text;
        // (a driver's typed rejection, such as {unsupported: "2c-4"} or {pending: ...}, is an answer, not a crash)
        if (d && typeof d === "object") return { rejected: d };
        throw new DeviceFailure(this.name, method, "threw: " + String(d).slice(0, 300), this.tail);
      }
      this.log({ t: "device.call", method, ok: true });
      return r.result?.value;
    } finally {
      clearTimeout(timer);
    }
  }
  connect() { return this.call("connect"); }
  disconnect(opts) { return this.call("disconnect", opts ?? {}); }
  async restart() {
    await this.send("Page.reload", { ignoreCache: true });
    await this.ready("restart");
    this.log({ t: "device.restart" });
  }
  open(doc, opts) { return this.call("open", doc, opts ?? {}); }
  close(doc) { return this.call("close", doc); }
  edit(doc, op) { return this.call("edit", doc, op); }
  flush(doc) { return this.call("flush", doc); }
  pull(doc) { return this.call("pull", doc); }
  clear(doc) { return this.call("clear", doc); }
  fence(doc, client, target) { return this.call("fence", doc, client, target); }
  detach() { return this.call("detach"); }
  rebind(generation) { return this.call("rebind", generation); }
  value(doc) { return this.call("value", doc); }
  quiesce(timeoutMs = 60_000) { return this.callWithin(Math.max(this.actionMs, timeoutMs + 2000), "quiesce", timeoutMs); }
  events() { return this.call("events"); }
  writeFile(name, text) { return this.call("writeFile", name, text); }
  async dispose() {
    try { await this.cdp.send("Target.disposeBrowserContext", { browserContextId: this.contextId }); } catch {}
    this.log({ t: "device.dispose" });
  }
}
