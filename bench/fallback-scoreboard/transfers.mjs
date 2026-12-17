import { once } from "node:events";
import { cdpClient } from "../../web/agent-flows/harness.mjs";
import { pin } from "./common.mjs";

// The opaque fallback frame and its workers can live outside the page target.
// Pause each new target until Network is enabled. Retain only aggregate bytes.
export async function transfers(port) {
  const base = pin().base;
  const signal = AbortSignal.timeout(10000);
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json", { signal })).json();
  const socket = new WebSocket(tabs.find(t => t.type === "page").webSocketDebuggerUrl);
  await once(socket, "open", { signal });
  const attach = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
  let error, bytes, wasm;
  const requests = new Map();
  async function command(method, params, session) {
    const reply = await client.send(method, params, 10000, session);
    if (reply.error) throw Error(reply.error.message);
  }
  async function enable(session) {
    try {
      await command("Network.enable", {}, session);
      await command("Target.setAutoAttach", attach, session);
    } finally {
      if (session) await command("Runtime.runIfWaitingForDebugger", {}, session);
    }
  }
  const client = cdpClient(socket, ({ method, params: p, sessionId }) => {
    if (method === "Target.attachedToTarget")
      enable(p.sessionId).catch(e => { error = e; });
    if (!p?.requestId) return;
    const key = sessionId + ":" + p.requestId;
    if (method === "Network.responseReceived" && p.response.url.startsWith(base))
      requests.set(key, p.response.url.endsWith(".wasm"));
    if (method === "Network.loadingFinished" && requests.has(key)) {
      bytes += p.encodedDataLength;
      wasm ||= requests.get(key);
      requests.delete(key);
    }
  });
  try { await enable(); } catch (e) { socket.close(); throw e; }
  return {
    reset() { bytes = 0; wasm = false; requests.clear(); },
    read() {
      if (error) throw error;
      if (!wasm || requests.size || socket.readyState !== WebSocket.OPEN) throw Error("Incomplete transfer capture");
      return bytes;
    },
    close() { socket.close(); },
  };
}
