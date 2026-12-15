// ci: web-runner order=409 chrome
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { deadline } from "../test-deadline.mjs";
import { browser, waitForOpen } from "./browser.mjs";
import { serveBuilt } from "./serve.mjs";

test("Plotly shutdown drops a client partway through its next request", async () => {
  const server = await serveBuilt(fileURLToPath(new URL("../", import.meta.url)));
  const { host, hostname, port } = new URL(server.url);
  const client = connect(Number(port), hostname);
  try {
    // The first response proves the server accepted the connection.
    client.write(`GET /_headers HTTP/1.1\r\nHost: ${host}\r\n\r\nGET / HTTP/1.1\r\n`);
    await once(client, "data", { signal: AbortSignal.timeout(5000) });
  } finally {
    try { await server.close(); } finally { client.destroy(); }
  }
});

test("a silent or prematurely closed DevTools socket fails during open", async () => {
  await assert.rejects(waitForOpen({}, 100), /DevTools WebSocket open.*timed out/);
  const ws = {};
  const opening = waitForOpen(ws, 1000);
  queueMicrotask(() => ws.onclose?.());
  await assert.rejects(opening, /WebSocket failed to open/);
});

test("a hung Plotly evaluation and poll both name the step and leave CDP usable", async () => {
  const b = await browser();
  let pending;
  try {
    const expression = "new Promise(() => {})";
    await deadline("Plotly test", "evaluation and poll", async () => {
      await assert.rejects(b.eval(expression, 100), /Runtime.evaluate new Promise.*timed out/);
      await assert.rejects(b.until(expression, 100), /Plotly (until|CDP).*new Promise.*timed out/);
    }, 2000);
    assert.equal(await b.eval("2 + 3"), 5);

    // Closing with a request in flight used to clear its timer and strand the caller.
    pending = b.eval("window.entered = true; " + expression, 2000).catch((e) => e.message);
    assert.equal(await b.eval("window.entered"), true);
  } finally {
    await b.close();
  }
  assert.match(await deadline("Plotly test", "pending evaluation on close", () => pending, 5000), /Runtime.evaluate.*WebSocket closed/);
});
