// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// The Chrome device (device-chrome.mjs) against a fake CDP server on loopback: loopback only; start (a context, a
// target, a flattened session, the driver's ready flag); a call's value; a driver's typed rejection is an answer; a
// thrown error, a hang past the action deadline and a page crash are DeviceFailures with the console tail; restart.
//   node web/cloud/sync/fuzz/test-device-chrome.mjs        (ws from core's web/site, for the fake server)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ChromeDevice, DeviceFailure, cdpClient } from "./device-chrome.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.SITE_PKG ?? join(here, "../../../site/package.json"));
const { WebSocketServer } = require("ws");
let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) failures++, console.log("FAIL", what); };

// ---- the fake CDP: one browser socket, flattened sessions, a scripted page
const calls = [];
let ready = false;
const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
await new Promise((r) => wss.once("listening", r));
wss.on("connection", (ws) => ws.on("message", (d) => {
  const m = JSON.parse(String(d));
  calls.push(m);
  const reply = (result) => ws.send(JSON.stringify({ id: m.id, result, ...(m.sessionId ? { sessionId: m.sessionId } : {}) }));
  const ev = (method, params) => ws.send(JSON.stringify({ method, params, sessionId: "s1" }));
  switch (m.method) {
    case "Target.createBrowserContext": return reply({ browserContextId: "c1" });
    case "Target.createTarget": return reply({ targetId: "t1" });
    case "Target.attachToTarget": return reply({ sessionId: "s1" });
    case "Page.navigate": ready = true; return reply({});
    case "Page.reload": ready = false; setTimeout(() => (ready = true), 100); return reply({});
    case "Runtime.evaluate": {
      const e = m.params.expression;
      if (e.startsWith("!!(window.__driver")) return reply({ result: { type: "boolean", value: ready } });
      if (e.includes('["connect"]')) { ev("Runtime.consoleAPICalled", { type: "log", args: [{ value: "connected" }] }); return reply({ result: { value: { ok: true } } }); }
      if (e.includes('["value"]')) return reply({ result: { value: { json: "[]" } } });
      if (e.includes('["clear"]')) return reply({ result: {}, exceptionDetails: { text: "Uncaught", exception: { type: "object", value: { unsupported: "2c-4" } } } });
      if (e.includes('["edit"]')) return reply({ result: {}, exceptionDetails: { text: "Uncaught", exception: { type: "object", description: "Error: boom" } } });
      if (e.includes('["flush"]')) return; // never answered: a hang
      if (e.includes('["quiesce"]')) { setTimeout(() => reply({ result: { value: { ok: true } } }), 700); return; } // settles after 700 ms
      if (e.includes('["pull"]')) { ev("Inspector.targetCrashed", {}); return; }
      return reply({ result: { value: null } });
    }
    default: return reply({});
  }
}));
const URL_ = `ws://127.0.0.1:${wss.address().port}/devtools/browser/fake`;

// 1. loopback only
let threw = null;
try { cdpClient("ws://10.0.0.5:9222/devtools/browser/x"); } catch (e) { threw = e; }
ok(threw && /loopback/.test(threw.message), "a CDP URL off loopback is refused");

// 2. start, a call, typed rejection, thrown error
const cdp = cdpClient(URL_);
await cdp.opened;
const recs = [];
const front = { enter: (account) => ({ id: "0123456789abcdef", url: "http://127.0.0.1:1/__ctx/0123456789abcdef", account }) };
const d = new ChromeDevice({ cdp, front, account: "acct-a", name: "dev0", transcript: { write: (r) => recs.push(r) }, actionMs: 400 });
await d.start();
ok(d.contextId === "c1" && d.sessionId === "s1" && calls.some((c) => c.method === "Page.navigate" && c.params.url.endsWith("/__ctx/0123456789abcdef")), "start: its own context, a flattened session, the front's entry URL");
ok(calls.filter((c) => c.method === "Runtime.evaluate").every((c) => c.sessionId === "s1"), "every page call goes to the device's session");
ok(JSON.stringify(await d.connect()) === '{"ok":true}', "a call returns the driver's value");
ok(d.tail.some((l) => /console\.log: connected/.test(l)), "the page's console is kept in the tail");
const rej = await d.clear("doc1");
ok(rej?.rejected?.unsupported === "2c-4", "a typed rejection ({unsupported}) is an answer, not a failure");
let f = null;
try { await d.edit("doc1", { kind: "kernel", value: "x" }); } catch (e) { f = e; }
ok(f instanceof DeviceFailure && /threw: Error: boom/.test(f.why), "a thrown error is a DeviceFailure");

// 3. a hang past the action deadline; quiesce's own deadline is its timeout plus a margin, not the action's
f = null;
const t0 = Date.now();
try { await d.flush("doc1"); } catch (e) { f = e; }
ok(f instanceof DeviceFailure && /no answer within 400 ms/.test(f.why) && Date.now() - t0 < 1500, "a hang fails at the action deadline: " + f?.why);
const q = await d.quiesce(1000).catch((e) => e);
ok(q?.ok === true, "a quiesce that settles after 700 ms, past the 400 ms action deadline, is within its own (1000 + 2000 ms): " + JSON.stringify(q?.why ?? q));

// 4. restart keeps the context, waits for the driver again
await d.restart();
ok(calls.some((c) => c.method === "Page.reload") && !calls.some((c) => c.method === "Target.createBrowserContext" && calls.indexOf(c) > 5), "restart: a reload in the same context, ready again");

// 5. a crash: that call and every later one fail, with the tail
f = null;
try { await d.pull("doc1"); } catch (e) { f = e; }
const f2 = await d.value("doc1").then(() => null, (e) => e);
ok(f instanceof DeviceFailure && f2 instanceof DeviceFailure && /crashed/.test(f2.why) && f2.tail.includes("CRASH"), "a crash fails this call (" + f?.why + ") and every later one");

await d.dispose();
ok(calls.some((c) => c.method === "Target.disposeBrowserContext" && c.params.browserContextId === "c1"), "dispose ends the device's context");
cdp.close();
wss.close();
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} pass`);
process.exit(failures ? 1 : 0);
