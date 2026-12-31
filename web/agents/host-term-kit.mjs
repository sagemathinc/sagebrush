// (tests) The Agents page in headless Chromium with paired hosts over a real relay that can be far away: what the suites
// of a host's terminal share (those of the ways to a host: host-page-kit.mjs).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { openAdmission } from "../../host/src/relay/admission.ts";
import { startRelay } from "../../host/src/relay/relay.ts";
import { slowWay } from "./slow-way.mjs";
import { plainBox } from "./plain-box.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run `suite(K)` with a page, a relay `ms` away from it each way, and the count of its rows; then it all goes. */
export async function hostPage(name, { ms = 100, chromeArgs = [], relayHost = "127.0.0.1" }, suite) {
  const here = dirname(fileURLToPath(import.meta.url));
  let fails = 0, checks = 0, code = 1, server;
  const ok = (id, cond, msg, detail) => {
    checks++;
    if (!cond) fails++;
    console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
    return !!cond;
  };
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  const profile = mkdtempSync(join(tmpdir(), "sb-hostpage-")), home = mkdtempSync(join(tmpdir(), "sb-hosthome-"));
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...chromeArgs, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  mkdirSync(join(home, "work"), { recursive: true });
  Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ ", STUB_LOG: join(home, "stub.log") });
  const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  // (its origin is what a host signs for: the port has to be known first)
  const probe = startRelay({ origin: "ws://127.0.0.1:1", port: 0, admit: openAdmission }), rport = probe.port;
  probe.stop();
  const relayUrl = `ws://${relayHost}:${rport}`, relay = startRelay({ origin: relayUrl, hostname: relayHost === "127.0.0.1" ? "127.0.0.1" : "0.0.0.0", port: rport, admit: openAdmission });
  const far = slowWay(rport, ms), logs = [], hosts = [];
  try {
    const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
    let targets;
    for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((r) => (cdp.onopen = r));
    let n = 0, pairs = 0;
    const waiting = new Map(), exceptions = [];
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    };
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const seen = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
    const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
    globalThis.look = () => ev(`[document.body.innerText.slice(0, 900), document.querySelector('dialog[open]')?.innerText ?? '', document.querySelector('#host-term')?.innerText ?? ''].join(' -- ')`);
    await send("Runtime.enable");
    await send("Page.enable"); await plainBox(send);
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };
    const D = "document.querySelector('#host-term')";
    const text = `[...document.querySelectorAll('#host-term .ht-body:not([hidden]) .xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
    const key = async (k, code, vk, text, modifiers = 0) => { for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(t === "keyDown" && text ? { text } : {}) }); };
    const K = {
      ok, ev, seen, until, send, go, home, origin, relay, relayUrl, far, logs, exceptions, D, text, sleep, chrome,
      has: (re, ms) => seen(`${re}.test(${text})`, ms), screen: () => ev(text),
      way: `(${D}?.querySelector('.ht-way')?.textContent ?? "")`, title: `(${D}?.querySelector('.ht-way')?.title ?? "")`,
      press: (sel) => ev(`(${sel}.click(), true)`),
      key,
      /** a character, as a key pressed */
      ch: (c) => key(c, `Key${c.toUpperCase()}`, c.toUpperCase().charCodeAt(0), c),
      enter: () => key("Enter", "Enter", 13, "\r"), back: () => key("Backspace", "Backspace", 8), ctrl: (c) => key(c, `Key${c.toUpperCase()}`, c.toUpperCase().charCodeAt(0), undefined, 2),
      type: (s) => send("Input.insertText", { text: s }),
      line: async (s) => { await K.type(s); await K.enter(); },
      host(name, o = {}) {
        const H = startHost({ dir: join(home, `.${name.replace(/\W/g, "-")}`), name, home, work: join(home, "work"), origins: [origin], site: origin, port: 0, relay: { url: relayUrl }, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => logs.push(l), ...o });
        hosts.push(H);
        return H;
      },
      record: (h) => ev(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").find((r) => r.id === ${JSON.stringify(h.transport.keys.id)})`),
      /** paired by the far relay, from a link without the host's port */
      async pair(h) {
        const q = new URLSearchParams(h.transport.pairing().query);
        q.delete("port"); q.set("relay", `ws://127.0.0.1:${far.port}`);
        await go(`${origin}/agents/?speed=${20 + ++pairs}#${q}`);
        await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
        await K.press(`document.querySelector('dialog[open] .sb-yes')`);
        const got = await seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(h.transport.keys.id)})`, 15000);
        await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
        return got;
      },
      forget: () => ev(`(localStorage.setItem("sb-hosts-v1", "[]"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`),
      async open() {
        await until(`!!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 20000);
        await K.press(`document.querySelector('.ht-open')`);
        return K.has(/^\$/m, 20000);
      },
      /** every word its bar says from now on: `window.said` */
      listen: () => ev(`(() => { window.said = []; const e = ${D}.querySelector('.ht-say'); new MutationObserver(() => window.said.push(e.textContent)).observe(e, { childList: true, characterData: true, subtree: true }); return true; })()`),
      /** a program that counts to `to`; and whether all of it is on the screen, each number once, in order */
      count: (to, ms) => K.line(`clear; i=0; while [ $i -lt ${to} ]; do i=$((i+1)); printf '%s,' $i; sleep ${ms / 1000}; done; echo; echo F''IN`),
      async counted(to) { await K.has(/^FIN/m, 60000); return (await K.screen()).split("\nFIN")[0].replace(/\n|typed/g, "") === Array.from({ length: to }, (_, i) => `${i + 1},`).join(""); },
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
    far.stop(); for (const h of hosts) h.stop(); relay.stop();
    chrome.kill(); server.kill();
    for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    process.exit(code);
  }
}
