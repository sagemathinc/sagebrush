// Existing Chromium DevTools tooling, with every request retained across page/worker/SW targets.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deadline, TestTimeout, waitFor } from "../test-deadline.mjs";
import { startChrome } from "../test-port.mjs";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function waitForOpen(ws, timeout) {
  return deadline("Plotly", "DevTools WebSocket open", () => new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = ws.onclose = () => no(new Error("DevTools WebSocket failed to open"));
  }), timeout);
}
export async function browser() {
  const profiles = [], groups = [], events = [], targets = new Map(), targetIds = new Map();
  const launch = () => startChrome(() => {
    const dir = mkdtempSync(join(tmpdir(), "sb-plotly-")); profiles.push(dir); return dir;
  }, (profile) => {
    const p = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      // (Chrome's own component extensions (Google Docs Offline) call home; the campaign counts every origin)
      "--disable-extensions", "--disable-component-extensions-with-background-pages", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
    if (!p.pid) return p;
    p.unref(); // The explicit startup and exit deadlines own the wait.
    groups.push(p.pid);
    if (process.env.SB_TEST_PROCESS_JOURNAL) {
      const stat = (pid) => readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").slice(1).join(") ").split(" ");
      appendFileSync(process.env.SB_TEST_PROCESS_JOURNAL, JSON.stringify({ owner_pid:process.pid, owner_pgid:Number(stat(process.pid)[2]), pgid:p.pid, profile, start_ticks:stat(p.pid)[19] }) + "\n");
    }
    return p;
  }, 30_000, { kill: (p) => { try { process.kill(-p.pid, "SIGKILL"); } catch {} } });
  let started, ws, sequence = 0;
  const waiting = new Map();
  const disconnected = () => {
    for (const reply of waiting.values()) reply({ error: "DevTools WebSocket closed" });
    waiting.clear();
  };
  const close = async () => {
    try {
      disconnected();
      try { ws?.close(); } catch {}
      for (const group of groups) try { process.kill(-group, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
      const child = started?.child;
      if (child) await deadline("Plotly", "Chrome exit", () => new Promise((ok) => {
        if (child.exitCode !== null || child.signalCode !== null) ok();
        else child.once("exit", ok);
      }), 5000);
    } finally {
      for (const dir of profiles) rmSync(dir, { recursive: true, force: true });
    }
  };
  try {
    started = await launch();
    const version = await deadline("Plotly", "DevTools version", async (signal) =>
      (await fetch(`http://127.0.0.1:${started.port}/json/version`, { signal })).json(), 5000);
    ws = new WebSocket(version.webSocketDebuggerUrl);
    await waitForOpen(ws);
    ws.onclose = ws.onerror = disconnected;
    const send = async (method, params = {}, sessionId, timeout = 30_000) => {
      const id = ++sequence;
      const step = params.expression ? `${method} ${params.expression}` : method;
      try {
        return await deadline("Plotly CDP", step, () => new Promise((ok, no) => {
          if (ws.readyState !== WebSocket.OPEN) throw new Error(`DevTools WebSocket closed during ${method}`);
          waiting.set(id, (m) => m.error ? no(new Error(`${method}: ${JSON.stringify(m.error)}`)) : ok(m.result));
          ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
        }), timeout);
      } finally { waiting.delete(id); }
    };
    const attachment = [], attachmentErrors = [];
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id) return waiting.get(m.id)?.(m);
      if (m.method === "Target.attachedToTarget") {
        const { sessionId, targetInfo } = m.params;
        targets.set(sessionId, targetInfo.type);
        targetIds.set(sessionId, targetInfo.targetId);
        const setup = Promise.all([send("Network.enable", {}, sessionId), send("Runtime.enable", {}, sessionId), send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId)]);
        // A worker may not answer domain commands while paused at creation.
        // Dispatch enable first to retain its initial traffic, then release it.
        attachment.push(Promise.all([setup, send("Runtime.runIfWaitingForDebugger", {}, sessionId)]).catch((e) => { attachmentErrors.push(`${targetInfo.type}: ${e.message}`); }));
      }
      if (m.method?.startsWith("Network.") || m.method === "Runtime.exceptionThrown") events.push({ ...m, target_kind: targets.get(m.sessionId) ?? "browser", observed_ms: performance.now() });
    };
    await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    const list = await send("Target.getTargets");
    const page = list.targetInfos.find((t) => t.type === "page");
    const existing = [...targetIds].find(([, id]) => id === page.targetId)?.[0];
    const session = existing ?? (await send("Target.attachToTarget", { targetId: page.targetId, flatten: true })).sessionId;
    targets.set(session, "page");
    await send("Network.enable", {}, session); await send("Runtime.enable", {}, session);
    const evalIn = async (expression, timeout = 60_000) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session, timeout);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
      return r.result?.value;
    };
    const until = (expression, timeout = 90_000) =>
      waitFor("Plotly until", expression, (left) => evalIn(expression, left), timeout);
    return { events, version, groups, async bodyBindings() {
      const result = [];
      for (const e of events.filter((e) => e.method === "Network.responseReceived" && /\/sw[.]js(?:[?]|$)/.test(e.params.response.url))) {
        const headers = Object.fromEntries(Object.entries(e.params.response.headers).map(([k,v]) => [k.toLowerCase(),v]));
        try {
          const r = await send("Network.getResponseBody", { requestId:e.params.requestId }, e.sessionId, 5000);
          const bytes = Buffer.from(r.body, r.base64Encoded ? "base64" : "utf8");
          result.push({url:e.params.response.url,response_id:Number(headers["x-sb-response-id"]),raw_body_bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});
        } catch (error) { if (error instanceof TestTimeout) throw error; result.push({url:e.params.response.url,error:error.message}); }
      }
      return result;
    }, async resourceTimings() {
      const result = [];
      for (const [id, kind] of [...targets]) {
        try {
          const r = await send("Runtime.evaluate", { expression: 'performance.getEntriesByType("resource").map(e => ({url:e.name,encoded_body_bytes:e.encodedBodySize,decoded_body_bytes:e.decodedBodySize,transfer_bytes:e.transferSize,initiator:e.initiatorType,server_response_id:Number(e.serverTiming?.find(t=>t.name==="sbresponse")?.description)}))', returnByValue: true }, id, 5000);
          if (r.result?.value) result.push(...r.result.value.map((e) => ({ ...e, session_id:id, target_kind:kind })));
        } catch (e) { if (e instanceof TestTimeout) throw e; result.push({ target_kind:kind, error:e.message }); }
      }
      return result;
    }, send: (m, p = {}, timeout) => send(m, p, session, timeout), eval: evalIn, until, async attachmentsReady() { await Promise.all(attachment); if (attachmentErrors.length) throw new Error(attachmentErrors.join("; ")); }, close };
  } catch (e) {
    await close();
    throw e;
  }
}
