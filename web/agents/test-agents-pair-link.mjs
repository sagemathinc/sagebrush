// ci: web-hosts.1 order=54 runner=bun chrome
// A host's pairing link opened in a browser that never chose the Agents page's next UI (page/ui-flag.ts), in headless
// Chromium against the assembled host (host/src/main.ts): the next UI from its first paint, asking to pair; the host
// shown once paired; the next time too. ?ui=classic in the link's own address: the classic page.
// And somebody at work in the classic page, words typed a second before (a message not sent, a Markdown file, a script,
// a notebook), who opens the link in that tab, or in another: all of it is there in the next UI, and in the tab left open.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-pair-link.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`);
};

let server, H;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-pairlink-")), home = mkdtempSync(join(tmpdir(), "sb-agents-plhome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
  const link = () => "#" + H.transport.pairing().query;
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });

  /** A tab of the browser: a new one, or `t`. */
  const newTab = async (t) => {
    for (let i = 0; i < 100 && !t; i++) t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map();
    await new Promise((r) => (cdp.onopen = r));
    let n = 0;
    const T = { exceptions: [] };
    T.send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(J({ id, method, params })); });
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Runtime.exceptionThrown") T.exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === "Page.javascriptDialogOpening") void T.send("Page.handleJavaScriptDialog", { accept: true });
    };
    T.ev = async (expression) => { const r = await T.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    T.until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await T.ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
    T.seen = (expr, ms = 15000) => T.until(expr, ms).catch(() => false);
    T.click = (q) => T.ev(`(document.querySelector(${J(q)}).click(), true)`);
    T.front = () => T.send("Page.bringToFront");
    T.go = async (path) => { await T.send("Page.navigate", { url: origin + path }); await sleep(300); await T.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`); };
    T.close = async () => { cdp.close(); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).catch(() => {}); };
    await T.send("Runtime.enable"); await T.send("Page.enable");
    await T.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    return T;
  };
  const isNext = `document.body.classList.contains("ui-next")`, asked = `!!document.querySelector("dialog[open] .sb-yes")`, side = `document.querySelector("#threads").innerText`;
  const PLAIN = "/agents/?speed=20";
  /** This browser as on a first visit, at the classic page. */
  const fresh = async (T) => {
    await T.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
    await T.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
    await T.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await T.ev(`(sessionStorage.clear(), true)`);
    await T.go(PLAIN);
  };
  const A = await newTab();

  // ---- nothing chosen before
  {
    const early = `[window.__sbFirst?.next === true, performance.getEntriesByName("sb-chats-early").length]`;
    await fresh(A);
    ok("PL-before", !(await A.ev(isNext)), "nothing chosen: the classic page");
    await A.go(`${PLAIN}&ui=classic${link()}`);
    ok("PL-classic", !(await A.ev(isNext)) && (await A.ev(early)).join() === "false,0" && (await A.ev(`localStorage.getItem("sb-ui")`)) === null, "?ui=classic in the link's own address: the classic page", await A.ev(early));
    await fresh(A);
    await A.go(`/agents/${link()}`);
    ok("PL-next", (await A.seen(asked)) && (await A.ev(isNext)), "a pairing link: the next UI, asking to pair", await A.ev(`document.body.className`));
    const e = await A.ev(early);
    ok("PL-first", e[0], "…from its first paint", e);
    ok("PL-early", e[1] === 1, "…its chats read early too", e);
    await A.click("dialog[open] .sb-yes");
    ok("PL-host", await A.seen(`/On lab box/.test(${side}) && !!document.querySelector("#threads .thost .conn.on")`), "…and the host shown once paired", await A.ev(`[${side}, document.querySelector("dialog[open] .sb-hosts-msg")?.textContent]`));
    await A.go(PLAIN);
    ok("PL-kept", (await A.ev(isNext)) && await A.seen(`/On lab box/.test(${side})`), "…and the next time, without the link", await A.ev(`document.body.className`));
  }

  // ---- at work in the classic page
  const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`;
  const file = (T, p) => T.ev(`${REG}?.read(${J(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`); // (nothing while the page still opens)
  const SHOWN = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden && h.getClientRects().length)`;
  const box = `(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText).trim()`;
  const FILES = { "/notes.md": "# Notes\n\nalpha", "/step.py": "x = 1\n", "/calc.ipynb": J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "c1", execution_count: null, metadata: {}, outputs: [], source: ["y = 2"] }] }) };
  const NAMES = Object.keys(FILES);
  /** The file at p beside the chat, from the sidebar, with `word` typed at the end of it, and not waited for. */
  const edit = async (T, p, word) => {
    await T.until(`[...document.querySelectorAll("#side-files-body .frow")].some((r) => r.innerText.includes(${J(p.slice(1))}))`);
    await T.ev(`([...document.querySelectorAll("#side-files-body .frow")].find((r) => r.innerText.includes(${J(p.slice(1))})).click(), true)`);
    if (p.endsWith(".py")) { await T.until(`${SHOWN}?.querySelector("pre.code-view")?.textContent.startsWith("x = 1")`); await T.ev(`(${SHOWN}.querySelector(".mode-toggle").click(), true)`); }
    const field = { md: "textarea", py: "textarea.code-edit", ipynb: ".nb-root .cell textarea" }[p.split(".").at(-1)], block = { md: ".mb-block:last-of-type", ipynb: ".nb-root .cell" }[p.split(".").at(-1)];
    if (block) await T.until(`${SHOWN}?.querySelector(${J(block)})?.getClientRects().length > 0`);
    if (p.endsWith(".md")) {
      const [x, y] = await T.ev(`(() => { const b = [...${SHOWN}.querySelectorAll(".mb-block")].at(-1).getBoundingClientRect(); return [b.x + 60, b.y + b.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await T.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await T.until(`!!${SHOWN}?.querySelector(${J(field)})`);
    await T.ev(`(() => { const t = ${SHOWN}.querySelector(${J(field)}); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await T.send("Input.insertText", { text: word });
  };
  const draft = async (T, words) => {
    if (!(await T.ev(`!!document.querySelector("#editor textarea")`))) await T.ev(`(document.querySelector("#editor .mb-block").click(), true)`);
    await T.until(`!!document.querySelector("#editor textarea")`);
    await T.ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await T.send("Input.insertText", { text: words });
  };
  /** A chat with a turn, a file of each kind changed, and a message half written, a second ago. */
  const atWork = async (T) => {
    await fresh(T);
    await T.until(`!!${REG}`);
    for (const p of NAMES) await T.ev(`${REG}.create(${J(p)}, new TextEncoder().encode(${J(FILES[p])})).then(() => true)`);
    await T.ev(`(document.querySelector("#new").click(), true)`);
    await draft(T, "sent before the link");
    await T.click("#send");
    await T.until(`document.querySelectorAll("#log .user").length === 1 && document.querySelector("#stop").hidden && !!document.querySelector("#log .turn")`, 30000);
    for (const [i, p] of NAMES.entries()) await edit(T, p, ` typed0${i}`);
    await draft(T, "half a message");
    // (as soon as a person can be at the link: the page stores what's typed 0.3 to 0.7 s after the last key)
    await sleep(1000);
  };
  /** What of it isn't in tab T, by name. */
  const missing = async (T) => {
    const out = [];
    for (const [i, p] of NAMES.entries()) { let t; for (const t0 = Date.now(); Date.now() - t0 < 5000 && !t?.includes(` typed0${i}`); await sleep(100)) t = await file(T, p); if (!t?.includes(` typed0${i}`)) out.push([p, t]); }
    if (!(await T.seen(`${side}.includes("sent before the link")`, 8000))) out.push(["the chat", await T.ev(side)]);
    if (!(await T.seen(`${box} === "half a message" && document.querySelector("#log").innerText.includes("sent before the link")`, 8000))) out.push(["the message", await T.ev(`[${box}, document.querySelector("#log").innerText.slice(0, 200), location.href]`)]);
    return out;
  };
  /** The chat with the message half written, shown (the next UI opens on Home). */
  const toChat = (T) => T.ev(`([...document.querySelectorAll("#threads .thread")].find((t) => t.innerText.includes("sent before the link"))?.click(), true)`);

  // ---- …the link opened in that tab: it changes only what's after the #, so the page stays, with all that's in it
  const NEXT = "dialog[open] .sb-next", tabs = `[...document.querySelectorAll("#artifacts [data-tab]")].map((t) => t.textContent)`;
  const targets = async () => (await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).filter((t) => t.type === "page");
  {
    await atWork(A);
    await A.ev(`(window.wasHere = true, location.hash = ${J(link())}, true)`);
    ok("PL-same-tab", (await A.seen(asked)) && (await A.ev(`window.wasHere === true`)) && !(await A.ev(isNext)), "the link opened in the tab with the classic page: it stays, and asks to pair");
    ok("PL-same-tab-gone", !/pair=/.test(await A.ev(`location.href`)), "…the link out of the address");
    await A.click("dialog[open] .sb-yes");
    ok("PL-same-tab-paired", (await A.seen(`!!document.querySelector(${J(NEXT)})`)) && /Paired with lab box/.test(await A.ev(`document.querySelector("dialog[open]").innerText`)), "paired: it says where the host is", await A.ev(`document.querySelector("dialog[open]")?.innerText`));
    ok("PL-same-tab-next-load", (await A.ev(`localStorage.getItem("sb-ui")`)) === "next", "…and this browser's next load is the next UI, whatever is pressed");
    const was = new Set((await targets()).map((t) => t.id));
    await A.front();
    const [x, y] = await A.ev(`(() => { const r = document.querySelector(${J(NEXT)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await A.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    let t; for (let i = 0; i < 100 && !t; i++) { t = (await targets()).find((q) => !was.has(q.id) && q.url.startsWith(origin)); await sleep(100); }
    ok("PL-same-tab-opens", !!t, "…and opens the new page in a tab of its own", (await targets()).map((q) => q.url));
    const B = await newTab(t);
    ok("PL-same-tab-host", (await B.seen(`${isNext} && /On lab box/.test(${side}) && !!document.querySelector("#threads .thost .conn.on")`)), "…with the host in it", await B.ev(side));
    await toChat(B);
    const b = await missing(B);
    ok("PL-same-tab-work", b.length === 0, "…and the chat, the message half written and the three files' last words", b);
    ok("PL-same-tab-tabs", await B.seen(`${J(NAMES)}.every((p) => ${tabs}.some((t) => t.includes(p.slice(1))))`), "…the files open beside the chat, as they were", await B.ev(tabs));
    await A.front();
    const a = await missing(A);
    ok("PL-same-tab-stays", (await A.ev(`window.wasHere === true && !document.querySelector("dialog[open]")`)) && !(await A.ev(isNext)) && a.length === 0, "the tab the link was opened in: never left, all as it was", a);
    await B.close();
  }

  // ---- …and opened in another tab
  {
    await atWork(A);
    const B = await newTab();
    await B.go(`/agents/${link()}`);
    ok("PL-new-tab", (await B.seen(asked)) && (await B.ev(isNext)), "the link opened in a new tab: the next UI there, asking to pair");
    await B.click("dialog[open] .sb-no");
    await toChat(B);
    const b = await missing(B);
    ok("PL-new-tab-work", b.length === 0, "…the chat, the message half written and the three files' last words there", b);
    await A.front();
    const a = await missing(A);
    ok("PL-new-tab-first", !(await A.ev(isNext)) && a.length === 0, "…and in the first tab, the classic page still, all as it was", a);
    await B.close();
    await A.go(PLAIN);
    await toChat(A);
    const r = await missing(A);
    ok("PL-new-tab-later", (await A.ev(isNext)) && r.length === 0, "…that tab loaded again: the next UI, all of it there", r);
  }
  ok("PL-errors", A.exceptions.length === 0, "no errors on the page", A.exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped):", e?.stack ?? e);
} finally {
  chrome.kill("SIGKILL"); server?.kill("SIGKILL");
  try { await H?.stop?.(); } catch {}
  await sleep(200);
  for (const d of [profile, home]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
