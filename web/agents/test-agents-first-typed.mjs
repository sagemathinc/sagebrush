// ci: web-artifacts-files.1 order=27 runner=bun chrome
// What the person does before the Agents page's script is there (the next UI: first-paint.js, page/first-paint.ts), held
// back here as on a slow line: words typed, a chat or New chat clicked, Send. Nothing typed is lost, nor put over what
// another tab has saved since, and it's in the chat it was typed for, the caret where it was; Send sends once. And as the
// page takes over: another chat clicked while formulas load, a chat deleted at once, a start that breaks, the place read.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-first-typed.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, pageError, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-first-typed-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
const KEY = "sb-first-paint-v1", DRAFTS = "sagebrush-agents-drafts-v1", DB = "sagebrush-agents-chats", BLANK = "/agents/connect/";
const REAL = `!document.body.classList.contains('first') && !!document.querySelector('#editor .mb') && !!document.querySelector('#threads [data-thread]')`;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let t;
  for (let i = 0; i < 100 && !t; i++) t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(t.webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0, hold = false, mathWait = 0, who = null, whoHeld = null;
  const waiting = new Map(), held = [], exceptions = [], asked = [];
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  cdp.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Fetch.requestPaused") {
      const { requestId, request } = m.params;
      if (/sagebrush-math\.js/.test(request.url)) await sleep(mathWait);
      // (who is signed in: this site has no accounts, but for the checks that give it one)
      else if (/api\/share\/me/.test(request.url)) { if (who) { await whoHeld; return void send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: btoa(JSON.stringify({ account_id: who, name: "Ada", email: "ada@example.org" })) }); } }
      else if (hold) return void held.push(requestId);
      void send("Fetch.continueRequest", { requestId });
    } else if (m.method === "Page.javascriptDialogOpening") asked.push(m.params.type), void send("Page.handleJavaScriptDialog", { accept: true });
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw pageError(r.exceptionDetails, expression); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(25); } return false; };
  const release = async () => { hold = false; for (const requestId of held.splice(0)) await send("Fetch.continueRequest", { requestId }); };
  const type = (text) => send("Input.insertText", { text });
  const key = async (k, vk, modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: vk, modifiers }); };
  const click = async (sel) => { const p = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); };
  await send("Runtime.enable"); await send("Page.enable"); await plainBox(send); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }, { urlPattern: "*/sagebrush-math.js*" }, { urlPattern: "*/api/share/me*" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  const go = async (path, ready = REAL) => { await send("Page.navigate", { url: origin + path }); if (!(await until(`location.pathname === ${JSON.stringify(path.split("?")[0])} && document.readyState === 'complete' && (${ready})`))) throw new Error("the page didn't come up: " + path); };
  /** Loaded again (or `path`) with the page's script held, `meanwhile` done then; `left`: left before it came. */
  const reload = async ({ path, meanwhile, wait = 300, ready = REAL } = {}) => {
    hold = true;
    await ev("window.__old = 1");
    if (path) await send("Page.navigate", { url: origin + path }); else await send("Page.reload");
    await until(`!window.__old && !!document.querySelector("#first-box")`);
    await sleep(100);
    if (meanwhile) { await meanwhile(); await sleep(60); }
    if (ready === null) { held.length = 0; return; }
    await release();
    if (!(await until(ready))) throw new Error("the page didn't come up");
    await sleep(wait);
  };
  const LONG = "Some words to fill a paragraph of an answer, as agents write them. ".repeat(5);
  const chatOf = (id, title, k, text = (j) => `Answer ${j}.\n\n${LONG}\n\n${LONG}`) => ({ id, title, named: true, artifacts: [], applied_seq: 0, entries: Array.from({ length: k }, (_, j) => [
    { kind: "user", id: `${id}u${j}`, text: `Question ${j} in ${title}`, mode: "sent", at: 1 },
    { kind: "turn", turn_id: `${id}t${j}`, agent: "Claude", state: "done", outcome: "completed", attention: {}, tools: {}, parts: [{ kind: "message", text: text(j) }] },
  ]).flat() });
  const seed = async (threads, local = {}) => {
    await go(BLANK, "true");
    await clearDatabases(send, origin);
    await ev(`(async () => {
      localStorage.clear(); sessionStorage.clear();
      if (!${threads.length}) return;
      const db = await new Promise((r) => { const q = indexedDB.open("${DB}", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); });
      await new Promise((r) => { const tx = db.transaction("threads", "readwrite"); let i = 0; for (const t of ${JSON.stringify(threads)}) tx.objectStore("threads").put({ id: t.id, rev: 1, at: ++i, json: JSON.stringify(t) }); tx.oncomplete = r; });
      db.close();
      for (const [k, v] of Object.entries(${JSON.stringify(local)})) localStorage.setItem(k, v);
    })()`);
  };
  const CHATS = [chatOf("alpha", "Alpha chat", 2), chatOf("gamma", "Gamma chat", 8), chatOf("math", "Formulas", 4, (j) => `Take $x_${j}^2$ and\n\n$$\\sum_n \\frac{1}{n^2} = \\frac{\\pi^2}{6}$$\n\n${LONG}`), chatOf("snow", "Snow", 2, () => "雪".repeat(24000))];
  const URL_ = (id) => `/agents/?chat=${id}&ui=next&speed=20`;
  /** The message box's Markdown, the drafts kept, the chat shown. */
  const box = () => ev(`[...document.querySelector("#editor .mb").children].map((b) => (b.querySelector("textarea")?.value ?? b.innerText).trim()).filter(Boolean).join("\\n\\n")`);
  const drafts = () => ev(`JSON.parse(localStorage.getItem("${DRAFTS}") ?? "{}")`);
  const shown = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread ?? null`);
  // (another tab of this browser saves its draft of a chat)
  const other = (id, text) => ev(`(() => { const d = JSON.parse(localStorage.getItem("${DRAFTS}") ?? "{}"); d[${JSON.stringify(id)}] = ${JSON.stringify(text)}; localStorage.setItem("${DRAFTS}", JSON.stringify(d)); return true; })()`);
  const fresh = async (path = URL_("gamma")) => { await ev(`(localStorage.removeItem("${DRAFTS}"), localStorage.removeItem("sb-host-early-v1"), true)`); await go(path); await sleep(1300); };

  await seed(CHATS, { "sb-ui": "next" });
  await go(URL_("gamma")); await sleep(1500);

  // ---- a draft another tab saved meanwhile
  {
    await reload({ meanwhile: async () => { await type("my old words"); await other("gamma", "newer tab B"); }, wait: 700 });
    const b = await box(), d = await drafts();
    ok("FT-beside", b === "my old words" && d.gamma === "newer tab B", "typed before the page is there, another tab's newer draft saved meanwhile: the words are in the box, and the other tab's stay", { b, d });
    await reload();
    ok("FT-both", (await until(`/newer tab B/.test(document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""))`, 3000)) && /newer tab B/.test(await box()) && /my old words/.test(await box()), "…and both are there after a reload", await box());
    await fresh();
    await reload({ meanwhile: async () => { await type("left early"); await other("gamma", "newer tab C"); }, ready: null });
    await reload({ wait: 800 });
    ok("FT-left", /newer tab C/.test(await box()) && /left early/.test(await box()), "…also of a page left before its script came", { b: await box(), d: await drafts() });
    // (what the other tab goes on from, or emptied, is as ever)
    await fresh(); await other("gamma", "a draft"); await go(URL_("gamma")); await sleep(300);
    await reload({ meanwhile: () => type(" goes on"), wait: 700 });
    ok("FT-goes-on", (await box()) === "a draft goes on" && (await drafts()).gamma === "a draft goes on", "a draft gone on with: one draft", { b: await box(), d: await drafts() });
  }

  // ---- a new chat's words
  {
    await fresh();
    await reload({ path: "/agents/?ui=next&new&speed=20", meanwhile: () => type("for a new one"), wait: 700 });
    const id = await shown();
    ok("FT-new", (await box()) === "for a new one" && !["alpha", "gamma", "math", "snow"].includes(id) && (await drafts())[id] === "for a new one", "typed at the address of a new chat: its draft", { id, b: await box(), d: await drafts() });
    ok("FT-busy", !(await ev(`document.querySelector("#threads").hasAttribute("aria-busy")`)), "…and the chat list isn't said to be loading");
    await reload({ wait: 500 });
    ok("FT-new-kept", /for a new one/.test(JSON.stringify(await drafts())), "…kept", await drafts());

    await fresh();
    await reload({ path: "/agents/?ui=next&new&speed=20", meanwhile: () => type("before it came"), ready: null });
    await reload({ path: "/agents/?ui=next&new&speed=20", wait: 900 });
    ok("FT-new-left", (await box()) === "before it came", "…also of a page left before its script came: in the next new chat", { b: await box(), d: await drafts(), e: await ev(`localStorage.getItem("sb-host-early-v1")`) });

    await seed([], { "sb-ui": "next" });
    await reload({ path: "/agents/?ui=next&chat&speed=20", meanwhile: () => type("a first visit"), wait: 700 });
    ok("FT-first-visit", (await box()) === "a first visit" && Object.values(await drafts()).includes("a first visit"), "typed in a browser with no chats yet: kept", { b: await box(), d: await drafts() });
  }

  // ---- New project before the page's script arrives, in a browser with no host
  {
    await seed([], { "sb-ui": "next" });
    const top = () => ev(`document.querySelector("#threads").getBoundingClientRect().top`);
    let before;
    await reload({ path: "/agents/?ui=next&chat&speed=20", meanwhile: async () => {
      before = await top();
      if (await ev(`!!document.querySelector("#new-project")?.checkVisibility()`)) await click("#new-project");
    } });
    ok("FT-project", before === await top() && await ev(`document.querySelectorAll("dialog.project-dlg[open]").length === 1`), "New project at first paint opens once and the chat list stays put");
    await key("Escape", 27);
  }

  // ---- New chat clicked, then typed
  {
    await seed(CHATS, { "sb-ui": "next" }); await go(URL_("gamma")); await sleep(1300);
    await click("#new"); await sleep(500);
    await type("x"); await sleep(400); await key("Backspace", 8); await sleep(1300); // (the empty chat, kept)
    const was = await shown();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("reviewtext"); }, wait: 900 });
    const now = await shown(), d = await drafts();
    ok("FT-new-click", now !== was && (await box()) === "reviewtext" && d[now] === "reviewtext" && !d[was], "New chat clicked in an empty chat, then typed: the words are the new chat's", { was, now, b: await box(), d });

    // (…and a phone's own, in its header)
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await seed(CHATS, { "sb-ui": "next" }); await go(URL_("gamma")); await sleep(1300);
    const plus = await shown();
    await reload({ meanwhile: async () => { await click("#new-top"); await sleep(60); await type("plustext"); }, wait: 900 });
    const then = await shown(), its = await drafts();
    ok("FT-new-click-phone", then !== plus && (await box()) === "plustext" && its[then] === "plustext" && !its[plus], "New chat clicked in a phone's header as the page opens, then typed: the words are the new chat's", { plus, then, b: await box(), its });
    // (at Home, where no box is in sight: a phone's +, and the list's own)
    for (const [sel, w] of [["#home-new", 390], ["#new", 1400]]) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: 844, deviceScaleFactor: 1, mobile: w < 900 }); await seed(CHATS, { "sb-ui": "next" }); await go("/agents/?ui=next&home&speed=20"); await sleep(1300);
      await reload({ path: "/agents/?ui=next&home&speed=20", meanwhile: async () => { await click(sel); await sleep(100); await type("from home"); }, wait: 1500 });
      const at = await shown(), d2 = await drafts(), there = await ev(`({ home: document.body.classList.contains("file-main"), focus: document.querySelector("#editor").contains(document.activeElement), old: !!document.querySelector("#first-box") })`);
      ok(`FT-new-click-home-${sel.slice(1)}`, !["alpha", "beta", "gamma"].includes(at) && (await box()) === "from home" && d2[at] === "from home" && !there.home && there.focus && !there.old, "New chat clicked at Home as the page opens, then typed: the words are the new chat's", { at, b: await box(), d2, there });
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

    // (a first visit's own chat, unused, is the new one: not a second beside it. It isn't stored before it's used, so its id
    //  is another at each load)
    await seed([], { "sb-ui": "next" });
    await reload({ path: "/agents/?ui=next&chat&speed=20", wait: 900 });
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("in the only one"); }, wait: 900 });
    const only = await ev(`[...new Set([...document.querySelectorAll("#threads [data-thread]")].map((e) => e.dataset.thread))]`), kept = await drafts();
    ok("FT-new-only", only.length === 1 && only[0] === (await shown()) && (await box()) === "in the only one" && kept[only[0]] === "in the only one", "…in a first visit's only chat: that is the new one, with the words", { only, at: await shown(), b: await box(), kept });
    await seed(CHATS, { "sb-ui": "next" });

    await fresh();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("sent to a new one"); await key("Enter", 13, 8); } });
    const sent = `[...document.querySelectorAll("#log .user")].filter((e) => /sent to a new one/.test(e.textContent)).length`;
    ok("FT-new-sent", (await until(`${sent} === 1`, 6000)) && (await box()) === "" && (await shown()) !== "gamma", "…and Send pressed: sent once, in the new chat", { n: await ev(sent), b: await box(), at: await shown() });
    await sleep(1500);
    ok("FT-new-sent-once", (await ev(sent)) === 1, "…once", await ev(sent));
  }

  // ---- New chat clicked, typed, and something else clicked after it: the words are the new chat's all the same
  {
    await fresh();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("then folded"); await click("#side-files .sec-h"); }, wait: 900 });
    const now = await shown(), d = await drafts();
    ok("FT-new-section", now !== "gamma" && d[now] === "then folded" && !d.gamma && (await box()) === "then folded" && !(await ev(`document.querySelector("#side-files").classList.contains("open")`)), "New chat, words, a section folded: the new chat has them, and the section is folded", { now, d, b: await box() });
    await click("#side-files .sec-h");
    await fresh();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("then another"); await click('#threads [data-was="alpha"]'); }, wait: 1500 });
    const at = await shown(), e = await drafts(), its = Object.keys(e).filter((k) => e[k] === "then another");
    ok("FT-new-other", at === "alpha" && its.length === 1 && !["alpha", "gamma", "math", "snow"].includes(its[0]) && (await box()) === "" && (await ev(`!!document.querySelector('#threads [data-thread="' + ${JSON.stringify(its[0] ?? "")} + '"]')`)), "New chat, words, another chat clicked: that one is shown, and a new chat has the words", { at, e, b: await box() });
  }

  // ---- the same with a computer of the person's saved here, while the site hasn't said yet who is signed in: New chat
  //      asks where, and nothing is made or sent till it's answered
  {
    const HOST = { id: "abcdefghijklmnopqrstuvwxyz", name: "lab box", key: "CQ" + "A".repeat(41), port: 9, paired: 1 };
    const rows = () => ev(`[...document.querySelectorAll(".new-menu button")].map((b) => (b.disabled ? "-" : "") + b.querySelector("b").textContent)`);
    const users = (t) => ev(`[...document.querySelectorAll("#log .user")].filter((e) => e.textContent.includes(${JSON.stringify(t)})).length`);
    const ids = async () => (await ev(`[...document.querySelectorAll("#threads .thread[data-thread]")].map((e) => e.dataset.thread)`)).sort().join();
    let answer;
    const start = async () => { who = null; whoHeld = null; await fresh(); await ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`); who = "acct-1"; whoHeld = new Promise((r) => (answer = r)); };
    const asked = ["-…", "In this browser", "New project…", "Connect a computer…"], named = ["On lab box", "In this browser", "New project…", "Import an agent…", "Connect a computer…"], pick = `(([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent))).click(), true)`;
    for (const [id, more] of [["", null], ["-section", "#side-files .sec-h"]]) {
      await start(); const was = await ids(), text = `asked where${id}`;
      await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type(text); await (more ? click(more) : key("Enter", 13, 8)); }, wait: 2500 });
      const r = await rows(), n = await users(text), now = await ids();
      ok(`FT-where${id}`, r.join() === asked.join() && n === 0 && now === was, `New chat, words, ${more ? "a section folded" : "Send"}, whose the computers are not known: it asks where; no chat made, nothing sent`, { r, n, was, now });
      const here = await ev(`[...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).querySelector("span").textContent`);
      ok(`FT-where-here${id}`, here === "An open model, while this tab is open", "…in this browser, only an open model: Claude and Codex there aren't offered to this account", here);
      answer(); ok(`FT-where-named${id}`, await until(`document.querySelector(".new-menu b")?.textContent === "On lab box"`, 5000) && (await rows()).join() === named.join() && (await users(text)) === 0, "…each by its name once it is", await rows());
      await ev(pick);
      if (more) ok(`FT-where-picked${id}`, await until(`document.querySelector("#editor").innerText.includes(${JSON.stringify(text)})`, 5000) && (await shown()) !== "gamma" && (await users(text)) === 0, "…then the words are in the new chat's box", { b: await box(), at: await shown() });
      else ok(`FT-where-picked${id}`, await until(`[...document.querySelectorAll("#log .user")].filter((e) => e.textContent.includes(${JSON.stringify(text)})).length === 1`, 6000) && (await shown()) !== "gamma", "…then sent once, in the new chat", { n: await users(text), at: await shown() });
    }
    await start(); const was = await ids();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type("asked nowhere"); await click('#threads [data-was="alpha"]'); }, wait: 2500 });
    answer(); await sleep(700);
    ok("FT-where-other", (await shown()) === "alpha" && !(await rows()).length && (await ids()) === was && (await box()) === "", "New chat, words, another chat clicked: that one is shown, no chat is made", { at: await shown(), r: await rows(), was, now: await ids(), b: await box() });
    await start(); await reload(); const before = await ids();
    await click("#new"); await sleep(600);
    ok("FT-where-click", (await rows()).join() === asked.join() && (await ids()) === before, "New chat clicked just after the page came: it asks where too", { r: await rows(), before, now: await ids() });
    answer(); await until(`document.querySelector(".new-menu b")?.textContent === "On lab box"`, 5000);
    ok("FT-where-focus", await ev(`document.activeElement.closest(".new-menu") !== null && /In this browser/.test(document.activeElement.textContent)`), "…and the choice under the person's hand stays where it was");
    await key("Escape", 27); who = null; whoHeld = null;
    await ev(`(localStorage.removeItem("sb-hosts-v1"), localStorage.removeItem("sb-hosts-owner"), true)`);
  }

  // ---- the chat shown clicked, and gone on typing
  {
    await fresh();
    await reload({ meanwhile: async () => { await type("one"); await click('#threads [data-was="gamma"]'); await sleep(60); await type(" two"); }, wait: 700 });
    ok("FT-same-click", (await box()) === "one two" && (await shown()) === "gamma", "the chat shown clicked between two words: both are in the box", await box());
  }

  // ---- an address that names no chat there is (one deleted, an old link; a host's that no host here has), or a pairing's:
  //      another chat is shown then, which nobody chose. The words stay in its box, and nothing is sent by itself
  for (const [id, path] of [["gone", "chat=nosuchchat"], ["pair", "pair"], ["host", "chat=abcdefghijklmnop"]]) {
    await fresh();
    await reload({ path: `/agents/?ui=next&${path}&speed=20`, meanwhile: async () => { await type(`for nobody ${id}`); await key("Enter", 13, 8); }, wait: 2500 });
    const n = await ev(`[...document.querySelectorAll("#log .user")].filter((e) => /for nobody/.test(e.textContent)).length`), b = await box();
    ok(`FT-not-sent-${id}`, n === 0 && b === `for nobody ${id}`, `?${path}: not sent, the words in the box`, { n, b, at: await shown(), d: await drafts() });
    if (id === "gone") ok("FT-said", await ev(`/That chat isn.t here any more\\. Your message wasn.t sent/.test(document.body.innerText)`), "…and that's said");
    if (id === "host") { const t = await ev(`document.querySelector("#toast").checkVisibility() ? document.querySelector("#toast").textContent : ""`); ok("FT-said-host", /on a host this browser isn.t paired with/.test(t) && /Your message wasn.t sent: it.s in the box/.test(t), "…and a host's chat: why it isn't here, and that nothing was sent", t); }
  }

  // ---- the caret
  {
    // (the new chats made above have pushed the first ones out of the list's view)
    await seed(CHATS, { "sb-ui": "next" }); await go(URL_("gamma")); await sleep(1300);
    await fresh();
    await reload({ meanwhile: async () => { await click('#threads [data-was="alpha"]'); await sleep(60); await type("reviewtext"); await key("ArrowLeft", 37); }, wait: 500 });
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "alpha"`, 3000); await sleep(200);
    await type("X");
    ok("FT-caret-chat", (await box()) === "reviewtexXt", "a chat clicked, then typed there: the caret where it was", await box());
    await fresh();
    await reload({ meanwhile: async () => { await type("first one\n\nsecond one"); await ev(`(document.querySelector("#first-box").setSelectionRange(3, 3), true)`); } });
    await type("X");
    ok("FT-caret-paragraph", (await box()) === "firXst one\n\nsecond one", "…in the first of two paragraphs", await box());
  }
  // ---- the new Markdown editor in the box (page/md-composer.ts): it takes the caret over from there, and puts it itself
  {
    await seed(CHATS, { "sb-ui": "next", "sagebrush-md-editor": "1" }); await go(URL_("gamma")); await sleep(1300);
    await reload({ meanwhile: async () => { await type("reviewtext"); for (let i = 0; i < 4; i++) await key("ArrowLeft", 37); }, wait: 700 });
    await type("X");
    await key("ArrowRight", 39);
    const there = await until(`!!document.querySelector("#editor .me-c")`, 8000), text = () => ev(`document.querySelector("#editor .me-c")?.innerText.trim()`);
    await type("Y");
    ok("FT-md-caret", there && (await text()) === "reviewXtYext", "with the new editor: the caret where it was", await text());
    const at = await ev(`(async () => {
      const m = await import("/agents/md-editor.js"), el = document.body.appendChild(document.createElement("div")), no = () => null;
      const b = m.open(el, { value: "one two", caret: null, placeholder: "", chat: () => "c", nowId: (c) => c, typed: no, key: () => false, addFile: no, batch: no, asFile: () => false, picture: no, typeset: no, address: () => false, source: false, onSource: no });
      const sel = () => { const s = getSelection(); return [s.anchorOffset, s.focusOffset]; };
      const r = []; b.focusAt(4); r.push(sel()); b.focusAt(4, 7); r.push(sel()); b.focusAt(4, 99); r.push(sel(), b.value); el.remove(); return JSON.stringify(r);
    })()`);
    ok("FT-md-place", at === '[[4,4],[4,7],[4,7],"one two"]', "…and a place or a selection given to it", at);
    await ev(`(localStorage.removeItem("sagebrush-md-editor"), true)`);
  }

  // ---- a chat's ⋯
  {
    await fresh();
    await reload({ meanwhile: () => ev(`(document.querySelector('#threads [data-was="gamma"]').closest(".trow").querySelector(".thread-more").click(), true)`) });
    ok("FT-menu", await until(`[...document.querySelectorAll(".tmenu button")].some((b) => b.textContent === "Delete")`, 3000), "a chat's ⋯ clicked before the page is there: its menu opens once it is");
    await key("Escape", 27);
  }

  // ---- another chat clicked while the formulas' script is on its way
  {
    await go(URL_("math")); await sleep(2500);
    mathWait = 1900;
    await reload({ ready: `!!document.querySelector('#threads [data-thread="alpha"]')`, wait: 0 });
    const had = await ev(`document.querySelectorAll("#log > .first-was").length`);
    await ev(`(document.querySelector('#threads [data-thread="alpha"]').click(), true)`);
    const only = await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "alpha" && !document.querySelector(".first-was") && !/Formulas/.test(document.querySelector("#log").innerText) && /Alpha chat/.test(document.querySelector("#log").innerText)`, 900);
    ok("FT-other-chat", had > 0 && only, "another chat clicked while the formulas load: that chat alone", { had, left: await ev(`document.querySelectorAll(".first-was").length`), at: await shown() });
    mathWait = 0; await sleep(2200);
  }

  // ---- read a little above the end
  {
    await go(URL_("gamma")); await sleep(600);
    const off = `(() => { const l = document.querySelector("#log"); return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight); })()`;
    await ev(`(() => { const l = document.querySelector("#log"); l.scrollTop = l.scrollHeight - l.clientHeight - 65; return true; })()`);
    await sleep(200);
    await reload({ wait: 1200 });
    const now = await ev(off);
    ok("FT-near-end", Math.abs(now - 65) <= 1, "read 65 pixels above a chat's end: there again", now);
    await ev(`(document.querySelector("#log").scrollTop = 1e7, true)`); await sleep(200);
    await reload({ wait: 1200 });
    ok("FT-end", (await ev(off)) <= 1, "…and at its end: at its end", await ev(off));
  }

  // ---- the record: its size in bytes; a chat deleted as soon as the page is there
  {
    await go(URL_("snow")); await sleep(2500);
    const size = await ev(`new Blob([localStorage.getItem("${KEY}") ?? ""]).size`);
    ok("FT-bytes", size > 0 && size <= 60 * 1024, "the record is under 60 KB as bytes", size);
    await go(URL_("gamma")); await sleep(2500);
    const had = /Gamma/.test(await ev(`localStorage.getItem("${KEY}") ?? ""`));
    await reload({ ready: `!!document.querySelector('#threads [data-thread="gamma"]')`, wait: 0 });
    await ev(`(document.querySelector('#threads [data-thread="gamma"]').closest(".trow").querySelector(".thread-more").click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
    ok("FT-deleted", had && (await until(`!/Gamma/.test(localStorage.getItem("${KEY}") ?? "")`, 300)), "a chat deleted as soon as the page is there: at once in no record", had);
  }
  // ---- words there's room for are kept, those there isn't are said to be lost, and nothing is asked for a deleted chat's
  const said = () => ev(`(() => { const n = document.querySelector("#draft-unkept"); return n && !n.hidden ? n.textContent : ""; })()`), LINE = `${"some words of a long text ".repeat(40).trim()}\n`; // (long lines: Chrome puts in a text of thousands of lines a line at a time, for half a minute)
  {
    await seed(CHATS, { "sb-ui": "next" }); await go(URL_("gamma")); await sleep(1300);
    await other("alpha", "a".repeat(450_000)); await other("snow", "s".repeat(450_000));
    const words = LINE.repeat(96).trim();
    await reload({ meanwhile: async () => { await click("#new"); await sleep(60); await type(words); }, wait: 1200 });
    await type(" extra"); await sleep(800);
    const now = await shown(), note = await said();
    await reload({ wait: 1200 });
    const d = await drafts();
    ok("FT-room-once", note === "" && d[now] === `${words} extra` && (await box()).endsWith(" extra"), "a long text begun before the page is there, beside others near the limit: counted once, so what's typed on is kept", { note, now, n: d[now]?.length, want: words.length + 6 });
  }
  {
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("not here", "SecurityError"); } });` });
    await go(URL_("gamma")); await sleep(1000);
    await click("#editor .mb"); await type("words with nowhere to go"); await key("End", 35); await sleep(700);
    const note = await said(); asked.length = 0;
    await ev("window.__old = 1"); await send("Page.reload"); await until("!window.__old");
    ok("FT-no-storage", /lets this site store nothing/.test(note) && !/older version/.test(note) && asked.includes("beforeunload"), "a browser that keeps nothing for the site: said at the box, and asked before the page goes", { note, asked });
    // (…and typed in and left before the page's script is there)
    await until(REAL); asked.length = 0; let early = "", emptied = "";
    await reload({ path: URL_("gamma"), ready: null, meanwhile: async () => { await type("early words"); early = await said(); await ev(`document.querySelector("#first-box").select()`); await key("Backspace", 8); emptied = await said(); await type("early words"); } });
    asked.length = 0; await ev("window.__old = 1"); await send("Page.reload"); await until("!window.__old && !!document.querySelector('#first-box')");
    ok("FT-no-storage-early", /lets this site store nothing/.test(early) && emptied === "" && asked.join() === "beforeunload", "…so too when it's left before the page's script came", { early, emptied, asked });
    asked.length = 0; await type("early words"); await release(); await until(REAL); await sleep(700);
    ok("FT-no-storage-on", /early words/.test(await box()) && /lets this site store nothing/.test(await said()) && (await ev(`document.querySelectorAll("#draft-unkept").length`)) === 1, "…and the page goes on with it: the words in the box, said once", { b: await box(), note: await said() });
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
  // ---- two tabs that wrote in the same moment: this one's write was without the other's, which it's told of only after
  {
    await seed(CHATS, { "sb-ui": "next" }); await go(URL_("gamma")); await other("math", "sent there"); await go(URL_("gamma")); await sleep(1300);
    // (each list ends in marks of twelve blanks: its own, then those of the lists it was made from, page/kept-together.ts)
    const marks = [" ".repeat(12), " " + "\t".repeat(11), " \n" + "\t".repeat(10)];
    const was = (await ev(`localStorage.getItem("${DRAFTS}")`)).trimEnd() + marks[0]; await ev(`(localStorage.setItem("${DRAFTS}", ${JSON.stringify(was)}), true)`);
    await click("#editor .mb"); await type("words here"); await until(`/words here/.test(localStorage.getItem("${DRAFTS}") ?? "")`, 5000);
    await ev(`(() => { const say = (key, oldValue, newValue) => dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
      const d = JSON.parse(${JSON.stringify(was)}); delete d.math; d.alpha = "the other tab's words"; say("${DRAFTS}", ${JSON.stringify(was)}, JSON.stringify(d) + ${JSON.stringify(marks[1] + marks[0])}); return true; })()`);
    await sleep(400);
    const d = await drafts();
    ok("FT-both-wrote", JSON.stringify(Object.entries(d).sort()) === JSON.stringify([["alpha", "the other tab's words"], ["gamma", "words here"]]), "two tabs that wrote in the same moment: what the other put in and took out is so, beside the words typed here", d);
    // (a change this tab's write already had, or that another came after, is left as it is)
    await ev(`dispatchEvent(new StorageEvent("storage", { key: "${DRAFTS}", oldValue: ${JSON.stringify(was)}, newValue: JSON.stringify({ ...JSON.parse(${JSON.stringify(was)}), gamma: "older still" }) + ${JSON.stringify(marks[2] + marks[0])}, storageArea: localStorage }))`); await sleep(400);
    ok("FT-both-same", (await drafts()).gamma === "words here", "…and one of the same chat isn't written over what's typed here", await drafts());
  }
  {
    await seed(CHATS, { "sb-ui": "next" }); await go(URL_("snow")); await sleep(1300);
    await click("#editor .mb"); await type("w".repeat(530_000)); await key("End", 35);
    await until(`!!document.querySelector("#draft-unkept:not([hidden])")`, 15000);
    const note = await said(), had = [(await box()).length, await shown()]; asked.length = 0;
    await ev(`(document.querySelector('#threads [data-thread="snow"]').closest(".trow").querySelector(".thread-more").click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
    await until(`!document.querySelector('#threads [data-thread="snow"]')`, 5000); await sleep(600);
    await ev("window.__old = 1"); await send("Page.reload"); await until("!window.__old");
    ok("FT-deleted-long", /too long/.test(note) && asked.join() === "confirm", "a chat deleted with a text too long to be kept: nothing is asked about it after", { note, asked, had });
    await until(REAL); await sleep(500);
  }
  ok("FT-no-errors", !exceptions.length, "no page exceptions", exceptions.slice(0, 3));

  // ---- a start that breaks after the page was drawn
  {
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/agents/") { const q = Document.prototype.querySelector; Document.prototype.querySelector = function (s) { if (s === "#all-arts-chat" && !this.querySelectorAll("#first-box").length) throw new Error("broken on purpose"); return q.call(this, s); }; }` });
    await reload({ path: URL_("alpha"), ready: `!document.querySelectorAll("#first-box").length`, wait: 0 });
    ok("FT-broken", await until(`(() => { const n = document.querySelectorAll("#first-note")[0]; return getComputedStyle(n).visibility === "visible" && /This page didn't load\\.\\s*Reload/.test(n.innerText); })()`, 8000), "a start that breaks once the chat is drawn: said, with Reload", await ev(`document.querySelectorAll("#first-note")[0].innerText`));
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
  ok("FT-count", checks >= 20, "(all of it ran)", checks);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL", e);
} finally {
  chrome.kill(); server?.kill();
  await sleep(200);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  console.log(`${checks - fails}/${checks} checks passed${code ? " (FAILED)" : ""}`);
  process.exit(code);
}
