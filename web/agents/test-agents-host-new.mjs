// ci: web-runner-sync.1 order=55 runner=bun chrome
// New chats for a paired host, half written and not sent (page/host-agents.ts keepDrafts, takeLeft), over several tabs of
// one browser, in headless Chromium against the assembled host: each is in one tab at a time, whatever becomes of the tab
// (loaded again, copied, closed, crashed); one sent or deleted in another tab stays away; the setup of up to 50 fits in
// 256 KiB, with a link retained for every draft beyond that. What's typed for a host goes with it when it's forgotten, and all of it at a sign-out.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-new.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { inParts } from "./test-parts.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { startHost } from "../../host/test/host-yes.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mine = await inParts(import.meta.url, 4, 60);
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};
let server;
const origin = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostnew-")), home = mkdtempSync(join(tmpdir(), "sb-agents-hnhome-"));
// (without the back/forward cache: a page gone back to is loaded again, as in most browsers' tabs)
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-features=BackForwardCache", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const host = (name, dir) => startHost({ dir: join(home, dir), name, home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
const H = host("lab box", ".h1"), H2 = host("other box", ".h2");
const NEW = "sb-host-new-v1", DRAFTS = "sagebrush-agents-drafts-v1", DAY = 86_400_000;

let code = 1;
try {
  const cdp = `http://127.0.0.1:${await devtoolsPort(profile, undefined, { child: chrome })}`;
  const exceptions = [], tabs = new Set();
  const attach = async (t) => {
    const w = new WebSocket(t.webSocketDebuggerUrl), wait = new Map();
    await new Promise((r) => (w.onopen = r));
    let k = 0;
    const send = (method, params = {}) => new Promise((r) => { wait.set(++k, r); w.send(JSON.stringify({ id: k, method, params })); });
    w.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { wait.get(m.id)?.(m.result ?? {}); wait.delete(m.id); }
      if (m.method === "Inspector.targetCrashed") T.crashed?.();
      if (m.method === "Fetch.requestPaused") T.held.push(m.params.requestId);
      if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === "Page.javascriptDialogOpening") T.asked.push(m.params.type), void send("Page.handleJavaScriptDialog", { accept: true });
    };
    const T = { id: t.id, send, asked: [], held: [] };
    T.ev = async (expression, more) => (await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...more }), sleep(15000).then(() => ({}))])).result?.value;
    T.seen = async (expr, ms = 8000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if (await Promise.race([T.ev(expr), sleep(2000)])) return true; return false; }; // (a tab that just crashed may never answer: asked again)
    T.until = async (expr, ms = 15000) => { if (!(await T.seen(expr, ms))) throw new Error("never: " + expr); };
    T.up = async () => { await T.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !!document.querySelector("#threads .thost .conn.on")`); await sleep(300); };
    T.go = async (q = "") => { await send("Page.navigate", { url: `${origin}/agents/?speed=20${q}` }); await sleep(300); await T.up(); };
    T.away = async () => { await send("Page.navigate", { url: "about:blank" }); await sleep(400); };
    T.back = async () => { await T.ev(`(history.back(), true)`); await sleep(400); await T.up(); };
    T.reload = async () => { await send("Page.reload"); await sleep(300); await T.up(); };
    T.front = async () => { await send("Page.bringToFront"); await sleep(100); };
    T.close = async () => { tabs.delete(T); await fetch(`${cdp}/json/close/${t.id}`); w.close(); await sleep(300); };
    // (it takes a moment, longer on a slow machine: a page the tab is sent to before then goes down with it, for good)
    T.crash = async () => { const down = new Promise((r) => (T.crashed = () => r(true))); void send("Page.crash"); if (!(await Promise.race([down, sleep(30000)]))) throw new Error("the tab never crashed"); await sleep(200); };
    T.list = () => T.ev(`[...document.querySelectorAll("#threads .thread")].map((b) => b.dataset.thread).filter((x) => x.startsWith("host-"))`);
    T.has = async (id, ms = 8000) => (await T.seen(`[...document.querySelectorAll("#threads .thread")].filter((b) => b.dataset.thread === ${JSON.stringify(id)}).length === 1`, ms));
    T.shown = () => T.ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
    T.box = () => T.ev(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ").trim()`);
    T.pick = async (id) => { await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]')?.click(), true)`); await T.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id)}`, 5000); await sleep(100); };
    T.type = async (text) => { await T.ev(`(() => { const e = document.querySelector("#editor"); (e.querySelector("textarea") ?? (e.querySelector(".mb-block").click(), e.querySelector("textarea"))).focus(); return true; })()`); await send("Input.insertText", { text }); };
    T.enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
    /** A new chat on a host (by its name), with these words in its box. */
    T.fresh = async (words, on = "lab box") => {
      const was = await T.list();
      await T.ev(`([...document.querySelectorAll("#threads .thost")].find((h) => h.textContent.includes(${JSON.stringify(on)})).querySelector(".tnew-host").click(), true)`);
      await T.until(`(() => { const x = document.querySelector("#threads .thread.on")?.dataset.thread ?? ""; return x.startsWith("host-") && !${JSON.stringify(was)}.includes(x); })()`);
      if (words) { await T.type(words); await sleep(40); }
      return T.shown();
    };
    const menu = async (id, item) => { await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await T.until(`!!document.querySelector(".tmenu")`, 3000); await T.ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === ${JSON.stringify(item)}).click(), true)`); await sleep(300); };
    T.name = async (id, title) => { await menu(id, "Rename"); await T.ev(`(() => { const i = document.querySelector("input.trename"); i.value = ${JSON.stringify(title)}; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`); await sleep(200); };
    T.remove = (id) => menu(id, "Delete");
    T.stored = () => T.ev(`(() => { const r = JSON.parse(localStorage.getItem("${NEW}") ?? "[]"); return { ids: r.map((x) => x.id), bytes: new TextEncoder().encode(localStorage.getItem("${NEW}") ?? "").length, drafts: JSON.parse(localStorage.getItem("${DRAFTS}") ?? "{}") }; })()`);
    /** Everything this browser and this tab keep, but the chats' own store. */
    T.all = () => T.ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`);
    /** A copy of the tab, as window.open makes one: with the tab's own storage. */
    T.copy = async () => {
      const had = new Set((await (await fetch(`${cdp}/json`)).json()).map((x) => x.id));
      await T.ev(`(window.open(location.href, "_blank"), true)`, { userGesture: true });
      for (let i = 0; i < 100; i++, await sleep(50)) { const n = (await (await fetch(`${cdp}/json`)).json()).find((x) => x.type === "page" && !had.has(x.id)); if (n) { const C = await attach(n); await C.up(); return C; } }
      throw new Error("no copy of the tab");
    };
    await send("Runtime.enable"); await send("Page.enable"); await plainBox(send); await send("Inspector.enable");
    // (each tab in turn has a person at it: its window is in front)
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    tabs.add(T);
    return T;
  };
  const tab = async (q) => { const T = await attach(await (await fetch(`${cdp}/json/new?about:blank`, { method: "PUT" })).json()); if (q !== null) await T.go(q); return T; };
  const many = async (n, T, on, word) => { const ids = []; for (let i = 1; i <= n; i++) ids.push(await T.fresh(`${word}${i}.`, on)); await sleep(600); return ids; };
  /** One of the things that become of a tab; the tabs of it closed after, and nothing half written left. */
  let nth = 0;
  // (`k`: another number, for one that needs a case before it in its part)
  const part = async (name, f, k = nth) => {
    nth++;
    if (!mine(k)) return;
    try { await f(); } catch (e) { ok(name, false, "it ran to its end", String(e?.stack ?? e).slice(0, 400)); }
    for (const T of [...tabs]) if (T !== K) await T.close();
    await K.ev(`(localStorage.removeItem("${NEW}"), localStorage.setItem("${DRAFTS}", "{}"), localStorage.removeItem("sb-host-early-v1"), true)`);
  };
  // (a tab that stays, on another page of the site, to look at the storage from)
  const K = await tab(null);
  const pair = async (T, X) => { await T.send("Page.navigate", { url: "about:blank" }); await T.send("Page.navigate", { url: `${origin}/agents/?speed=20#${X.transport.pairing().query}` }); await T.until(`!!document.querySelector("dialog[open] .sb-yes")`); await T.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`); await T.until(`[...document.querySelectorAll("#threads .thost")].some((h) => h.textContent.includes(${JSON.stringify(X === H ? "lab box" : "other box")}) && h.querySelector(".conn.on"))`); await sleep(500); };
  {
    const T = await tab(null);
    await T.send("Page.navigate", { url: `${origin}/agents/?setup=1` }); await T.until(`!!document.querySelector("#editor .mb")`);
    await T.ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
    exceptions.length = 0;
    await pair(T, H); await pair(T, H2);
    await T.close();
    await K.send("Page.navigate", { url: `${origin}/favicon.ico` }); await sleep(400);
  }

  await part("HN-reload", async () => {
    const A = await tab(), a = await A.fresh("words one"), b = await A.fresh("words two");
    await sleep(500); await A.reload();
    const l = await A.list(), s = await A.shown();
    ok("HN-reload", l.join() === [a, b].join() && s === b && /words two/.test(await A.box()), "the page loaded again: its new chats at once, the one shown with its words", { l, a, b, s });
    const O = await tab(); await sleep(6000);
    ok("HN-reload-own", (await O.list()).length === 0 && (await A.list()).length === 2, "…and no other tab's", [await O.list(), await A.list()]);
    // (loaded again as another tab has just been opened, which looks for closed tabs' chats then)
    const P = await tab(); await A.reload(); await sleep(6000);
    ok("HN-reload-beside", (await P.list()).length === 0 && (await A.list()).length === 2, "…also with another tab opened that moment", [await P.list(), await A.list()]);
  });

  await part("HN-copy", async () => {
    const A = await tab(), a = await A.fresh("copied words"); await sleep(500);
    const C = await A.copy(); await sleep(1000);
    ok("HN-copy-own", (await A.has(a, 1000)) && (await A.box()) === "copied words", "a copy of the tab: the first keeps its new chat", [await A.list(), await C.list()]);
    await C.close();
    const O = await tab(); await sleep(6000);
    ok("HN-copy", !(await O.list()).includes(a) && (await A.has(a, 1000)), "the copy closed and another tab opened: the chat is in the first alone", { first: await A.list(), other: await O.list() });
    await O.close(); await A.type(" and more"); await sleep(500);
    const D = await A.copy(); await A.close();
    const N = await tab(); await N.has(a);
    await sleep(1000);
    const has = [await D.list(), await N.list()].filter((l) => l.includes(a)).length;
    ok("HN-copy-left", has === 1, "a copy open and the first closed: the chat is in one tab", [await D.list(), await N.list()]);
    const X = (await N.list()).includes(a) ? N : D;
    await X.pick(a); ok("HN-copy-words", (await X.box()) === "copied words and more", "…with its last words", await X.box());
  });

  // (a copy has the tab's own record as it was then: what the first did since counts)
  await part("HN-copy-sent", async () => {
    const n = H.chats.list().length, A = await tab(), a = await A.fresh("initial request"), C = await A.copy();
    await A.pick(a); await A.enter(); await sleep(5000);
    const c = await C.fresh("another request"); await sleep(100); await C.enter();
    await C.until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`); await sleep(500);
    const log = await C.ev(`document.querySelector("#log").innerText`);
    ok("HN-copy-sent", c !== a && H.chats.list().length === n + 2 && /another request/.test(log) && !/initial request/.test(log), "copied, sent in the first: New chat in the copy is another chat", { a, c, n: H.chats.list().length - n, log: log.slice(0, 200) });
  });
  await part("HN-copy-changed", async () => {
    const A = await tab(), a = await A.fresh("changed words"); await A.name(a, "Original"); await sleep(500);
    const C = await A.copy(); await sleep(6000);
    await A.pick(a); await A.name(a, "Edited");
    await A.ev(`(document.querySelector("#who").click(), true)`); await A.until(`!!document.querySelector("dialog.host-chat-dlg select")`);
    await A.ev(`(() => { const s = document.querySelector("dialog.host-chat-dlg select"); s.value = "codex"; s.onchange(); [...document.querySelectorAll("dialog.host-chat-dlg button.primary")].at(-1).click(); return true; })()`); await sleep(500);
    await A.close(); await C.reload(); await C.has(a); await sleep(500); await C.pick(a);
    const now = [await C.ev(`document.querySelector("#threads .thread.on").textContent`), await C.ev(`document.querySelector("#who").innerText`), await C.box()];
    ok("HN-copy-changed", /^Edited/.test(now[0]) && /Codex/.test(now[1]) && now[2] === "changed words", "copied, then renamed and given another agent in the first: closed, the copy has it as it was last", now);
  });
  // (with HN-copy-sent before it, whose chats are on the host: else deleting the only one begins a new one, and the copy
  //  keeps the deleted one's name in its tab as long as the first is open)
  await part("HN-copy-deleted", async () => {
    const A = await tab(), a = await A.fresh("words to delete"); await A.name(a, "a deleted name"); await sleep(500);
    const C = await A.copy(); await A.remove(a); await sleep(6000);
    const O = await tab(); await sleep(2500);
    ok("HN-copy-deleted", ![...await A.list(), ...await C.list(), ...await O.list()].includes(a) && !/a deleted name|words to delete/.test((await A.all()) + (await C.all())), "copied, and deleted in the first: it's in no tab, and nothing of it is kept", [await A.list(), await C.list(), await O.list()]);
  }, 2);

  await part("HN-closed", async () => {
    const A = await tab(), a = await A.fresh("closed words"); await sleep(500); await A.close();
    const [B, C] = await Promise.all([tab(), tab()]);
    await Promise.race([B.has(a), C.has(a)]); await sleep(3000);
    const both = [await B.list(), await C.list()], W = both[0].includes(a) ? B : C;
    ok("HN-closed", both.filter((l) => l.includes(a)).length === 1, "a tab closed, then two opened at once: its new chat is in one of them", both);
    await W.pick(a); ok("HN-closed-words", (await W.box()) === "closed words", "…with its words", await W.box());
  });

  await part("HN-address", async () => {
    const A = await tab(), a = await A.fresh("words by address"); await sleep(500); await A.close();
    const B = await tab(`&chat=${a}`);
    ok("HN-address", (await B.seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(a)}`)) && (await B.box()) === "words by address", "the address of a closed tab's new chat, opened: that chat, with its words", [await B.shown(), await B.box(), await B.ev(`document.body.innerText.match(/no longer in this browser/)?.[0]`)]);
    const C = await tab(`&chat=${a}`);
    ok("HN-address-open", (await C.seen(`/open in another tab/.test(document.body.innerText)`, 4000)) && !(await C.list()).includes(a) && (await B.has(a, 500)), "…opened again while that tab has it: said, and it stays there", await C.list());
  });

  // (its tab closed this moment: known for certain only two seconds later)
  await part("HN-address-now", async () => {
    const A = await tab(), a = await A.fresh("first words"); await sleep(500);
    const C = await tab(null);
    await A.close();
    await C.send("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${a}` });
    await C.until(`!!document.querySelector("#first-box, #editor textarea, #editor .mb-block")`);
    const early = await C.ev(`(() => { const e = document.querySelector("#first-box") ?? document.querySelector("#editor textarea"); e?.focus(); return e?.id ?? "none"; })()`);
    await C.send("Input.insertText", { text: "typed while waiting" });
    await C.has(a); await sleep(1500);
    const at = await C.shown(), b = await C.box(), gone = await C.ev(`!!document.querySelector("dialog.host-gone-dlg")`);
    ok("HN-address-now", at === a && /first words/.test(b) && /typed while waiting/.test(b) && !gone, "the address of a new chat whose tab was closed just now, typed in at once: that chat, with both texts", { early, at, a, b, gone });
    await C.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 }); await sleep(500);
    const asks = C.asked.length; await C.reload();
    ok("HN-address-now-left", C.asked.length === asks, "…and nothing is asked as it's left: all of it is kept", C.asked);
  });

  const fill = (T, room) => T.ev(`(() => { localStorage.removeItem("x-fill"); let lo = 0, hi = 11e6; while (hi - lo > 1) { const m = (lo + hi) >> 1; try { localStorage.setItem("x-fill", "x".repeat(m)); lo = m; } catch { hi = m; } } localStorage.setItem("x-fill", "x".repeat(lo - ${room})); return lo; })()`);
  // (its words are in the window that says so alone, the storage being full: they aren't lost by a reload without a question)
  await part("HN-address-full", async () => {
    const A = await tab(), a = await A.fresh("original"); await sleep(700);
    const C = await tab(null); await C.send("Page.navigate", { url: `${origin}/agents/?speed=20&n=1` }); await C.up();
    // (its first paint, which has the box to type in at once, needs the last page's record)
    await C.until(`!!localStorage.getItem("sb-first-paint-v1")`);
    // (the page's program is held back till the words are typed: once it has said where that chat is, they'd be a new chat's)
    const D = `document.querySelector("dialog.host-gone-dlg[open]")`;
    // (from the browser's memory it would come past that)
    await C.send("Network.enable"); await C.send("Network.setCacheDisabled", { cacheDisabled: true });
    await C.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
    await C.send("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${a}` });
    await C.until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(a)} && !!document.querySelector("#first-box")`);
    for (let i = 0; i < 200 && !C.held.length; i++) await sleep(50);
    const held = C.held.length > 0; await fill(C, 5);
    await C.ev(`document.querySelector("#first-box").focus()`); await C.send("Input.insertText", { text: "z".repeat(10024) });
    for (const requestId of C.held.splice(0)) await C.send("Fetch.continueRequest", { requestId });
    await C.send("Fetch.disable"); await C.send("Network.setCacheDisabled", { cacheDisabled: false });
    const there = await C.seen(`${D}?.querySelector("textarea").value.length >= 10024`, 15000);
    await sleep(800); C.asked.length = 0; await C.reload();
    ok("HN-address-full", held && there && C.asked.includes("beforeunload"), "a text for a chat that isn't here, shown to be copied and stored nowhere: asked before the page goes", { held, there, asked: C.asked });
    await A.ev(`(localStorage.removeItem("x-fill"), true)`);
  });

  await part("HN-full", async () => {
    const A = await tab();
    const said = () => A.ev(`(() => { const n = document.querySelector("#draft-unkept"); return n && !n.hidden ? n.textContent : ""; })()`);
    // (the page gives up what it keeps for speed when there's no room: gone first)
    await A.ev(`(localStorage.removeItem("sb-first-paint-v1"), true)`); await fill(A, 5);
    const a = await A.fresh(""); await fill(A, 100); await A.type("unsent"); await sleep(700);
    const note = await said(), s = await A.stored();
    ok("HN-full", !s.ids.includes(a) && /unsent/.test(JSON.stringify(s.drafts)) && /this tab alone/.test(note) && /storage is full/.test(note) && /loses it/.test(note), "no room to keep a new chat for the other tabs: said at its box", { note, s });
    await A.ev(`(localStorage.removeItem("x-fill"), true)`);
    await A.type(" now"); await sleep(700);
    const after = await said(); await A.close();
    const B = await tab();
    ok("HN-full-freed", after === "" && (await B.has(a)), "…room again, and typed in: kept, and in the list once its tab is closed", { after, l: await B.list() });
    // (kept already as the storage fills: it stays so, and nothing is said)
    const b = await B.fresh("kept words"); await sleep(700); await fill(B, 60); await B.type("!"); await sleep(700);
    const is = await B.stored();
    ok("HN-full-later", is.ids.includes(b) && !/this tab alone/.test(await B.ev(`document.querySelector("#draft-unkept")?.textContent ?? ""`)), "one kept before it filled: nothing false is said of it", is.ids);
    await B.ev(`(localStorage.removeItem("x-fill"), true)`);
  });

  await part("HN-crash", async () => {
    const A = await tab(), a = await A.fresh("crash words"); await sleep(500); await A.crash();
    const B = await tab();
    ok("HN-crash", await B.has(a), "a tab that crashed: its new chat is in the next one opened", await B.list());
    await sleep(2500); await B.crash(); await sleep(300);
    await B.send("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${a}` }); await sleep(300); await B.up();
    ok("HN-crash-reload", (await B.has(a)) && (await B.seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(a)}`)) && (await B.box()) === "crash words", "…one loaded again after a crash has its own", [await B.list(), await B.shown(), await B.box()]);
  });

  await part("HN-deleted", async () => {
    const A = await tab(), a = await A.fresh("deleted words"); await A.name(a, "a name of its own"); await sleep(500); await A.away();
    const B = await tab(); const had = await B.has(a);
    await B.remove(a); await sleep(300);
    await A.back(); await sleep(3000);
    const l = await A.list(), all = (await A.all()) + (await B.all());
    ok("HN-deleted", had && !l.includes(a) && !/a name of its own|deleted words/.test(all), "deleted in another tab while the first showed another page: back there, it stays away, and nothing of it is kept", { had, l, all: /a name of its own/.test(all) });
  });

  await part("HN-sent", async () => {
    const n = H.chats.list().length, A = await tab(), a = await A.fresh("sent words"); await A.name(a, "sent elsewhere"); await sleep(500); await A.away();
    const B = await tab(); await B.has(a); await B.pick(a);
    await B.type(" now"); await sleep(100); await B.enter();
    await B.until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`);
    await A.back(); await sleep(3000);
    ok("HN-sent", !(await A.list()).includes(a) && H.chats.list().length === n + 1, "sent in another tab: the first, back, has the chat as the host does, and no unsent one of it", [await A.list(), H.chats.list().length - n]);
  });

  await part("HN-named", async () => {
    const A = await tab(), a = await A.fresh(""); await A.name(a, "only a name"); await A.away();
    const B = await tab(); await sleep(3500); await A.back();
    ok("HN-named", (await A.has(a, 3000)) && !(await B.list()).includes(a), "one with a name and no words yet, another tab opened meanwhile: there as the first is back", [await A.list(), await B.list()]);
  });

  await part("HN-many", async () => {
    const A = await tab(), a = await many(51, A, "lab box", "kept no ");
    await A.reload();
    ok("HN-many-reload", (await A.list()).join() === a.join(), "51 new chats in one tab, loaded again: all of them", (await A.list()).length);
    const other = await A.fresh("the other's words", "other box"); await sleep(500); await A.close();
    const B = await tab(); await B.has(a[50]); await sleep(1000);
    const l = await B.list(), s = await B.stored();
    // (the first two have compact records in the shared list)
    ok("HN-many", [...a, other].every((x) => l.includes(x)) && l.length === 52, "closed, and opened again: all of them, for each has words in it", { n: l.length, first: a.map((x, i) => (l.includes(x) ? 0 : i + 1)).filter(Boolean) });
    ok("HN-many-words", a.every((x, i) => s.drafts[x] === `kept no ${i + 1}.`) && s.drafts[other] === "the other's words", "…with their own words", Object.keys(s.drafts).length);
    if (l.includes(a[0])) await B.pick(a[0]);
    ok("HN-many-box", (await B.box()) === "kept no 1.", "the oldest draft opens in the composer", await B.box());
    // (two more, then a draft from an older page)
    await B.fresh("one more. "); await B.fresh("and one. "); await sleep(500);
    const old = `host-${(Date.now() - 9 * DAY).toString(36)}-longago`;
    await B.ev(`(() => { const r = JSON.parse(localStorage.getItem("${NEW}") ?? "[]"), d = JSON.parse(localStorage.getItem("${DRAFTS}")); r.push({ id: "${old}", host: "${H.transport.keys.id}", page: "gone", at: ${Date.now() - 8 * DAY}, key: "k", choice: { agent: "claude" }, artifacts: [] }); d["${old}"] = "kept no more"; localStorage.setItem("${NEW}", JSON.stringify(r)); localStorage.setItem("${DRAFTS}", JSON.stringify(d)); return true; })()`);
    await B.pick(other);
    await B.ev(`([...document.querySelectorAll("#threads .thost")].find((h) => h.textContent.includes("lab box")).querySelector(".thost-more, .thread-more, button[aria-haspopup], button")?.focus(), true)`);
    await K.ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).filter((h) => h.id !== "${H.transport.keys.id}"))), true)`);
    await B.seen(`![...document.querySelectorAll("#threads .thost")].some((h) => h.textContent.includes("lab box"))`); await sleep(1000);
    const all = await B.all(), after = await B.stored();
    ok("HN-forgotten", !/kept no |one more\. |and one\. /.test(all) && !after.ids.some((x) => a.includes(x) || x === old), "that host forgotten: none of what was typed for it stays, those over the limit and of long ago too", { drafts: Object.values(after.drafts).slice(0, 5), ids: after.ids.length });
    ok("HN-forgotten-other", after.drafts[other] === "the other's words" && (await B.list()).join() === other, "…the other host's does", [after.drafts, await B.list()]);
    await pair(B, H);
  });

  await part("HN-many-closed", async () => {
    // (forgotten with no tab of theirs open: over the limit, and their words are those of a page gone)
    const A = await tab(), a = await many(51, A, "lab box", "left no "); await A.close();
    const s = await K.stored(), B = await tab(null);
    await K.ev(`(localStorage.setItem("x-hosts", localStorage.getItem("sb-hosts-v1")), localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).filter((h) => h.id !== "${H.transport.keys.id}"))), true)`);
    await B.go(); await sleep(1000);
    ok("HN-many-closed", a.every((x) => s.drafts[x]) && !/left no /.test(await B.all()), "51 in a closed tab, their host forgotten before another is opened: no words stay", Object.values((await B.stored()).drafts));
    await K.ev(`(localStorage.setItem("sb-hosts-v1", localStorage.getItem("x-hosts")), localStorage.removeItem("x-hosts"), true)`);
  });

  await part("HN-size", async () => {
    const A = await tab(), size = async (rows) => { await A.ev(`(localStorage.setItem("${NEW}", JSON.stringify(${rows})), true)`); await A.fresh("size "); await sleep(500); const s = await A.stored(); for (const x of await A.list()) await A.remove(x); return s; };
    const row = (n, ch, len) => `Array.from({ length: ${n} }, (_, i) => ({ id: "host-${(Date.now() - 1000).toString(36)}-size" + i, host: "${H.transport.keys.id}", page: "p", at: Date.now(), key: "k", choice: { agent: "claude" }, artifacts: [], title: "${ch}".repeat(${len}) }))`;
    const one = await size(row(17, "a", 16240)), two = await size(row(17, "\u6f22", 6900));
    ok("HN-size", one.bytes <= 262144 && two.bytes <= 262144 && one.bytes > 200000 && two.bytes > 200000, "the new chats kept are 256 KiB at most as they're stored, in any script", [one.bytes, two.bytes]);
    ok("HN-size-ids", one.ids.length === 18 && two.ids.length === 18, "…and whose the others are stays known", [one.ids.length, two.ids.length]);
    // Even the list of ids alone can exceed 256 KiB. Keep the link to each draft.
    await A.ev(`(() => {
      const rows = ${row(2200, "a", 0)};
      localStorage.setItem("${NEW}", JSON.stringify(rows));
      localStorage.setItem("${DRAFTS}", JSON.stringify(Object.fromEntries(rows.map(({ id }) => [id, id]))));
      return true;
    })()`);
    const next = await A.fresh("more words"); await sleep(500);
    const saved = await A.stored();
    ok("HN-size-words", saved.ids.includes(next) && saved.ids.filter((id) => saved.drafts[id] === id).length === 2200, "every draft still has its host when the list of ids alone is over 256 KiB", saved.ids.length);
  });

  await part("HN-turns-kept", async () => {
    // (a chat with its reply all in: nothing more comes from its host that would have the page keep it anew)
    const A = await tab(); await A.fresh("hello there"); await A.enter();
    await A.until(`!!document.querySelector("#log .turn") && document.querySelector("#stop").hidden`); await sleep(2500);
    const id = await A.shown(), row = `document.querySelector("#reader-list .rl-row")`;
    await A.ev(`(document.querySelector('.rd-toggle [data-view=turns]').click(), true)`); await A.until(`!!${row}`);
    await A.ev(`(${row}.querySelector(".rl-star").click(), ${row}.click(), true)`); await A.until(`!document.querySelector("#reader-bar").hidden`);
    await A.ev(`(document.querySelector("#reader-bar .rb-mark").click(), true)`); await A.until(`!!${row}`);
    const look = `(() => { const r = ${row}; return r && document.body.classList.contains("reader-list") ? [r.classList.contains("unread"), !!r.querySelector(".rl-star.on")].join() : "the chat"; })()`, how = (T = A) => T.ev(look);
    // (at once: it isn't in the page's own copy yet)
    const was = await how(); await sleep(200);
    await A.reload(); if ((await A.shown()) !== id) await A.pick(id);
    await A.seen(`!!${row}`, 5000); await sleep(500);
    ok("HN-turns-kept", was === "true,true" && (await how()) === "true,true", "a host's chat in Turns, starred and marked unread, the page loaded again at once: all as it was", { was, now: await how() });
    ok("HN-turns-left", (await A.ev(`localStorage.getItem("sb-host-reader-v1")`)) === null, "…and what the page left as it went is taken in", await A.ev(`localStorage.getItem("sb-host-reader-v1")`));
    // (another tab that has the chat open: each changes something else, a while apart)
    const B = await tab(); if ((await B.shown()) !== id) await B.pick(id); await B.until(`!!${row}`); await sleep(1500);
    await A.ev(`(${row}.click(), true)`); await A.until(`!document.querySelector("#reader-bar").hidden`); await A.ev(`(document.querySelector("#reader-bar .rb-back, #reader-bar button")?.click(), true)`); await A.until(`!!${row}`);
    const star = (T) => T.ev(`(${row}.querySelector(".rl-star").click(), true)`);
    await star(A); await sleep(1700); const off = await how();
    await star(A); await sleep(1700);
    await B.ev(`(${row}.click(), true)`); await B.until(`!document.querySelector("#reader-bar").hidden`); await B.ev(`(document.querySelector("#reader-bar .rb-mark").click(), true)`); await B.until(`!!${row}`); await sleep(1700);
    await A.reload(); if ((await A.shown()) !== id) await A.pick(id);
    await A.seen(`!!${row}`, 5000); await sleep(500);
    ok("HN-turns-tabs", off.endsWith("false") && (await how()) === "true,true", "starred in one tab, then marked unread in another: both stay", { off, now: await how(), b: await how(B) });
    // (…and a star taken off stays off, whatever the other tab still has)
    await star(A); await sleep(1700); await B.ev(`(${row}.click(), true)`); await sleep(1700); await A.reload(); if ((await A.shown()) !== id) await A.pick(id);
    await A.seen(`!!${row}`, 5000); await sleep(500);
    ok("HN-turns-unstar", (await how()) === "false,false", "a star taken off in one tab, the turn read in another: both stay so", { now: await how(), b: await how(B) });
    // (a reply, a star given in the other tab, and at once this one goes, which hasn't heard of the star: the copy has the reply, and the star)
    await A.front(); await A.ev(`(document.querySelector(".rd-toggle [data-view=log]")?.click(), true)`); await sleep(1700);
    await A.type("one more thing"); await A.until(`/one more thing/.test(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").textContent)`); await sleep(100); await A.enter(); await A.until(`document.querySelectorAll("#log > .turn").length > 1 && !!document.querySelector("#log > .turn:last-of-type .status.done")`);
    await star(B); await sleep(150); await A.away(); await sleep(300);
    const kept = await K.ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => { const t = q.result.transaction(["chats", "seen"]), c = t.objectStore("chats").getAll(), s = t.objectStore("seen").getAll(); t.oncomplete = () => { q.result.close(); const r = c.result.find((x) => x.chat === ${JSON.stringify(id)}), e = JSON.parse(r?.json ?? "{}").entries ?? []; ok({ more: e.some((x) => x.text === "one more thing"), done: e.at(-1)?.outcome ?? e.at(-1)?.kind, stars: s.result.find((x) => x.chat === ${JSON.stringify(id)})?.reader?.s ?? null }); }; }; })`);
    ok("HN-kept-going", kept?.more && kept.done === "completed", "the page gone a moment after a reply: this browser's copy of the chat has it", kept);
    ok("HN-kept-going-marks", kept?.stars?.length === 1, "…and the star given in another tab that this one hadn't heard of", kept);
    await B.close();
    // (marked in the moment a page goes, not in this browser's copy yet: left for the next page)
    const D = await tab(); if ((await D.shown()) !== id) await D.pick(id); await D.ev(`(document.querySelector(".rd-toggle [data-view=turns]").click(), true)`); await D.until(`!!${row}`); await sleep(1700);
    const marks = await D.ev(`(() => { const r = ${row}, on = !r.querySelector(".rl-star.on"); r.querySelector(".rl-star").click(); dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); const x = JSON.parse(localStorage.getItem("sb-host-reader-v1") ?? "[]").findLast((x) => x.chat === ${JSON.stringify(id)}), has = (m) => (m?.s ?? []).includes(r.dataset.id); return x ? has(x.mine) === on && has(x.base) !== on : null; })()`);
    ok("HN-marks-going", marks === true, "a star given or taken in the moment the page goes is left for the next page", marks);
    await D.close();
    // (a page keeps a chat a second after its last word: here not, so that only the leaving does)
    const C = await tab(); await C.ev(`(window.__later = window.setTimeout, window.setTimeout = (f, ms, ...a) => (ms === 1000 ? 0 : window.__later(f, ms, ...a)), true)`);
    await C.fresh("asked for its host"); await C.enter(); await C.until(`!!document.querySelector("#log .turn .status.done")`); await sleep(300);
    const other = await C.shown(), copy = () => K.ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => { const c = q.result.transaction("chats").objectStore("chats").getAllKeys(); c.onsuccess = () => { q.result.close(); ok(c.result.some((x) => x[1] === ${JSON.stringify(other)})); }; }; })`);
    const go = (paired) => C.ev(`(() => { const k = "sb-hosts-v1", was = localStorage.getItem(k); localStorage.setItem(k, JSON.stringify(JSON.parse(was).map((h) => ({ ...h, paired: h.paired + ${paired} })))); dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); localStorage.setItem(k, was); return true; })()`);
    const first = await copy(); await go(1); await sleep(500);
    ok("HN-kept-its-host", !!other && !first && !(await copy()), "a page that goes asks for its host first", { other, first, now: await copy() });
    await C.close();
  });

  await part("HN-choice", async () => {
    // Start with 52 full drafts. Opening them writes the oldest two in compact form.
    const folder = join(home, "project"); mkdirSync(folder);
    const choice = { agent: "codex", model: "gpt-5", effort: "high", mode: "read-only/never", folder: realpathSync(folder) };
    const kept = { agent: "open", kept: { agent: "claude", mode: "default" } };
    const at = Date.now() - DAY, id = (i) => `host-${(at + i).toString(36)}-draft${i}`, key = id(99);
    const rows = Array.from({ length: 52 }, (_, i) => ({
      id: id(i), key: i ? id(i) : key, host: H.transport.keys.id, page: "closed", at, typed: at + i, artifacts: [],
      choice: i === 0 ? choice : i === 1 ? kept : { agent: "claude" },
      ...(i === 0 ? { tags: ["landing", "qa"], handle: "lab-tests", title: "My project draft" } : {}),
    }));
    const texts = Object.fromEntries(rows.map((r, i) => [r.id, `draft ${i}`]));
    await K.ev(`(localStorage.setItem("${NEW}", JSON.stringify(${JSON.stringify(rows)})), localStorage.setItem("${DRAFTS}", JSON.stringify(${JSON.stringify(texts)})), true)`);
    const A = await tab(); await A.has(id(0)); await A.close();
    const short = await K.ev(`JSON.parse(localStorage.getItem("${NEW}")).filter((x) => x.only)`);
    ok("HN-choice", short.length === 2 && short.some((x) => x.id === id(0) && x.key === key && x.choice?.mode === choice.mode) &&
      short.some((x) => x.id === id(1) && x.choice?.kept?.agent === "claude" && x.choice.kept.mode === "default"),
      "the two compact drafts keep their chosen and remembered modes and the separate creation key", short);
    const B = await tab(); await B.has(id(0)); await B.pick(id(0));
    const again = await K.ev(`JSON.parse(localStorage.getItem("${NEW}")).find((x) => x.id === "${id(0)}")`);
    const project = (x) => x?.handle === "lab-tests" && x.tags?.join() === "landing,qa";
    ok("HN-choice-project", short.some((x) => x.id === id(0) && x.page !== again?.page && project(x)) && project(again),
      "the project, other tags and agent name survive compaction and reopening in another tab", again);
    ok("HN-choice-title", again?.title === "My project draft" && await B.ev('document.querySelector("#threads .thread.on").textContent.includes("My project draft")'),
      "the title given to the draft survives compaction and reopening", again?.title);
    await B.ev(`(document.querySelector("#send").click(), true)`);
    await B.until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`);
    const log = H.chats.get(await B.shown());
    for (let i = 0; i < 100 && !log.after(0, 100, 1 << 20).some((e) => e.method === "chat.message"); i++) await sleep(50);
    const m = log.meta;
    ok("HN-choice-sent", m.key === key && Object.entries(choice).every(([k, v]) => m[k] === v) &&
      log.after(0, 100, 1 << 20).some((e) => e.method === "chat.message" && e.params.text === texts[id(0)]),
      "the host receives the oldest draft with its agent, model, effort, mode and folder", [m.agent, m.model, m.effort, m.mode, m.folder, m.key]);
  });

  // Fifty older links without a saved choice and fifty complete records. Observe every write from another page.
  await part("HN-room", async () => {
    const rows = Array.from({ length: 100 }, (_, i) => {
      const at = Date.now() - (i < 50 ? 10 : 1) * DAY + i, id = "host-" + at.toString(36) + "-room" + i;
      return { id, host: H.transport.keys.id, page: "left", at, typed: at, ...(i < 50 ? { only: true } : { key: id, artifacts: [], choice: { agent: "claude" } }) };
    });
    const texts = Object.fromEntries(rows.map(({ id }, i) => [id, "still here " + i]));
    await K.ev(`(() => {
      localStorage.removeItem("sb-first-paint-v1");
      localStorage.setItem("${NEW}", JSON.stringify(${JSON.stringify(rows)}));
      localStorage.setItem("${DRAFTS}", JSON.stringify(${JSON.stringify(texts)}));
      window.counts = [];
      window.onstorage = (e) => { if (e.key === "${NEW}") counts.push(JSON.parse(e.newValue ?? "[]").length); };
    })()`);
    await fill(K, 400);
    try {
      const A = await tab(); await A.has(rows[0].id); await A.pick(rows[0].id);
      const note = await A.ev('document.querySelector("#draft-unkept:not([hidden])")?.textContent');
      ok("HN-room-note", /storage is full/.test(note) && /previous draft/.test(note), "no room to save the recovered setup: said at the box", note);
      const other = await tab();
      ok("HN-room-once", !(await other.list()).length && (await A.list()).length === 100 && (await K.stored()).ids.length === 100,
        "another tab leaves all the drafts in the first while storage stays full", [(await A.list()).length, (await other.list()).length]);
      await other.close(); await A.away();
      const counts = await K.ev("counts"), kept = await K.stored();
      ok("HN-room", counts.every((n) => n === 100) && rows.every((r) => kept.ids.includes(r.id)),
        "400 characters free: leaving during recovery never removes a link to the 100 drafts", [counts, kept.ids.length]);
    } finally { await K.ev('(window.onstorage = null, localStorage.removeItem("x-fill"), true)'); }
    const [B, C] = await Promise.all([tab(), tab()]);
    await sleep(2500);
    const both = [...await B.list(), ...await C.list()];
    await B.fresh("unrelated"); await sleep(700);
    const s = await B.stored();
    ok("HN-room-back", rows.every(({ id }) => both.filter((x) => x === id).length === 1 && s.drafts[id] === texts[id] && s.ids.includes(id)),
      "space again, two tabs opening at once: every draft once, with its own words even after new typing", [both.length, s.ids.length, Object.keys(s.drafts).length]);
  }, 0);

  // (a new chat is offered what was used last on its host, and the other parts use Codex there: these are Claude Code's modes)
  const claudeLast = `localStorage.setItem("sb-host-chat-choice-v1", '{"${H.transport.keys.id}":{"agent":"claude"}}')`;
  const choose = async (T, mode) => {
    const click = async (q) => { await T.until('!!document.querySelector(' + JSON.stringify(q) + ')'); await T.ev('document.querySelector(' + JSON.stringify(q) + ').click()'); };
    await click("#attach-add"); await click("#plus-menu button:nth-child(2)");
    await click('dialog.use-dlg input[value="' + mode + '"]');
    await T.until('!document.querySelector("dialog.use-dlg")?.textContent.includes("Saving")');
    await click("dialog.use-dlg .use-x");
    await T.until('!document.querySelector("dialog.use-dlg")');
  };
  const rowOf = (T, id) => T.ev('JSON.parse(localStorage.getItem("' + NEW + '") ?? "[]").find((x) => x.id === "' + id + '")');
  for (const [i, last] of ["default", "acceptEdits"].entries()) await part("HN-mode-" + last, async () => {
    await K.ev(claudeLast);
    const A = await tab(), a = await A.fresh("original words");
    await choose(A, i ? "default" : "acceptEdits");
    const C = await A.copy();
    await A.front(); await choose(A, last);
    await many(50, A, "lab box", "extra ");
    await A.close();
    const short = await rowOf(K, a);
    await C.reload(); await C.has(a); await C.pick(a);
    await C.ev('document.querySelector("#send").click()');
    await C.until('/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")');
    const chat = H.chats.get(await C.shown());
    ok("HN-mode-" + last, short?.only && short.choice?.mode === last && chat.meta.mode === last,
      "the duplicate sends the compact draft with the last mode chosen in the original, " + last, [short, chat.meta.mode]);
  }, i + 1);

  // The two stores can disagree in either direction. Individually fail saves of
  // the shared list so that the tab's own choice is newer, even on a full record.
  const blockList = (T) => T.ev(`(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (this === localStorage && k === "${NEW}") throw new DOMException("Full", "QuotaExceededError");
      set.call(this, k, v);
    };
  })()`);
  await part("HN-session", async () => {
    await K.ev(claudeLast);
    const A = await tab(), a = await A.fresh("another copy"); await choose(A, "acceptEdits");
    await blockList(A); await choose(A, "default");
    const warning = await A.ev('document.querySelector("#draft-unkept:not([hidden])")?.textContent');
    await A.reload(); await A.has(a);
    const row = await rowOf(A, a);
    ok("HN-session", /storage is full/.test(warning) && row?.choice.mode === "default" && (await A.box()) === "another copy",
      "the tab has the newer choice after a failed save, and says so before reload", [warning, row]);
  }, 3);
  await part("HN-tie", async () => {
    const id = "host-" + (Date.now() - DAY).toString(36) + "-tie", x = { id, host: H.transport.keys.id, at: Date.now() - DAY, key: id, artifacts: [], page: "closed" };
    const first = join(home, "project-a"), last = join(home, "project-b");
    mkdirSync(first); mkdirSync(last);
    const A = await tab(null);
    await A.send("Page.navigate", { url: origin + "/favicon.ico" }); await sleep(300);
    await A.ev(`(() => {
      const x = ${JSON.stringify(x)};
      localStorage.setItem("${NEW}", JSON.stringify([{ ...x, choice: { agent: "claude", mode: "acceptEdits", folder: ${JSON.stringify(realpathSync(last))} } }]));
      localStorage.setItem("${DRAFTS}", JSON.stringify({ [x.id]: "keep this" }));
      sessionStorage.setItem("sb-host-draft-v1", JSON.stringify([{ ...x, choice: { agent: "claude", mode: "default", folder: ${JSON.stringify(realpathSync(first))} } }]));
    })()`);
    await A.go(); await A.has(id);
    await A.pick(id);
    await A.ev('document.querySelector("#send").click()');
    await A.until('/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")');
    const m = H.chats.get(await A.shown()).meta;
    ok("HN-tie", m.mode === "default" && m.folder === realpathSync(last),
      "neither choice dated: send in the shared folder with Manual over Accept edits", [m.mode, m.folder]);
  }, 3);

  await part("HN-random", async () => {
    let seed = 27266;
    const random = (n) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
    const ids = [], words = {}, modes = {}, rows = [];
    for (let i = 0; i < 54; i++) {
      const at = Date.now() - DAY + i, id = "host-" + at.toString(36) + "-random" + i;
      ids.push(id); words[id] = "words " + i; modes[id] = random(2) ? "default" : "acceptEdits";
      rows.push({ id, key: id, host: H.transport.keys.id, page: "gone", at, artifacts: [], choice: { agent: "claude", mode: modes[id] } });
    }
    await K.ev(`(localStorage.setItem("${NEW}", JSON.stringify(${JSON.stringify(rows)})), localStorage.setItem("${DRAFTS}", JSON.stringify(${JSON.stringify(words)})), localStorage.removeItem("sb-host-chat-choice-v1"))`);
    let A = await tab();
    const wrong = [];
    for (let i = 0; i < 6; i++) {
      const id = ids[random(4)], full = i % 3 === 1;
      await A.has(id); await A.pick(id);
      const B = await A.copy();
      await A.front();
      const fresh = await A.fresh("extra " + i); words[fresh] = "extra " + i;
      await A.pick(id);
      if (full) await blockList(A);
      modes[id] = modes[id] === "default" ? "acceptEdits" : "default";
      await choose(A, modes[id]);
      if (full || random(2)) { await B.close(); await A.reload(); }
      else { await A.close(); A = B; await A.reload(); }
      await A.has(id);
      const s = await A.stored(), saved = await A.ev(`JSON.parse(localStorage.getItem("${NEW}") ?? "[]")`);
      for (const [key, text] of Object.entries(words)) {
        const r = saved.find((x) => x.id === key);
        if (s.drafts[key] !== text || !r || (modes[key] && r.choice.mode !== modes[key])) wrong.push([i, key, text, s.drafts[key], modes[key], r?.choice.mode]);
      }
    }
    ok("HN-random", !wrong.length, "seed 27266: compact drafts, typing, choosing, full storage, tab copies, closes and reloads keep all texts and last choices", wrong.slice(0, 4));
  }, 2);

  await part("HN-legacy", async () => {
    const at = Date.now() - 10 * DAY, id = "host-" + at.toString(36) + "-legacy";
    const old = { id, host: H.transport.keys.id, page: "gone", at, typed: at, only: true };
    await K.ev(`(localStorage.setItem("${NEW}", JSON.stringify([${JSON.stringify(old)}])), localStorage.setItem("${DRAFTS}", JSON.stringify({"${id}":"original words"})))`);
    const A = await tab(); await A.has(id); await A.pick(id);
    await A.ev('document.querySelector("#send").click()');
    await A.until('/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")');
    const m = H.chats.get(await A.shown()).meta;
    ok("HN-legacy", m.agent === "claude" && m.mode === "default", "an old compact record with no choice reaches the host in Manual mode", [m.agent, m.mode]);
  }, 0);

  await part("HN-folder", async () => {
    const at = Date.now() - DAY, id = "host-" + at.toString(36) + "-folder";
    const old = { id, host: H.transport.keys.id, page: "gone", at, typed: at, only: true, choice: { agent: "claude", mode: "default", folder: realpathSync(home) } };
    await K.ev(`(localStorage.setItem("${NEW}", JSON.stringify([${JSON.stringify(old)}])), localStorage.setItem("${DRAFTS}", JSON.stringify({"${id}":"only in my folder"})))`);
    const call = VerbTable.prototype.call, n = H.chats.list().length;
    let listed = false;
    try {
      VerbTable.prototype.call = async function (name, ...a) {
        const r = await call.call(this, name, ...a);
        if (name === "chat.list" && r.result) { delete r.result.folder; listed = true; }
        return r;
      };
      const A = await tab(); await A.has(id); await A.pick(id);
      await A.ev('document.querySelector("#send").click()');
      const said = await A.seen('/is too old for choosing a folder/.test(document.body.innerText)');
      ok("HN-folder", listed && said && await A.shown() === id && await A.box() === "only in my folder" && H.chats.list().length === n,
        "a host without folders: nothing made, the reason given and the message back in its box", [listed, said, await A.box(), H.chats.list().length - n]);
    } finally { VerbTable.prototype.call = call; }
  }, 1);

  await part("HN-out", async () => {
    const A = await tab(), a = await A.fresh("signed out words"); await A.name(a, "signed out name"); await sleep(500);
    const B = await tab(), b = await B.fresh("signed out too"); await sleep(500); await A.away();
    const C = await B.copy(); await sleep(500);
    await K.ev(`(localStorage.setItem("x-hosts", localStorage.getItem("sb-hosts-v1")), localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
    await sleep(1500);
    // (paired again after: the first page, back, hasn't heard. With the key it had, as only the word of the sign-out went out)
    for (const S of [H, H2].map((h) => h.transport.sessions)) for (const d of S.list().left) S.hello(d.key, { code: S.newCode().code, kind: "browser", name: d.name });
    await K.ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("x-hosts")).map((h) => ({ ...h, paired: h.paired + 1 })))), localStorage.removeItem("x-hosts"), true)`);
    await A.back(); await sleep(3000);
    const all = (await A.all()) + (await B.all()) + (await C.all());
    ok("HN-out", !/signed out (words|name|too)/.test(all) && !(await A.list()).includes(a) && !(await B.list()).includes(b), "a sign-out: nothing typed for a host's new chat, nor its name, in any tab, one that comes back later either", { a: await A.list(), b: await B.list(), left: /signed out (words|name|too)/.exec(all)?.[0] });
  });

  if (mine(0) || exceptions.length) ok("HN-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); H2.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}
process.exit(code);
