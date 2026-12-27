// (tests) The Agents page in headless Chromium with paired hosts over a real relay that can be far away: what the suites
// of the ways to a host share.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { browserCall, deadline, notYet, socketOpen } from "../test-deadline.mjs";
import { plainBox } from "./plain-box.mjs";
import { startHost } from "../../host/src/main.ts";
import { openAdmission } from "../../host/src/relay/admission.ts";
import { startRelay } from "../../host/src/relay/relay.ts";
import { slowWay } from "./slow-way.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The built site as the internet has it: https, at `name`, which Chromium takes for a public address (so its rules about
 *  this device and this network hold), with a relay of its own at /relay, whose sockets go to `relayPort`. */
function publicSite(name, dir, pagePort, relayPort) {
  const key = join(dir, "key.pem"), cert = join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", `/CN=${name}`, "-addext", `subjectAltName=DNS:${name}`], { stdio: "ignore" });
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1", tls: { key: Bun.file(key), cert: Bun.file(cert) },
    async fetch(req, srv) {
      const u = new URL(req.url);
      if (u.pathname.startsWith("/relay/")) return srv.upgrade(req, { data: { to: `ws://127.0.0.1:${relayPort()}${u.pathname.slice(6)}${u.search}` } }) ? undefined : new Response("a WebSocket", { status: 426 });
      if (u.pathname === "/api/share/me") return Response.json({ account_id: "7e57d5d5-0000-4ccc-8ccc-7e57d5d5d5d6", relay: "self" }, { headers: { "cache-control": "no-store" } });
      const r = await fetch(`http://127.0.0.1:${pagePort}${u.pathname}${u.search}`, { redirect: "manual" });
      return new Response(r.body, { status: r.status, headers: r.headers });
    },
    websocket: {
      maxPayloadLength: 1 << 20,
      open(ws) {
        const up = new WebSocket(ws.data.to), early = (ws.data.early = []);
        up.binaryType = "arraybuffer"; ws.data.up = up;
        up.onopen = () => { for (const m of early.splice(0)) up.send(m); };
        up.onmessage = (e) => ws.send(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
        up.onclose = (e) => { try { ws.close(e.code === 1005 || e.code === 1006 ? 1011 : e.code, e.reason); } catch {} };
        up.onerror = () => {};
      },
      message(ws, m) { const { up, early } = ws.data; if (up.readyState === 1) up.send(m); else early.push(m); },
      close(ws) { try { ws.data.up.close(); } catch {} },
    },
  });
  return { stop: () => server.stop(true), args: [`--host-resolver-rules=MAP ${name}:443 127.0.0.1:${server.port}`, `--ip-address-space-overrides=127.0.0.1:${server.port}=public`, "--ignore-certificate-errors"] };
}

/** Run `suite(K)` with a page, a relay `ms` away from it each way, and the count of its rows; then it all goes. */
export async function hostPage(name, { ms = 100, chromeArgs = [], /** the page is https, at this name, as from the internet (publicSite) */ site }, suite) {
  const here = dirname(fileURLToPath(import.meta.url));
  let fails = 0, checks = 0, code = 1, server;
  const ok = (id, cond, msg, detail) => {
    checks++;
    if (!cond) fails++;
    console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
    return !!cond;
  };
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = site ? `https://${site}` : `http://127.0.0.1:${port}`;
  const profile = mkdtempSync(join(tmpdir(), "sb-hostpage-")), home = mkdtempSync(join(tmpdir(), "sb-hosthome-"));
  let far;
  const pub = site ? publicSite(site, home, port, () => far.port) : null;
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...(pub?.args ?? []), ...chromeArgs, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  mkdirSync(join(home, "work"), { recursive: true });
  process.env.STUB_LOG = join(home, "stub.log");
  const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  // (its origin is what a host signs for: the port has to be known first)
  const probe = startRelay({ origin: "ws://127.0.0.1:1", port: 0, admit: openAdmission }), rport = probe.port;
  probe.stop();
  const relayUrl = `ws://127.0.0.1:${rport}`, relay = startRelay({ origin: relayUrl, port: rport, admit: openAdmission });
  far = slowWay(rport, ms);
  const logs = [], hosts = [];
  try {
    const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
    let targets;
    for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await socketOpen(cdp);
    let n = 0, pairs = 0, crashed;
    const waiting = new Map(), exceptions = [];
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Inspector.targetCrashed") crashed?.();
      else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    };
    const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const seen = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } return false; };
    const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
    globalThis.look = () => ev(`[document.body.innerText.slice(0, 900), document.querySelector('dialog[open]')?.innerText ?? ''].join(' -- ')`);
    await send("Inspector.enable");
    await send("Runtime.enable");
    await send("Page.enable"); await plainBox(send);
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };
    const CONN = `document.querySelector("#threads .thost .conn")?.classList`, LOG = `(document.querySelector("#log")?.innerText ?? "")`;
    const dlg = `document.querySelector("dialog.host-page-dlg[open]")`, reached = `[...(${dlg}?.querySelectorAll("dd") ?? [])][1]`;
    const said = (h, id) => (h.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message").map((e) => e.params.text);
    const K = {
      ok, ev, seen, until, send, go, home, origin, relay, relayUrl, far, logs, exceptions, sleep, chrome, said,
      // Page.crash need never answer. Navigating before Chrome reports the crash can leave the new page's
      // first request waiting for the old renderer.
      async crash() {
        try {
          await deadline(name, "Inspector.targetCrashed", () => new Promise((resolve) => {
            crashed = resolve;
            cdp.send(JSON.stringify({ id: ++n, method: "Page.crash" }));
          }));
        } finally { crashed = undefined; }
      },
      press: (sel) => ev(`(${sel}.click(), true)`),
      /** what the host's own window says under Details of how it's reached, once it's like `re` (or after `ms`) */
      async way(re = /ms there and back$/, ms = 10000) {
        await K.press(`document.querySelector('#threads .thost[data-key^="host:"] .thost-name')`);
        await until(`!!${dlg}`, 5000);
        await K.press(`${dlg}.querySelector(".hp-details summary")`);
        await seen(`${re}.test(${reached}?.textContent)`, ms);
        const r = await ev(`({ text: ${reached}.textContent, title: ${reached}.title })`);
        await ev(`(${dlg}.close(), true)`);
        return { ...r, ok: re.test(r.text) };
      },
      /** a chat of the host's, shown */
      async chat(h) {
        const { id } = h.chats.create("claude", "A chat");
        await go(`${origin}/agents/?speed=${40 + ++pairs}&chat=${id}`);
        await until(`${CONN}?.contains("on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id)}`);
        return id;
      },
      /** from now on: whatever the list of hosts shows of this one but that it's connected (`away`) */
      listen: () => ev(`(() => { window.away = []; window.ear?.disconnect(); const look = () => { const c = ${CONN}; if (c && !c.contains("on")) window.away.push(String(c)); }; look(); (window.ear = new MutationObserver(look)).observe(document.querySelector("#threads"), { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] }); return true; })()`),
      quiet: () => ev(`window.away.length === 0`),
      /** `n` messages for the chat, one every `ms`: each a turn, with its answer */
      async talk(h, id, word, n, ms) { for (let i = 1; i <= n; i++) { h.chats.send(id, { id: `m-${word}-${i}`, text: `${word} ${i}.` }); await sleep(ms); } },
      /** whether each of them is answered in the chat once, in order (those that waited together have one answer, with all of
       *  them in it) */
      async heard(word, n, ms = 20000) {
        const got = () => ev(`(() => { const c = document.querySelector("#log")?.cloneNode(true); c?.querySelectorAll(".user").forEach((x) => x.remove()); return [...(c?.textContent ?? "").matchAll(/${word} (\\d+)\\./g)].map((m) => Number(m[1])); })()`);
        let r = [];
        const t = Date.now(); while (!(r = await got()).includes(n) && Date.now() - t < ms) await sleep(50);
        // (after much came while it was away, only the chat's end is there: the rest as they scroll up)
        if (r[0] > 1) { while ((r = await got())[0] > 1 && Date.now() - t < ms) { await ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(50); } await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); }
        return { ok: r.join() === Array.from({ length: n }, (_, i) => i + 1).join(), got: r };
      },
      /** written in the chat's box and sent, as a person does */
      async say(text) {
        if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
          const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
          for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
          await seen(`!!document.querySelector("#editor textarea")`, 5000);
        }
        await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
        await send("Input.insertText", { text });
        await sleep(60);
        for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
      },
      /** whether it's there once: at the host and in the chat, or in the box again (what was guidance for a turn that has
       *  ended by the time it could go: host-agents.ts) */
      async once(h, id, text) {
        const count = async () => [said(h, id).filter((x) => x.includes(text)).length, ...(await ev(`[[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes(${JSON.stringify(text)})).length, document.querySelector("#editor").innerText.split(${JSON.stringify(text)}).length - 1]`))];
        let at;
        for (const t = Date.now(); Date.now() - t < 15000; await sleep(100)) { at = await count(); if (at[2] === 1 || (at[0] && at[1] && /stub reply to/.test(await ev(LOG)))) break; }
        await sleep(1000);
        at = await count();
        return { ok: at.join() === "1,1,0" || at.join() === "0,0,1", at };
      },
      host(name, o = {}) {
        const H = startHost({ dir: join(home, `.${name.replace(/\W/g, "-")}`), name, home, work: join(home, "work"), origins: [origin], site: origin, port: 0, relay: { url: relayUrl }, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => logs.push(l), ...o });
        hosts.push(H);
        return H;
      },
      /** another tab of the same browser: to look at, and to press in */
      async tab() {
        const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl), asked = new Map();
        await new Promise((r) => (ws.onopen = r));
        let i = 0;
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (asked.has(m.id)) (asked.get(m.id)(m.result ?? {}), asked.delete(m.id)); else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
        const send = (method, params = {}) => new Promise((r) => { asked.set(++i, r); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
        const seen = async (expr, ms = 10000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
        await send("Runtime.enable"); await send("Page.enable");
        return { send, ev, seen, front: () => send("Page.bringToFront"), async go(url) { await send("Page.navigate", { url }); await sleep(300); await seen(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); }, async close() { await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).catch(() => {}); ws.close(); } };
      },
      record: (h) => ev(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").find((r) => r.id === ${JSON.stringify(h.transport.keys.id)})`),
      /** paired by the far relay, from a link without the host's port */
      async pair(h) {
        const q = new URLSearchParams(h.transport.pairing().query);
        q.delete("port"); q.set("relay", site ? `wss://${site}/relay` : `ws://127.0.0.1:${far.port}`);
        await go(`${origin}/agents/?speed=${20 + ++pairs}#${q}`);
        await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
        await K.press(`document.querySelector('dialog[open] .sb-yes')`);
        const got = await seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(h.transport.keys.id)})`, 15000);
        await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
        return got;
      },
      forget: () => ev(`(localStorage.setItem("sb-hosts-v1", "[]"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`),
    };
    await go(`${origin}/agents/?speed=20&setup=1`);
    await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    await suite(K);
    ok("page-errors", exceptions.length === 0, "no error in the page", exceptions);
    code = fails ? 1 : 0;
  } catch (e) {
    console.log(String(e?.stack ?? e));
    try { console.log("shown:", await globalThis.look?.()); } catch {}
    code = 1;
  } finally {
    console.log(fails || code ? `${name}: ${fails} of ${checks} FAILED${code && !fails ? " (stopped early)" : ""}` : `${name}: all ${checks} passed`);
    far.stop(); for (const h of hosts) h.stop(); relay.stop(); pub?.stop();
    chrome.kill(); server.kill();
    for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    process.exit(code);
  }
}
