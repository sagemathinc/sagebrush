// ci: web-hosts.1 order=54 runner=bun chrome
// A host's pairing link opened in a browser that had asked for the old Agents page (?ui=old, page/ui-flag.ts; "classic"
// here), in headless Chromium against the assembled host (host/src/main.ts): the new page from its first paint, asking to
// pair; the host shown once paired; the next time too. ?ui=old in the link's own address: the old page. Which links do that:
// a table of them, for each of the three that decide it.
// And somebody at work in the classic page, words typed a second before (a message not sent, a Markdown file, a script,
// a notebook), who opens the link in that tab, or in another: all of it is there in the next UI, and in the tab left open.
// A sign-out in another tab: the host's name goes from the classic page's word of the pairing.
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
let fails = 0, checks = 0, last = "none";
/** How long the browser may take for one answer: more than any wait of a check here. */
const ANSWER_S = 60;
/** A request without what's a secret in it: the end of a link, with a pairing's one-time code, is never printed. */
const asText = (params) => J(params).replace(/(https?:[^"#\s]*)#[^"\s]*/g, "$1#…").replace(/\b(pair|key)=[^&"\s]*/g, "$1=…").slice(0, 300);
const ok = (id, cond, msg, detail) => {
  checks++;
  last = id;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`);
};

let server, H;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-pairlink-")), home = mkdtempSync(join(tmpdir(), "sb-agents-plhome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
/** What the suite started, ended. */
const tidy = async () => {
  chrome.kill("SIGKILL"); server?.kill("SIGKILL");
  try { await H?.stop?.(); } catch {}
  await sleep(200);
  for (const d of [profile, home]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
};
/** The browser doesn't answer any more: that's the suite's end, said here, whoever was waiting for it (a wait that asks
 *  again and again would take it for "not yet", and a request made on the side has nobody waiting). */
let ending = false;
const lost = (what) => {
  if (ending) return;
  ending = true;
  console.log(`FAIL (stopped): ${what} (the last check: ${last})`);
  void tidy().finally(() => process.exit(1));
};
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
    const opening = setTimeout(() => lost(`the browser hasn't opened the connection to a tab in ${ANSWER_S} s`), ANSWER_S * 1000);
    let n = 0, closed = false;
    cdp.onclose = () => { clearTimeout(opening); if (!closed) lost("the browser ended the connection to a tab"); };
    await new Promise((r) => (cdp.onopen = r));
    clearTimeout(opening);
    const T = { exceptions: [], me: null };
    // (an answer that doesn't come is said, with what was asked: the browser can drop one, and the suite would wait for good)
    T.send = (method, params = {}) => new Promise((r) => {
      const id = ++n, late = setTimeout(() => lost(`the browser hasn't answered in ${ANSWER_S} s: ${method} ${asText(params)}`), ANSWER_S * 1000);
      waiting.set(id, (v) => { clearTimeout(late); r(v); });
      cdp.send(J({ id, method, params }));
    });
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Runtime.exceptionThrown") T.exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      // (the site's accounts, once asked for: who is signed in, as T.me says)
      else if (m.method === "Fetch.requestPaused") {
        const out = /logout/.test(m.params.request.url);
        if (out) T.me = null;
        void T.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: T.me || out ? 200 : 401, responseHeaders: [{ name: "content-type", value: "application/json" }], body: btoa(J(T.me ?? {})) });
      } else if (m.method === "Page.javascriptDialogOpening") void T.send("Page.handleJavaScriptDialog", { accept: true });
    };
    T.ev = async (expression) => { const r = await T.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    T.until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await T.ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
    T.seen = (expr, ms = 15000) => T.until(expr, ms).catch(() => false);
    T.click = (q) => T.ev(`(document.querySelector(${J(q)}).click(), true)`);
    T.front = () => T.send("Page.bringToFront");
    T.go = async (path) => { await T.send("Page.navigate", { url: origin + path }); await sleep(300); await T.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`); };
    /** `url` as a person opens it in this tab: the browser loads it, or only goes to its fragment. */
    T.open = (path) => T.send("Page.navigate", { url: origin + path });
    /** Every answer still to come is here (or the suite has ended for the want of one): asked before a tab closes, or the
     *  suite ends, so that none is missed. */
    T.settled = async () => { while (waiting.size) await sleep(20); };
    T.close = async () => { await T.settled(); closed = true; cdp.close(); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).catch(() => {}); };
    await T.send("Runtime.enable"); await T.send("Page.enable");
    await T.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    return T;
  };
  const isNext = `document.body.classList.contains("ui-next")`, asked = `!!document.querySelector("dialog[open] .sb-yes")`, side = `document.querySelector("#threads").innerText`;
  const PLAIN = "/agents/?speed=20";
  /** This browser with nothing in it but that the classic page was asked for, at it. */
  const fresh = async (T) => {
    await T.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
    await T.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
    await T.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await T.ev(`(sessionStorage.clear(), localStorage.setItem("sb-ui", "classic"), true)`);
    await T.go(PLAIN);
  };
  const A = await newTab();

  // ---- the classic page asked for before
  {
    const early = `[window.__sbFirst?.next === true, performance.getEntriesByName("sb-chats-early").length]`;
    await fresh(A);
    ok("PL-before", !(await A.ev(isNext)), "asked for before: the classic page");
    for (const ui of ["old", "classic"]) {
      await A.ev(`(localStorage.removeItem("sb-ui"), true)`);
      await A.go(`${PLAIN}&ui=${ui}${link()}`);
      ok("PL-classic", !(await A.ev(isNext)) && (await A.ev(early)).join() === "false,0" && (await A.ev(`localStorage.getItem("sb-ui")`)) === "classic", `?ui=${ui} in the link's own address: the classic page`, await A.ev(early));
    }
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

  // ---- …the link opened in that tab, at the link's own address: only what's after the # changes, so the page stays, with
  // all that's in it
  const NEXT = "dialog[open] .sb-next", tabs = `[...document.querySelectorAll("#artifacts [data-tab]")].map((t) => t.textContent)`;
  const targets = async () => (await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).filter((t) => t.type === "page");
  {
    await atWork(A);
    await A.ev(`(window.wasHere = true)`);
    await A.open(PLAIN + link());
    ok("PL-same-tab", (await A.seen(asked)) && (await A.ev(`window.wasHere === true`)) && !(await A.ev(isNext)), "the link opened in the tab with the classic page: it stays, and asks to pair");
    ok("PL-same-tab-gone", !/pair=/.test(await A.ev(`location.href`)), "…the link out of the address");
    await A.click("dialog[open] .sb-yes");
    ok("PL-same-tab-paired", (await A.seen(`!!document.querySelector(${J(NEXT)})`)) && /Paired with lab box/.test(await A.ev(`document.querySelector("dialog[open]").innerText`)), "paired: it says where the host is", await A.ev(`document.querySelector("dialog[open]")?.innerText`));
    ok("PL-same-tab-next-load", (await A.ev(`localStorage.getItem("sb-ui")`)) === null, "…and this browser's next load is the next UI, whatever is pressed");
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
  // ---- …and in that tab, at another address than the link's: the browser loads the link's page in its place
  {
    await atWork(A);
    await A.ev(`(window.wasHere = true)`);
    await A.open(`/agents/${link()}`);
    ok("PL-other-address", (await A.seen(asked)) && (await A.ev(`!window.wasHere && ${isNext}`)), "the link opened over the classic page at another address: the next UI in its place, asking to pair");
    await A.click("dialog[open] .sb-no");
    await toChat(A);
    const a = await missing(A);
    ok("PL-other-address-work", a.length === 0, "…with what the classic page had stored: the chat, the message half written, the three files' last words", a);
  }

  // ---- a sign-out in another tab, or somebody else signed in there: what's said of a pairing, with the host's name, goes
  {
    const accounts = (T) => T.send("Fetch.enable", { patterns: ["*/api/share/me*", "*logout*"].map((urlPattern) => ({ urlPattern })) });
    const B = await newTab();
    A.me = B.me = { name: "Ada", email: "ada@example.com", account_id: "acct-1" };
    await accounts(A); await accounts(B);
    await fresh(A);
    await B.go(`${PLAIN}&ui=next`); // (the page with the account in it)
    await B.until(`!!document.querySelector("#acctslot .sbacct-btn")`);
    await A.open(PLAIN + link());
    await A.until(asked);
    await A.click("dialog[open] .sb-yes");
    const named = `[...document.querySelectorAll("dialog, #toast:not([hidden])")].some((d) => /lab box/.test(d.innerText + d.textContent))`;
    ok("PL-out-had", await A.seen(`!!document.querySelector(${J(NEXT)}) && ${named}`), "paired in the classic page, signed in: it says so, with the host's name", await A.ev(`document.querySelector("dialog[open]")?.innerText`));
    A.me = null;
    await B.ev(`(window.wasHere = true, document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu button")].find((b) => b.textContent === "Sign out").click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child").click(), true)`);
    ok("PL-out", await A.seen(`localStorage.getItem("sb-hosts-v1") === null && !document.querySelector(${J(NEXT)}) && !${named}`, 5000), "signed out in another tab: the name is gone from this one", await A.ev(`[localStorage.getItem("sb-hosts-v1"), document.querySelector("dialog")?.textContent]`));

    // (a link of a host this browser knows: asked about by its name. The page that signed out loads itself again, and that is
    //  waited for: sent elsewhere at that moment, Chrome 159 may never answer)
    await B.until(`!window.wasHere && document.readyState === "complete"`);
    // (…then off the app: a page there loads again as the storage is emptied, and its address asks for the next UI)
    await B.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
    await B.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
    A.me = B.me = { name: "Ada", email: "ada@example.com", account_id: "acct-1" };
    await fresh(A);
    await A.open(PLAIN + link());
    await A.until(asked);
    await A.click("dialog[open] .sb-yes");
    if (!(await A.seen(`!!document.querySelector("dialog[open] .sb-stay")`))) throw new Error(await A.ev(`document.querySelector("dialog[open]")?.innerText`));
    await A.click("dialog[open] .sb-stay");
    await A.open(PLAIN + link());
    ok("PL-other-had", await A.seen(`${asked} && ${named}`), "a link of a host known here: its name in the question", await A.ev(`document.querySelector("dialog[open]")?.innerText`));
    B.me = { name: "Bob", email: "bob@example.com", account_id: "acct-2" };
    await B.go(`${PLAIN}&ui=next`);
    ok("PL-other-out", await A.seen(`localStorage.getItem("sb-hosts-v1") === null && !${named}`, 8000), "somebody else signed in, in another tab: the name is gone from the question too", await A.ev(`[localStorage.getItem("sb-hosts-v1"), document.querySelector("dialog[open]")?.innerText]`));
    await B.close();
    await A.send("Fetch.disable");
  }

  // ---- which links choose the next UI: those the pairing takes, by each of the three that decide it
  {
    const P = "A".repeat(26), I = "b".repeat(26), K = "k_-".padEnd(43, "K"), all = { pair: P, host: I, key: K, port: "41000" }, own = `ws://${new URL(origin).host}/relay`;
    const of = (o, query = "") => `${query}#${new URLSearchParams(Object.entries({ ...all, ...o }).filter(([, v]) => v !== null))}`, by = (relay) => of({ relay, port: null });
    const LINKS = [
      [true, "a port", of({})], [true, "a port and a relay", of({ relay: "wss://relay.example/relay" })],
      ...["wss://relay.example", "wss://relay.example/", "WSS://Relay.example:8443/a/b.c~d/", "ws://127.0.0.1:9000", own].map((r) => [true, `a relay, ${r}`, by(r)]),
      // (a relay by an IPv6 address: this page can't dial it, so the link's port is its way, or there's none)
      ...["ws://[::1]:9000/relay", "wss://[2001:db8::1]/relay", "ws://[::ffff:127.0.0.1]:9000"].flatMap((r) => [[false, `no way but a relay, ${r}`, by(r)], [true, `a port, and a relay, ${r}`, of({ relay: r })]]),
      [false, "a port, and a relay, ws://[2001:db8::1]:9000", of({ relay: "ws://[2001:db8::1]:9000" })],
      [false, "nothing in them", "#pair=&host="], [false, "no more than names", "#pair&host&key&port"], [false, "no code", of({ pair: null })], [false, "an empty code", of({ pair: "" })],
      [false, "a code in small letters", of({ pair: P.toLowerCase() })], [false, "a short code", of({ pair: P.slice(1) })], [false, "no host", of({ host: null })], [false, "a host in capitals", of({ host: I.toUpperCase() })],
      [false, "a long host", of({ host: I + "b" })], [false, "no key", of({ key: null })], [false, "a short key", of({ key: K.slice(1) })], [false, "a key with a +", of({ key: "+" + K.slice(1) })],
      [false, "no way there", of({ port: null })], ...["", "0", "65536", "123456", "80a", "-1", "1e3"].map((port) => [false, `the port "${port}"`, of({ port })]),
      [false, "a good relay and a bad port", of({ relay: "wss://relay.example", port: "0" })],
      ...["", "relay.example", "https://relay.example", "ws://relay.example", "ws://other.localhost:9000", "wss://a:b@relay.example", "wss://relay.example/r?x=1", "wss://relay.example/r#x", "wss://relay.example/a/../b", "wss://relay.example/a//b", "wss://relay.example/%61", "wss://relay.example/a b", "wss://relay.example\\a", "wss://", "wss:///relay", "wss://relay.example:99999"].map((r) => [false, `the relay "${r}"`, by(r)]),
      [false, "its host in the query", of({}, `&host=${I}`)], [false, "its key in the query", of({}, `&key=${K}`)], [false, "an agent's own link", "&pair=123-456&port=41000"],
    ];
    const by3 = { "chats-early.js": [], "first-paint.js": [], "ui-flag.ts": [] }, kept = [];
    await fresh(A);
    for (const [i, [yes, what, rest]] of LINKS.entries()) {
      await A.ev(`(localStorage.setItem("sb-ui", "classic"), window.wasHere = true)`);
      await A.open(`${PLAIN}&n=${i}${rest}`);
      await A.until(`!window.wasHere && document.readyState === "complete" && !!document.querySelector("#editor .mb") && /ui-(next|classic)/.test(document.body.className)`);
      const [early, first, flag, ui] = await A.ev(`[performance.getEntriesByName("sb-chats-early").length === 1, window.__sbFirst.next, ${isNext}, localStorage.getItem("sb-ui")]`);
      for (const [who, said] of [["chats-early.js", early], ["first-paint.js", first], ["ui-flag.ts", flag]]) if (said !== yes) by3[who].push([what, said]);
      if (ui !== (yes ? null : "classic")) kept.push([what, ui]);
    }
    for (const [who, wrong] of Object.entries(by3)) ok(`PL-links-${who}`, wrong.length === 0, `${LINKS.length} links: the next UI for those that can pair, no other (${who})`, wrong);
    ok("PL-links-kept", kept.length === 0, "…and the classic page forgotten for those alone", kept);
  }
  await A.settled();
  ok("PL-errors", A.exceptions.length === 0, "no errors on the page", A.exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped):", e?.stack ?? e);
}
if (!ending) { ending = true; await tidy(); process.exit(code); }
