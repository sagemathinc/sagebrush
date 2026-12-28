// ci: web-artifacts-files.1 order=26 runner=bun chrome
// The Agents page's first paint (the next UI: first-paint.js, page/first-paint.ts), frame by frame, the page's script
// held back as on a slow line. A reload shows the person's own chats and the chat they were in from the first frame,
// never another agent's name, a demo or a greeting, and nothing in it moves as the real page takes over: the side panel,
// the header, the messages, the box. Words typed and clicks made before the page is there are kept. The record it's drawn
// from: no tool's output, no command, nothing of a host's; bounded; gone at a sign-out and when its chat is deleted; one
// made by somebody else draws text at most. Without one: grey bars, "Loading…" after 2 s, and a way on when the script
// doesn't come.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-first-paint.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, pageError, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : ""}`);
};

// ---- what waits for this browser's files as the page starts: each is told, whatever the one before it does
{
  const had = globalThis.location, doc = globalThis.document, report = globalThis.reportError, told = [], said = [];
  globalThis.location ??= { hostname: "localhost", port: "", origin: "http://localhost", search: "" };
  globalThis.document ??= { body: { classList: { toggle() {} } } }; // (which UI it is, as that's loaded)
  globalThis.reportError = (e) => said.push(e.message);
  const S = await import("./page/state.ts");
  S.filesWait.push(() => told.push(1), () => { throw new Error("one of them"); }, () => told.push(3));
  let threw = null;
  try { S.filesKnown(); } catch (e) { threw = e.message; }
  ok("FP-files-known", told.join() === "1,3" && !threw && said.join() === "one of them" && S.filesWait === null, "a file that can't open as the page starts doesn't keep the others, or the page, from it", { told, threw, said });
  globalThis.reportError = report;
  if (!had) delete globalThis.location;
  if (!doc) delete globalThis.document;
}

let server, H = null;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-first-")), home = mkdtempSync(join(tmpdir(), "sb-agents-firsthome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
const KEY = "sb-first-paint-v1", DB = "sagebrush-agents-chats";
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  const newTab = async () => {
    let t;
    for (let i = 0; i < 100 && !t; i++) t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(t.webSocketDebuggerUrl);
    await socketOpen(cdp);
    let n = 0;
    const waiting = new Map(), T = { held: [], hold: false, me: null, meWait: 0, mathWait: 0, fontWait: 0, noStyle: false, exceptions: [] };
    cdp.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Fetch.requestPaused") {
        const { requestId, request } = m.params;
        if (/\/agents(-[0-9a-f]+)?\.js/.test(request.url)) { if (T.hold) T.held.push(requestId); else void T.send("Fetch.continueRequest", { requestId }); return; }
        if (/sagebrush-math\.js/.test(request.url)) { await sleep(T.mathWait); void T.send("Fetch.continueRequest", { requestId }); return; }
        if (/katex\.min\.css/.test(request.url)) { if (!T.noStyle) void T.send("Fetch.continueRequest", { requestId }); return; }
        if (/KaTeX_/.test(request.url)) { await sleep(T.fontWait); void T.send("Fetch.continueRequest", { requestId }); return; }
        if (m.params.resourceType === "Document") {
          const body = T.page(await (await fetch(request.url)).text());
          return void T.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(body).toString("base64") });
        }
        // (the site's accounts: who is signed in, as T.me says; nobody asked for: 404, as a site without them)
        await sleep(T.meWait);
        const signOut = /logout/.test(request.url);
        if (signOut) T.me = 401;
        void T.send("Fetch.fulfillRequest", { requestId, responseCode: typeof T.me === "number" ? (signOut ? 200 : T.me) : T.me ? 200 : 404, responseHeaders: [{ name: "content-type", value: "application/json" }], body: btoa(JSON.stringify(typeof T.me === "number" ? {} : T.me ?? {})) });
      } else if (m.method === "Page.javascriptDialogOpening") void T.send("Page.handleJavaScriptDialog", { accept: true });
      else if (m.method === "Runtime.exceptionThrown") T.exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    };
    T.send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
    T.ev = async (expression) => { const r = await T.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw pageError(r.exceptionDetails, expression); return r.result?.value; };
    T.until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await T.ev(expr).catch(notYet)) return true; await sleep(30); } return false; };
    T.release = async () => { T.hold = false; for (const requestId of T.held.splice(0)) await T.send("Fetch.continueRequest", { requestId }); };
    T.go = async (path, ready, at = origin) => { await T.send("Page.navigate", { url: at + path }); if (ready && !(await T.until(`location.pathname === ${JSON.stringify(path.split("?")[0])} && document.readyState === 'complete' && (${ready})`))) throw new Error("the page didn't come up: " + path); };
    T.type = (text) => T.send("Input.insertText", { text });
    T.click = async (sel) => { const p = await T.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await T.send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); };
    T.close = () => fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).then(() => cdp.close());
    await T.send("Runtime.enable");
    await T.send("Page.enable"); await plainBox(T.send);
    await T.send("Network.enable");
    await T.send("Network.setCacheDisabled", { cacheDisabled: true });
    await T.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }, { urlPattern: "*/sagebrush-math.js*" }, { urlPattern: "*/katex.min.css*" }, { urlPattern: "*KaTeX_*" }, { urlPattern: "*/api/share/me*" }, { urlPattern: "*/auth/logout*" }] });
    await T.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    return T;
  };
  // (what the browser counts as moved, by itself)
  const SHIFTS = `try { new PerformanceObserver((l) => { for (const e of l.getEntries()) (window.__shifts ??= []).push([Math.round(e.startTime), e.value, ...e.sources.map((s) => (s.node?.id || s.node?.className || s.node?.nodeName) + "")]); }).observe({ type: "layout-shift", buffered: true }); } catch {}`;
  const A = await newTab();
  const REAL = `!document.body.classList.contains('first') && !!document.querySelector('#editor .mb') && !!document.querySelector('#threads [data-thread], #threads .thost')`, BLANK = "/agents/connect/";
  // (each frame of every load: what is shown, and where; `__hide`: a chat's words that mustn't be seen)
  await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/agents/") {
    const F = (window.__frames = []), box = (e) => { if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((x) => Math.round(x * 10) / 10); };
    const look = () => { requestAnimationFrame(look); if (!document.body || !document.querySelector("#first-note") || F.length > 900) return;
      const log = document.querySelector("#log"), R = log.getBoundingClientRect(), msgs = [...log.querySelectorAll(":scope > .user, :scope > .turn")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > R.top && r.top < R.bottom; });
      F.push({ t: Math.round(performance.now()), first: !!document.querySelector("#first-box"), who: document.querySelector("#who")?.innerText ?? "", words: document.body.innerText, bars: !!box(document.querySelector("#first-log")),
        at: { side: box(document.querySelector("nav.side")), agents: box(document.querySelector("#side-agents .sec-h")), newChat: box(document.querySelector("#new")), files: box(document.querySelector("#side-files .sec-h")), board: box(document.querySelector("#side-board")), memory: box(document.querySelector("#side-memory")), who: box(document.querySelector("#who")), menu: box(document.querySelector("#menu")), close: [document.querySelector("#chat-close")].filter((e) => e && getComputedStyle(e).visibility === "visible").map(box)[0] ?? null, top: box(document.querySelector("main > .top")), composer: box(document.querySelector(".composer")), send: box(document.querySelector("#send")), start: [...document.querySelectorAll("#home > *, #home .start > *")].map((e) => [(e.id || e.textContent).slice(0, 20), box(e)]).filter((x) => x[1]) },
        rows: [...document.querySelectorAll("#threads > *")].map((e) => [(e.querySelector(".thread, .thost-name") ?? e).textContent.replace("\\u200b", ""), ...box(e) ?? []]),
        msgs: msgs.map((e) => [e.className, e.textContent.replace(/\\s+/g, " ").slice(0, 30), ...box(e)]),
        // (formulas shown as their TeX; where the words in the last answer's cells are)
        tex: [...log.querySelectorAll(".math[data-tex]")].filter((e) => !e.querySelector(".katex") && box(e)).length, typeset: !!log.querySelector(".katex"),
        cells: msgs.slice(-1).flatMap((e) => [...e.querySelectorAll("th, td")].map((x) => { const g = document.createRange(); g.selectNodeContents(x); return [x.textContent, ...box(g) ?? []]; })),
        lines: msgs.slice(-1).flatMap((e) => [...e.querySelectorAll(".msg > *")].map((x) => [x.tagName, ...box(x) ?? []])) }); };
    requestAnimationFrame(look);
    ${SHIFTS}
  }` });
  const LONG = "Some words to fill a paragraph of an answer, as agents write them. ".repeat(5);
  const answer = (j) => `Answer ${j} with **bold**, \`code\` and a [link](https://example.com/):\n\n- one\n- two *slanted*\n\n${LONG}\n\n\`\`\`python\ndef f(x):\n    return x + ${j}  # a comment\n\`\`\`\n\n| a | b |\n|---|---|\n| 1 | ${j} |\n\n${LONG}`;
  const chatOf = (id, title, n, more = {}) => ({ id, title, named: true, artifacts: [], applied_seq: 0, entries: Array.from({ length: n }, (_, j) => [
    { kind: "user", id: `${id}u${j}`, text: `Question ${j} in ${title} <img src=x onerror=alert(1)>`, mode: "sent", at: 1 },
    { kind: "turn", turn_id: `${id}t${j}`, agent: "Claude", state: "done", outcome: "completed", attention: {}, tools: { [`c${j}`]: { call: `c${j}`, tool: "terminal", name: "Bash", summary: `curl -H token-${j}-SECRETCOMMAND`, status: "ok", output: "SECRETOUTPUT of a file", duration_ms: 400 } }, parts: [{ kind: "tool", call: `c${j}` }, { kind: "message", text: more.text?.(j) ?? answer(j) }] },
  ]).flat(), ...more.fields });
  /** The chats put in the store by a page of the site that opens no database of its own, everything else cleared. */
  const seed = async (T, threads, local = {}, at = origin) => {
    await T.go(BLANK, "true", at);
    await clearDatabases(T.send, at);
    await T.ev(`(async () => {
      localStorage.clear(); sessionStorage.clear();
      const db = await new Promise((r) => { const q = indexedDB.open("${DB}", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); });
      await new Promise((r) => { const tx = db.transaction("threads", "readwrite"); let i = 0; for (const t of ${JSON.stringify(threads)}) tx.objectStore("threads").put({ id: t.id, rev: 1, at: ++i, json: JSON.stringify(t) }); tx.oncomplete = r; });
      db.close();
      for (const [k, v] of Object.entries(${JSON.stringify(local)})) localStorage.setItem(k, v);
    })()`);
  };
  const record = (T) => T.ev(`localStorage.getItem("${KEY}")`);
  /** Reloads with the page's script held for `ms`, `meanwhile` done then; gives every frame drawn. */
  const reload = async (T, { ms = 400, meanwhile, path, wait = 900 } = {}) => {
    T.hold = true;
    await T.ev("window.__old = 1");
    if (path) await T.send("Page.navigate", { url: origin + path }); else await T.send("Page.reload");
    await T.until(`!window.__old && !!document.querySelector("#first-note")`);
    await sleep(ms);
    if (meanwhile) await meanwhile();
    await T.release();
    if (!(await T.until(REAL))) throw new Error("the page didn't come up");
    await sleep(wait);
    return T.ev("window.__frames");
  };
  // (what this browser keeps of its agent's access read `late` ms late, 0: never, so that agent is tried that long; the page's
  //  own 10 s and 30 s short)
  const slowTried = (T, late) => T.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 10000 ? 500 : ms === 30000 ? 5000 : ms, ...a);
    const K = IDBObjectStore.prototype.getAllKeys; IDBObjectStore.prototype.getAllKeys = function (q, ...a) { const r = K.call(this, q, ...a); if (q?.lower !== "grant:") return r;
      window.__asked = (window.__asked ?? 0) + 1; return { get result() { return r.result; }, get error() { return r.error; }, set onsuccess(f) { r.onsuccess = () => { if (${late}) T(f, ${late}); }; }, set onerror(f) { r.onerror = f; } }; }; }` });
  // (SHOTS=folder: pictures of the first paint and of the page after it)
  const shot = async (T, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await T.send("Page.captureScreenshot")).data, "base64")); };
  const uniq = (l) => [...new Set(l.map((x) => JSON.stringify(x)))].map((x) => JSON.parse(x));
  const still = (frames, f) => { const u = uniq(frames.map(f)); return { same: u.length === 1, was: u.slice(0, 4) }; };
  // (a heading's own buttons come beside it: its place and height)
  const spot = (k) => (f) => (/^(agents|files|who)$/.test(k) ? [f.at[k]?.[0], f.at[k]?.[1], f.at[k]?.[3]] : f.at[k]);
  const WRONG = /scripted demo|What should we work on|Ask anything|Use your own|Choose an agent/;
  const CHATS = [chatOf("alpha", "Alpha <b>chat</b>", 2), chatOf("beta", "Beta chat", 3, { fields: { pinned: true } }), chatOf("gamma", "Gamma chat", 8), chatOf("math", "Formulas", 5, { text: (j) => `Take $x_${j}^2 + \\frac{1}{2}$ in a line, then\n\n$$\\sum_{n=1}^\\infty \\frac{1}{n^2} = \\frac{\\pi^2}{6}$$\n\n${LONG}\n\n| A | B |\n| :---: | ---: |\n| Wide Column | Another Wide Column |` })];
  const WIDE = { "sagebrush-files-width": "420", "sb-side-agents-h": "380" };
  const URL_ = (id) => `/agents/?chat=${id}&ui=next&speed=20`;

  // ---- a reload: the person's own page from the first frame, and it stays where it is
  {
    await seed(A, CHATS, WIDE);
    await A.go(URL_("gamma"), REAL);
    await sleep(2500);
    const fr = await reload(A), early = fr.filter((f) => f.first), late = fr.filter((f) => !f.first);
    ok("FP-frames", early.length >= 5 && late.length >= 5, "(frames before and after the page's script)", { early: early.map((f) => f.t), late: late.length });
    ok("FP-first-frame", fr[0].rows.map((r) => r[0]).join("|") === "Pinned|Beta chat|Recent|Formulas|Gamma chat|Alpha <b>chat</b>" && fr[0].at.side[2] === 420 && fr[0].msgs.length >= 1, "the first frame: the side panel as wide as it was, their chats, the end of their chat", { rows: fr[0].rows, side: fr[0].at.side, msgs: fr[0].msgs });
    // (the page itself may say them, as this chat has no agent: then it goes on saying them; words that come and go flashed)
    const said = fr.map((f) => (f.words.match(new RegExp(WRONG, "g")) ?? []).join("|")), since = said.findIndex(Boolean);
    ok("FP-words", !early.some((f) => WRONG.test(f.words) || /Loading/.test(f.words)) && (since < 0 || said.slice(since).every((w) => w === said[since])), "no frame says a demo, a greeting or an agent it isn't sure of", { early: early.length, said: said.map((w, i) => [i, w]).filter(([i, w]) => w !== said[i - 1]).slice(0, 6) });
    for (const k of ["side", "agents", "newChat", "board", "files", "top", "who", "composer", "send"]) { const s = still(fr, spot(k)); ok(`FP-still-${k}`, s.same, `not a pixel's move: ${k}`, s.was); }
    { const s = still(fr, (f) => f.rows); ok("FP-still-rows", s.same, "…the chat list's rows", s.was); }
    { const s = still(fr, (f) => f.msgs.map((m) => [m[0].split(" ")[0], ...m.slice(2)])); ok("FP-still-messages", s.same, "…the messages on the screen", s.was); }
    { const s = still(fr, (f) => f.lines); ok("FP-still-lines", s.same, "…each paragraph, list, table and code block of the last one", s.was); }
    ok("FP-shift", !(await A.ev("window.__shifts?.filter((s) => s[1] > 0) ?? []")).length, "…and the browser counts no layout shift", await A.ev("window.__shifts"));
    ok("FP-inert", await A.ev(`!document.querySelector(".first-was, .first-host, #first-box") && !document.querySelector("#log").hasAttribute("aria-busy") && getComputedStyle(document.querySelector("#first-log")).display === "none"`), "nothing of the first paint stays in the page");
    const rec = await record(A);
    ok("FP-record", rec && rec.length < 60 * 1024 && /Question 7/.test(rec) && !/SECRET/.test(rec) && !/onerror=alert[^)]*\)[^<]*<\\/.test(rec), "the record: under 60 KB, the chat's end in it; no command, no tool's output", { n: rec?.length, m: rec?.match(/.{80}SECRET.{20}/)?.[0] });
  }

  // ---- which agent it has isn't known yet: another tab hasn't answered, the one it remembers neither. None is named
  {
    const none = (l) => l.filter((f) => WRONG.test(f.words) || /Claude/.test(f.who)), late = (l) => l.filter((f) => !f.first).length;
    const who = () => A.ev(`document.querySelector("#who").innerText`), frames = () => A.ev("window.__frames");
    // (another tab, which answers when it's told to; and the page waits for it, however slow the machine is)
    const B = await newTab(), slow = await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 400 ? 30000 : ms, ...a); }` });
    await B.go(BLANK, "true"); await A.send("Page.bringToFront"); // (a page in the background draws no frames)
    await B.ev(`(window.__asked = 0, window.__ch = new BroadcastChannel("sb-agents-live"), window.__ch.onmessage = (e) => { if (e.data === "live?") window.__asked++; }, true)`);
    const f1 = await reload(A, { path: URL_("gamma") }), asked = await B.ev("window.__asked"), said = await who();
    ok("FP-unknown-tab", asked > 0 && late(f1) > 5 && !none(f1).length, "another tab may have the agent: no frame names one till it has answered", { asked, late: late(f1), said, bad: none(f1).slice(0, 1).map((f) => [f.t, f.who]) });
    // (a narrow window's header, two rows once its buttons are there: its first one stays at the top till it's known)
    const inNarrow = async () => { const at = (width) => A.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); await at(800); await sleep(200); const x = await A.ev(`getComputedStyle(document.querySelector("main > .top")).alignContent`); await at(1400); await sleep(200); return x; };
    const waits = await inNarrow(), top = (x) => /^(flex|flow)-start$/.test(x); // (Chrome 159 says flow-start for flex-start)
    // (a message sent meanwhile waits, and no demo answers it)
    const turns = `document.querySelectorAll("#log > .turn, #log > .user").length`, n = await A.ev(turns);
    if (!(await A.ev(`!!document.querySelector("#editor textarea")`))) await A.click("#editor .mb-block, #editor .mb");
    await A.ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await A.type("Hello agent");
    for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    await sleep(500);
    const unsent = async () => ({ n: await A.ev(turns), box: await A.ev(`document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText`) }), sent = await unsent();
    ok("FP-unknown-send", sent.n === n && sent.box.trim() === "Hello agent", "…and a message sent then stays in the box", { was: n, ...sent });
    await B.ev(`(window.__ch.postMessage("live"), true)`);
    ok("FP-unknown-tab-known", (await A.until(`/in another tab/.test(document.querySelector("#who").innerText)`, 5000)) && !(await frames()).some((f) => WRONG.test(f.words)), "…it has: said so, never a demo before", await who());
    await sleep(500);
    { const now = await unsent(); ok("FP-unknown-unsent", now.n === n && now.box.trim() === "Hello agent", "…and the message is still there, sent to nobody", { was: n, ...now }); }
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow.identifier });
    await B.close();
    // (an agent this browser remembers, which takes the connection and answers when it's told to)
    const socks = [], agent = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("", { status: 404 })), websocket: { open(ws) { socks.push(ws); }, message() {} } });
    await A.go(BLANK, "true");
    await A.ev(`(async () => { const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => r(q.result); q.onerror = no; }); await new Promise((r, no) => { const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put({ grant: { id: "g1", agent: "Claude", client: "claude-agent-sdk", folders: ["/"], write: true, run: false, expires: null }, session: "s".repeat(43), port: ${agent.port} }, "grant:first"); tx.oncomplete = r; tx.onerror = no; }); db.close(); return true; })()`);
    const f2 = await reload(A, { path: URL_("gamma"), wait: 1500 });
    ok("FP-unknown-agent", socks.length > 0 && late(f2) > 5 && !none(f2).length, "the agent it remembers hasn't answered: no frame names one, nor a demo", { socks: socks.length, late: late(f2), bad: none(f2).slice(0, 1).map((f) => [f.t, f.who]) });
    for (const ws of socks) ws.close();
    agent.stop(true);
    ok("FP-unknown-agent-known", await A.until(`!!document.querySelector("#who").innerText.trim()`, 8000), "…it isn't there: the header says how it is", await who());
    await A.until(`!document.body.classList.contains("first-head")`, 8000);
    const over = await inNarrow();
    ok("FP-unknown-narrow", top(waits) && !top(over), "a narrow window's header keeps its first row in its place till it's known, and no longer", { waits, over });
    await seed(A, CHATS, WIDE); await A.go(URL_("gamma"), REAL); await sleep(1500);
    await A.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => { const tx = q.result.transaction("meta", "readwrite"); tx.objectStore("meta").delete("grant:first"); tx.oncomplete = () => { q.result.close(); r(true); }; }; })`);
    await reload(A);
  }

  // ---- read further up: there again
  {
    await A.ev(`(document.querySelector("#log").scrollTop = 700, true)`);
    await sleep(100);
    const was = await A.ev(`(() => { const L = document.querySelector("#log").getBoundingClientRect(); const e = [...document.querySelectorAll("#log > .user, #log > .turn")].find((x) => x.getBoundingClientRect().bottom > L.top + 1); return [e.className.split(" ")[0], Math.round(e.getBoundingClientRect().top)]; })()`);
    const fr = await reload(A), m = (f) => { const x = f.msgs[0]; return x && [x[0].split(" ")[0], Math.round(x[3])]; };
    ok("FP-place", JSON.stringify(m(fr[0])) === JSON.stringify(was) && still(fr, m).same, "reloaded while reading further up: the same place, in every frame", { was, seen: still(fr, m).was });
  }

  // ---- formulas: drawn at once as they'll be
  {
    await reload(A, { path: URL_("math") }); await sleep(1500);
    // (their script later than the page's own)
    A.mathWait = 1000;
    const fr = await reload(A, { wait: 2000 }), s = still(fr, (f) => f.msgs.map((m) => m.slice(2)));
    ok("FP-math", fr[0].msgs.length && s.same && (await A.ev(`!!document.querySelector("#log .katex")`)), "a chat with formulas: they take their room from the first frame", s.was);
    A.mathWait = 0;
    ok("FP-math-asked", await A.ev(`["/sagebrush-math.js", "/katex/katex.min.css"].every((p) => { const l = performance.getEntriesByType("resource").filter((e) => new URL(e.name).pathname === p); return l.length > 0 && l[0].startTime < performance.getEntriesByType("resource").find((e) => /agents-[0-9a-f]+\\.js/.test(e.name)).responseEnd; })`), "…their script and styles asked for before the page's own script is there", await A.ev(`performance.getEntriesByType("resource").map((e) => [new URL(e.name).pathname, Math.round(e.startTime), Math.round(e.responseEnd)])`));
    const raw = (l) => l.filter((f) => f.tex).map((f) => [f.t, f.tex]), rawNone = (l) => l.some((f) => f.typeset) && !raw(l).length;
    ok("FP-math-raw", rawNone(fr), "…and are never seen as TeX", raw(fr).slice(0, 3));
    { const c = still(fr, (f) => f.cells); ok("FP-cells", fr[0].first && fr[0].cells.length === 4 && c.same, "a table in it: each column's words at its own side from the first frame", c.was); }
    // (their fonts come 2.9 s after they're asked for; their stylesheet neither comes nor fails)
    for (const [id, late, what] of [["FP-math-late", { fontWait: 2900 }, "their fonts come late"], ["FP-math-no-style", { noStyle: true }, "their stylesheet doesn't come"]]) {
      Object.assign(A, late);
      await reload(A, { wait: 200 }); await A.until(`!!document.querySelector("#log .katex")`, 8000); await sleep(1500);
      const l = await A.ev("window.__frames");
      ok(id, rawNone(l), `…${what}: they're drawn all the same, and no frame has their TeX`, { raw: raw(l).slice(0, 2), n: raw(l).length, typeset: l.find((f) => f.typeset)?.t });
      Object.assign(A, { fontWait: 0, noStyle: false });
    }
  }

  // ---- an agent in this browser: the header says it from the first frame, never a demo or a choice to make
  {
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next", "lp-linux-origin": "http://localhost:1", "lp-agent": "claude" });
    const DEMO = /scripted demo|Choose an agent|Claude or Codex/, there = `/in your browser/.test(document.querySelector("#who").innerText)`;
    const f1 = await reload(A, { path: URL_("gamma") }); await A.until(there, 5000); await sleep(300);
    const all = await A.ev("window.__frames"), bad = all.find((f) => DEMO.test(f.words));
    ok("FP-agent-first", f1.length && !bad && /in your browser/.test(all.at(-1).words), "a first load: a bar, then the agent", bad ? [bad.t, bad.words.match(DEMO)[0]] : all.at(-1).words.slice(-200));
    await sleep(1500);
    const again = await reload(A), b2 = again.find((f) => DEMO.test(f.words) || !/in your browser/.test(f.words)), s = still(again, (f) => f.at.who);
    ok("FP-agent", again.length > 10 && !b2 && s.same, "…a reload: its name from the first frame on, in its place", b2 ? [b2.t, b2.words.slice(-300)] : s.was);
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" }); await A.go(URL_("gamma"), REAL); await sleep(1500);
  }

  // ---- the classic page: bars till its script is there, no demo and no greeting; then itself
  {
    // ("Use your own Claude" is a button of its own)
    const MAYBE = /scripted demo|What should we work on|Ask anything|Choose an agent/;
    const fr = await reload(A, { path: "/agents/?ui=classic&speed=20" }), early = fr.filter((f) => f.bars);
    ok("FP-classic-first", early.length > 3 && early.every((f) => !MAYBE.test(f.words) && !f.first) && await A.ev(`document.body.classList.contains("ui-classic") && !document.body.classList.contains("first") && !!document.querySelector("#who").innerText.trim()`), "the classic page: bars till its script is there", early.find((f) => MAYBE.test(f.words))?.words.slice(0, 300));
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" }); await A.go(URL_("gamma"), REAL); await sleep(1500);
  }

  // ---- a phone
  {
    await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await reload(A, { path: URL_("gamma") }); await sleep(1500);
    const fr = await reload(A, { meanwhile: () => shot(A, "phone-first") });
    await shot(A, "phone-page");
    ok("FP-phone", fr[0].msgs.length && fr[0].at.composer?.[2] > 300, "at a phone's width: the chat and the box from the first frame", fr[0].at);
    for (const k of ["top", "menu", "close", "composer", "send", "msgs"]) { const s = still(k === "close" ? fr.filter((f) => f.at.close) : fr, (f) => (k === "msgs" ? f.msgs.map((m) => m.slice(2)) : f.at[k])); ok(`FP-phone-${k}`, s.same, `…not a pixel's move: ${k}`, s.was); }
    await A.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await A.go(URL_("gamma"), REAL); await sleep(1500);
    await reload(A, { meanwhile: () => shot(A, "wide-first") });
    await shot(A, "wide-page");
  }

  // ---- typed and clicked before the page is there
  {
    await reload(A, { path: URL_("gamma") }); await sleep(1200);
    const fr = await reload(A, { meanwhile: async () => { await A.type("early words"); for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 }); await sleep(60); } });
    await A.type("X");
    ok("FP-typed", (await A.ev(`document.querySelector("#editor textarea")?.value`)) === "early wordXs", "words typed before the page is there are in its box, the caret where it was", await A.ev(`[document.activeElement?.outerHTML.slice(0, 80), document.querySelector("#editor").innerText]`));
    ok("FP-typed-still", still(fr, (f) => f.at.composer).same, "…and the box doesn't move as it's handed over", still(fr, (f) => f.at.composer).was);
    const f2 = await reload(A);
    ok("FP-draft", f2[0].first && (await A.ev(`document.querySelector("#editor").innerText.trim() || document.querySelector("#editor textarea")?.value`)) === "early wordXs", "the draft is there again after a reload");
    // (left before the page came: kept all the same)
    A.hold = true;
    await A.send("Page.reload"); await sleep(500); await A.type(" more"); A.held.length = 0; await A.send("Page.reload"); await sleep(300); await A.release(); await A.until(REAL); await sleep(300);
    ok("FP-draft-left", /early wordXs more/.test(await A.ev(`document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText`)), "…and words typed in a page left before its script came", await A.ev(`document.querySelector("#editor").innerHTML`));
    await A.ev(`(localStorage.removeItem("sagebrush-agents-drafts-v1"), true)`);
    await reload(A, { path: URL_("gamma"), meanwhile: async () => { await A.click('#threads [data-was="alpha"]'); await sleep(80); await A.type("for alpha"); } });
    ok("FP-click", (await A.until(`new URLSearchParams(location.search).get("chat") === "alpha" && document.querySelector('#threads .thread.on')?.dataset.thread === "alpha"`, 3000)) && (await A.ev(`document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText`)).trim() === "for alpha" && !(await A.ev(`JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}").gamma`)), "a chat clicked before the page is there is shown once it is, what's typed after the click in its box", await A.ev(`[location.search, document.querySelector("#editor").innerText, localStorage.getItem("sagebrush-agents-drafts-v1")]`));
    await A.ev(`(document.querySelector('#threads [data-thread="gamma"]').click(), true)`); await sleep(1300);
    await reload(A, { meanwhile: async () => { await A.type("sent early"); for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); await sleep(60); } });
    ok("FP-sent", (await A.until(`[...document.querySelectorAll("#log .user")].filter((e) => /sent early/.test(e.textContent)).length === 1`, 6000)) && !(await A.ev(`(document.querySelector("#editor textarea")?.value ?? "").trim()`)), "a message sent before the page is there is sent once it is, once", await A.ev(`document.querySelector("#log").innerText.slice(-200)`));
    await sleep(2500);
    // (and one sent when the page is there, but not yet known which agent it has: the other tabs asked for 4 s)
    const asks = await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 400 ? 4000 : ms, ...a); }` });
    await reload(A, { wait: 300 });
    await A.ev(`(document.querySelector("#editor textarea").focus(), true)`); await A.type("sent meanwhile");
    for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    const there = `[...document.querySelectorAll("#log .user")].filter((e) => /sent meanwhile/.test(e.textContent)).length`, box = `(document.querySelector("#editor textarea")?.value ?? "").trim()`;
    await sleep(300);
    const held = await A.ev(`[!document.querySelector("#who").innerText.trim() || document.body.classList.contains("first-head"), ${there}, ${box}]`);
    const went = await A.until(`${there} === 1`, 8000); await sleep(800);
    ok("FP-sent-waited", held[0] && held[1] === 0 && held[2] === "sent meanwhile" && went && (await A.ev(`[${there}, ${box}]`)).join() === "1,", "a message sent before it's known which agent there is waits, and goes by itself, once", { held, went, now: await A.ev(`[${there}, ${box}]`) });
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: asks.identifier });
    await sleep(2500);
    // (and while the agent this browser remembers is still tried, after the header has stopped waiting for that)
    const slow = async (late, words) => {
      const s = await slowTried(A, late);
      await reload(A, { wait: 900 });
      await A.ev(`(document.querySelector("#editor textarea").focus(), true)`); await A.type(words);
      for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
      await sleep(900);
      const mine = `[...document.querySelectorAll("#log .user")].filter((e) => e.textContent.includes(${JSON.stringify(words)})).length`, busy = `document.querySelector("#send").getAttribute("aria-busy")`, all = `[${mine}, ${box}, ${busy}, document.querySelector("#toast:not([hidden])")?.textContent ?? ""]`;
      const waits = await A.ev(`[!!window.__asked && !document.body.classList.contains("first-head"), ...${all}]`);
      await shot(A, `sent-${late ? "slow" : "never"}`);
      return { waits, mine, all, end: async () => { await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier }); await sleep(2500); } };
    };
    const a = await slow(3500, "sent while tried"), wentA = await A.until(`${a.mine} === 1`, 8000); await sleep(800);
    const endA = await A.ev(a.all);
    ok("FP-sent-tried", a.waits.join("|") === "true|0|sent while tried|true|" && wentA && endA[0] === 1 && endA[1] === "" && endA[2] === null, "a message sent while the last agent is still tried waits for that, its button turning, and goes once", [a.waits, endA]);
    await a.end();
    // (changed while it waits: what's sent is never what the person has changed since, and that it wasn't is said)
    const d = await slow(3500, "as first written"); await A.type(" and more"); const toldD = await A.until(`/wasn't sent: it's in the box/.test(${d.all}[3])`, 12_000), endD = await A.ev(d.all);
    ok("FP-sent-changed", d.waits[1] === 0 && d.waits[3] === "true" && toldD && endD[0] === 0 && endD[1] === "as first written and more" && endD[2] === null, "one changed in the box while it waits: not sent, said, the words as they are now in the box", [d.waits, endD]);
    await A.ev(`(localStorage.removeItem("sagebrush-agents-drafts-v1"), true)`); await d.end();
    const b = await slow(0, "never sent"); const said = await A.until(`/wasn't sent: it's in the box/.test(${b.all}[3])`, 8000); await sleep(300); const endB = await A.ev(b.all);
    ok("FP-sent-never", b.waits[1] === 0 && b.waits[3] === "true" && said && endB[0] === 0 && endB[1] === "never sent" && endB[2] === null, "…and when that never ends: not sent, said, its words still in the box", [b.waits, endB]);
    await A.ev(`(localStorage.removeItem("sagebrush-agents-drafts-v1"), true)`);
    await b.end();
  }

  // ---- another chat than the record's, Home, no record
  {
    const fr = await reload(A, { path: URL_("beta") }), early = fr.filter((f) => f.first);
    ok("FP-other", early.length > 3 && early.every((f) => f.rows.length === 6 && !f.msgs.length && f.bars && !WRONG.test(f.words) && !/Gamma chat.*in|Question/.test(f.words)) && still(fr, (f) => f.rows).same && fr.at(-1).msgs.length > 0, "another chat's address: the chat list, and grey bars for the chat", { early: early.length, f: early[0]?.rows, msgs: early[0]?.msgs, bars: early[0]?.bars });
    const h = await reload(A, { path: "/agents/?home&ui=next" }), he = h.filter((f) => f.first || !f.at.who);
    ok("FP-home", he.length > 3 && h.every((f) => !f.at.top && !f.msgs.length) && still(h, (f) => f.rows.map((r) => r.slice(0, 5))).same, "Home: no chat in any frame", still(h, (f) => f.rows).was);
    const hs = still(h, (f) => f.at.start);
    ok("FP-home-start", he.length > 3 && h[0].at.start.some((x) => /^Explore in 3D/.test(x[0])) && hs.same, "…and its buttons are all there from the first frame, where they stay", hs.was);
    // (a first visit, and one with "Add a host" there)
    await seed(A, [], {});
    const v = await reload(A, { path: "/agents/?ui=next" }), vs = still(v, (f) => f.at.start);
    ok("FP-home-visit", v.length > 3 && v[0].at.start.some((x) => /^Explore in 3D/.test(x[0])) && vs.same, "a first visit: the same", vs.was);
    await seed(A, [], { "sb-hosts-preview": "1" });
    const w = await reload(A, { path: "/agents/?ui=next" }), ws = still(w, (f) => f.at.start);
    ok("FP-home-host", w.length > 3 && w[0].at.start.some((x) => x[0] === "sb-hosts-home") && ws.same, "…with Add a host among them, where the page offers it", ws.was);
    // (a build that names this site's installer has it written into the page: web/build.ts)
    const kept = [{ urlPattern: "*/agents/agents*.js*" }, { urlPattern: "*/sagebrush-math.js*" }, { urlPattern: "*/katex.min.css*" }, { urlPattern: "*KaTeX_*" }, { urlPattern: "*/api/share/me*" }, { urlPattern: "*/auth/logout*" }];
    let built = "";
    A.page = (html) => html.replace(/(id="sb-hosts-home" data-at=")([^"]*)"/, (_, a, sites) => { built = sites; return `${a}example.org ${new URL(origin).hostname}"`; });
    await seed(A, [], {});
    await A.send("Fetch.enable", { patterns: [...kept, { urlPattern: "*/agents/?ui=next", resourceType: "Document" }] });
    const x = await reload(A, { path: "/agents/?ui=next" });
    await A.send("Fetch.enable", { patterns: kept });
    ok("FP-home-site", x[0].at.start.some((e) => e[0] === "sb-hosts-home") && !v[0].at.start.some((e) => e[0] === "sb-hosts-home"), "…or where the build says the site has a host's installer, and nowhere else", { built, was: x[0].at.start.map((e) => e[0]) });
    // (a build without the 3D view says so in the page: its buttons never shown before the page's script is there)
    let had3d = null;
    A.page = (html) => html.replace(/(<section id="home" data-3d=")([^"]*)"/, (_, a, sites) => { had3d = sites; return `${a}"`; });
    await seed(A, [], {});
    await A.send("Fetch.enable", { patterns: [...kept, { urlPattern: "*/agents/?ui=next", resourceType: "Document" }] });
    const y = await reload(A, { path: "/agents/?ui=next" }), ye = y.filter((f) => f.first);
    await A.send("Fetch.enable", { patterns: kept });
    ok("FP-home-flat", had3d === "*" && ye.length > 3 && ye.every((f) => f.at.start.length > 2 && !f.at.start.some((e) => /3D/.test(e[0]))), "…and where the build has no 3D view, neither of its buttons while the page starts", { had3d, n: ye.length, was: ye[0]?.at.start.map((e) => e[0]) });
    await A.go(URL_("gamma"), REAL); await sleep(1500);
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" });
    const n = await reload(A, { path: URL_("gamma"), wait: 2500 }), ne = n.filter((f) => f.first);
    ok("FP-none", ne.length > 3 && ne.every((f) => !f.rows.length && !f.msgs.length && f.bars && !WRONG.test(f.words)), "no record: grey bars, no words", { words: ne[0]?.words, rows: ne[0]?.rows });
    for (const k of ["side", "agents", "newChat", "board", "files", "top", "composer"]) { const s = still(n, spot(k)); ok(`FP-none-${k}`, s.same, `…in the final layout: ${k}`, s.was); }
  }

  // ---- slow, and a script that doesn't come
  {
    A.hold = true;
    await A.ev("window.__old = 1"); await A.send("Page.reload"); await A.until(`!window.__old && !!document.querySelector("#first-note")`);
    const note = `(() => { const n = document.querySelector("#first-note"); return getComputedStyle(n).visibility === "visible" ? n.innerText : ""; })()`;
    await sleep(1000); const soon = await A.ev(note); await sleep(1700); const then = await A.ev(note);
    ok("FP-loading", soon === "" && then === "Loading…", "a slow load says so after 2 s", { soon, then });
    for (const requestId of A.held.splice(0)) await A.send("Fetch.failRequest", { requestId, errorReason: "ConnectionReset" });
    ok("FP-failed", await A.until(`/^This page didn't load\\. ?\\s*Reload$/.test(${note})`, 4000), "a script that doesn't come: said, with Reload", await A.ev(note));
    await A.ev("window.__old = 1"); await A.click("#first-note button"); await A.until(`!window.__old && !!document.querySelector("#first-note")`); await sleep(300);
    for (const requestId of A.held.splice(0)) await A.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/javascript" }], body: Buffer.from("throw new Error('broken')").toString("base64") });
    ok("FP-broken", await A.until(`/^This page didn't load/.test(${note})`, 4000), "…nor one that breaks as it starts", await A.ev(note));
    A.hold = false;
    await A.click("#first-note button");
    ok("FP-reload", await A.until(REAL), "…which loads it");
  }

  // ---- a site that said the script is missing, once, with the headers that keep a file for good: Reload gets past it
  {
    let gone = true, asked = 0;
    const site = createServer(async (q, s) => {
      const script = /^\/agents\/agents-[0-9a-f]+\.js$/.test(q.url);
      if (script) asked++;
      if (script && gone) { s.writeHead(404, { "content-type": "text/plain", "cache-control": "public, max-age=31536000, immutable" }); s.end("gone"); return; }
      const r = await fetch(origin + q.url, { method: q.method }), b = Buffer.from(await r.arrayBuffer());
      s.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain", "cache-control": script ? "public, max-age=31536000, immutable" : "no-cache" }); s.end(b);
    });
    await new Promise((r) => site.listen(0, "127.0.0.1", r));
    const at = `http://127.0.0.1:${site.address().port}`, T = await newTab(), FAILED = `/^This page didn't load/.test(document.querySelector("#first-note")?.innerText ?? "")`;
    await T.send("Fetch.disable"); await T.send("Network.setCacheDisabled", { cacheDisabled: false });
    await T.send("Page.navigate", { url: at + "/agents/?ui=next" });
    const missing = await T.until(FAILED);
    gone = false;
    const before = asked;
    await T.ev("window.__old = 1"); await T.send("Page.navigate", { url: at + "/agents/?ui=next&again" });
    const still404 = await T.until(`!window.__old && ${FAILED}`), kept = asked === before;
    await T.click("#first-note button");
    ok("FP-missing-kept", missing && still404 && kept && (await T.until(`!document.body.classList.contains('first') && !!document.querySelector('#editor .mb')`)), "the script's absence kept by the browser: Reload asks the site again, and the page loads", { missing, still404, kept, asked });
    await T.close(); site.close();
  }

  // ---- storage denied
  {
    const { identifier } = await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/agents/") for (const s of ["localStorage", "sessionStorage"]) Object.defineProperty(window, s, { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });` });
    A.exceptions.length = 0;
    const fr = await reload(A), early = fr.filter((f) => f.first);
    ok("FP-denied", early.length > 3 && early.every((f) => !WRONG.test(f.words)), "a browser that keeps nothing: the page starts, bars first", { e: A.exceptions.slice(0, 2), n: early.length });
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }

  // ---- the first paint is the next UI's and the page then the classic one: its own box and chat, nothing over them
  {
    await A.go(URL_("gamma"), REAL); await sleep(1500);
    const kept = await record(A);
    const { identifier } = await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return k === "sb-ui" ? (document.readyState === "loading" ? "next" : "classic") : get.call(this, k); }; }` });
    let had = false;
    await reload(A, { path: "/agents/?chat=gamma&speed=20", meanwhile: async () => { had = await A.ev(`!!document.querySelector("#first-box") && !!document.querySelector(".first-was")`); } });
    ok("FP-classic", had && await A.ev(`document.body.classList.contains("ui-classic") && document.querySelector("#side-board").hidden && document.querySelector("#side-memory").hidden && !document.querySelector("#first-box, .first-was") && !!document.querySelector("#editor .mb")?.getClientRects().length`), "the classic page after all: nothing of the first paint over it", { had, n: await A.ev(`[document.body.className, document.querySelectorAll("#log > .turn").length, !!document.querySelector("#first-box")]`) });
    ok("FP-classic-record", (await record(A)) === null, "…and it keeps no record, which would lay the next page out as the next UI's");
    // (Home, as the first paint laid it out, its Board row shown: the classic page has none, its chat and header are there)
    await A.ev(`(localStorage.setItem("sb-first-paint-v1", ${JSON.stringify(JSON.stringify({ ...JSON.parse(kept), board: true }))}), true)`);
    let home = false;
    await reload(A, { path: "/agents/?speed=20", meanwhile: async () => { home = await A.ev(`document.body.classList.contains("file-main") && !document.querySelector("#side-board").hidden`); } });
    const left = await A.ev(`({ body: document.body.className, board: document.querySelector("#side-board").hidden, header: !!document.querySelector("#connect").getClientRects().length, log: !!document.querySelector("#log").getClientRects().length })`);
    ok("FP-classic-home", home && !/file-main|home-empty|board-on|first/.test(left.body) && left.board && left.header && left.log, "…nor is Home's layout left, which hides the classic page's header", { home, left });
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }

  // ---- a record somebody made
  {
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" });
    await A.go(URL_("gamma"), REAL); await sleep(2500);
    const mine = JSON.parse(await record(A));
    let deep = "x"; for (let i = 0; i < 3000; i++) deep = ["div", "", deep];
    const evil = {
      markup: { ...mine, head: { name: "<img src=x onerror=window.__pwned=1>", where: "<b>x</b>" }, log: { ...mine.log, items: [["div", "user", { h: 40, i: "x" }, "<img src=x onerror=window.__pwned=2>"], ["script", "", "window.__pwned=3"], ["img", "", { src: "x", onerror: "window.__pwned=4" }], ["iframe", "", { src: "javascript:window.__pwned=5" }], ["div", "ws-error sb-hosts-cmd", { onclick: "window.__pwned=6", style: "position:fixed", href: "javascript:1", w: "9;position:fixed", h: 1e99 }, "t"], ["a", "", { href: "javascript:window.__pwned=7" }, "a"], ["style", "", "body{display:none}"]] } },
      types: { v: 1, list: 7, chat: {}, head: [], log: "x", asks: "y", w: null, listTop: {} },
      odd: { ...mine, list: [null, 7, [], [[]], ["trow"], ["div", {}, null], ["div", "trow", ["button", "thread", { i: "nochat" }, "NOT YOURS"]], ["host", "x", 5], ["host", {}, -1]], log: { items: [null, 7, ["div"]], top: "a", sh: -5, w: "b", at: 9 }, topH: 1e9, wrapH: -3, boxH: "z" },
      deep: { ...mine, log: { ...mine.log, items: [deep, deep] } },
      wide: { ...mine, list: Array.from({ length: 3000 }, () => ["div", "", "z"]) },
      huge: null, text: null, array: [1, 2],
    };
    for (const [name, v] of Object.entries(evil)) {
      const raw = name === "huge" ? JSON.stringify({ ...mine, pad: "x".repeat(3e6) }) : name === "text" ? "{not json" : JSON.stringify(v);
      await A.go(BLANK, "true");
      await A.ev(`(localStorage.setItem("${KEY}", ${JSON.stringify(raw)}), true)`);
      A.exceptions.length = 0;
      let seen = null;
      const fr = await reload(A, { path: URL_("gamma"), ms: 250, wait: 300, meanwhile: async () => { seen = await A.ev(`({ bad: document.querySelectorAll("#log img, #log a, #log iframe, #log .ws-error, #log .sb-hosts-cmd, #log [style*=fixed], #log [onclick], #who img, #log script, #log style").length, n: document.querySelectorAll("#log *, #threads *").length, top: document.querySelector("main > .top").getBoundingClientRect().height, words: document.body.innerText })`); } });
      const pwned = await A.ev(`window.__pwned ?? null`), rows = fr.at(-1).rows.map((r) => r[0]);
      ok(`FP-hostile-${name}`, pwned === null && seen.bad === 0 && seen.n < 9000 && seen.top <= 400 && !/NOT YOURS/.test(seen.words) && !(name === "huge" && /Question/.test(seen.words)) && !A.exceptions.length && rows.includes("Gamma chat") && fr.at(-1).msgs.length > 0, `a record not the page's own (${name}): text at most, and the page comes up`, { pwned, ...seen, words: undefined, e: A.exceptions.slice(0, 2), rows });
    }
  }

  // ---- a chat deleted; signed out
  {
    await A.go(URL_("gamma"), REAL); await sleep(2500);
    ok("FP-had", /Question 7/.test((await record(A)) ?? ""), "(the chat is in the record)");
    const old = await record(A);
    await A.ev(`(document.querySelector('#threads [data-thread="gamma"]').closest(".trow").querySelector(".thread-more").click(), true)`);
    await A.ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
    const gone = await A.until(`!/Gamma|Question 7/.test(localStorage.getItem("${KEY}") ?? "")`, 200);
    await sleep(700);
    ok("FP-deleted", gone && !/Gamma/.test((await record(A)) ?? ""), "a chat deleted is at once in no record", (await record(A))?.slice(0, 200));
    // (an old record all the same, another tab's say)
    await A.go(BLANK, "true"); await A.ev(`(localStorage.setItem("${KEY}", ${JSON.stringify(old)}), true)`);
    const fr = await reload(A, { path: URL_("gamma") });
    ok("FP-deleted-old", !fr.some((f) => /Gamma chat|Question 7/.test(f.words)), "…and one written before doesn't show it again", fr[0].rows);

    A.me = { name: "Ada", email: "ada@example.com", account_id: "acct-1" };
    // (the chats made above are this account's: agent-chat/chat-space.ts)
    await A.ev(`(async () => localStorage.setItem("sagebrush-agents-chats-of", [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\\nacct-1")))].map((b) => b.toString(16).padStart(2, "0")).join("") + " 1"))()`);
    await A.go(URL_("beta"), `${REAL} && !!document.querySelector("#acctslot .sbacct-btn")`); await sleep(2500);
    const B = await newTab(); B.me = A.me;
    await B.go(URL_("beta"), REAL); await sleep(1500);
    ok("FP-out-had", /Beta/.test((await record(A)) ?? ""), "(signed in, a record is kept)");
    // (the site says so to every tab)
    B.me = 401;
    A.hold = true;
    await A.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu button")].find((b) => b.textContent === "Sign out").click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child").click(), window.__old = 1, true)`);
    await A.until(`!window.__old && !!document.querySelector("#first-note")`, 15000);
    await sleep(300);
    ok("FP-out", (await record(A)) === null && !/Beta chat|Question/.test(await A.ev("document.body.innerText")), "signed out: none of it is left, as the page comes back", (await record(A))?.slice(0, 200));
    await B.ev(`(document.querySelector('#threads [data-thread="alpha"]')?.click(), true)`); await sleep(1500);
    ok("FP-out-tab", (await record(B)) === null, "…and another tab, open since before, writes none again");
    await B.go(BLANK, "true"); ok("FP-out-tab-left", (await record(A)) === null, "…nor as it's left");
    await B.close(); await A.release(); await A.until(REAL); A.me = null;
  }

  // ---- kept by the browser for Back: a newer page's record stays
  {
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" });
    await A.go(URL_("beta"), REAL); await sleep(2500);
    const [kept, after] = await A.ev(`(async () => {
      localStorage.removeItem("${KEY}"); dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      const kept = localStorage.getItem("${KEY}"); localStorage.setItem("${KEY}", "a newer page's");
      await new Promise((r) => setTimeout(r, 1500));
      // (left again, with nothing done in it)
      dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      return [kept, localStorage.getItem("${KEY}")];
    })()`);
    ok("FP-held", /"chat":"beta"/.test(kept ?? "") && after === "a newer page's", "a page kept for Back writes its record as it goes, and none after", [kept?.slice(0, 200), after?.slice(0, 200)]);
  }

  // ---- a browser that keeps nothing, Back from its cache: the page stays while something typed or said is in it alone, and
  //      says so; with nothing in it, it loads afresh
  {
    const { identifier } = await A.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/agents/") { Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined }); for (const s of ["localStorage", "sessionStorage"]) Object.defineProperty(window, s, { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } }); }` });
    const back = () => A.ev(`(window.__old = 1, dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })), dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`);
    const SAID = `window.__old && !document.querySelector("#older-copy").hidden && /isn't saved/.test(document.querySelector("#older-copy").textContent)`;
    const open = async (ui) => {
      await A.go(BLANK, "true");
      await A.go(`/agents/?ui=${ui}&speed=20`, `!document.body.classList.contains('first') && !!document.querySelector('#editor .mb')`);
      // (the next UI starts at Home: its chat, then its box)
      if (ui === "next") await A.click("#threads .thread");
      await A.until(`document.querySelector("#editor").getClientRects().length > 0`);
      await A.click("#editor");
    };
    for (const ui of ["next", "classic"]) {
      await open(ui);
      await A.type("only in this page");
      const typed = await A.until(`/only in this page/.test(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText)`, 5000);
      await back();
      const said = await A.until(SAID, 8000);
      await sleep(1500);
      const now = await A.ev(`({ same: !!window.__old, box: document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText })`);
      ok(`FP-denied-back-${ui}`, typed && said && now.same && /only in this page/.test(now.box), "a browser that keeps nothing: back from its cache the page stays with what was typed, and says it isn't saved", { typed, said, ...now });
    }
    // (the classic page's chats, stored in this page alone: the save done, and one still waiting as it goes)
    for (const [id, wait] of [["FP-denied-back-chat", 1000], ["FP-denied-back-chat-now", 0]]) {
      await open("classic");
      await A.type("said in this page"); for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
      const sent = await A.until(`/said in this page/.test(document.querySelector("#log").innerText)${wait ? ` && !/Working/.test(document.querySelector("#log").innerText)` : ""}`, 15000);
      await sleep(wait);
      await back();
      const said = await A.until(SAID, 8000);
      await sleep(1500);
      const now = await A.ev(`({ same: !!window.__old, log: document.querySelector("#log").innerText.slice(0, 200) })`);
      ok(id, sent && said && now.same && /said in this page/.test(now.log), "the same for a chat of the classic page", { sent, said, ...now });
    }
    for (const ui of ["next", "classic"]) {
      await open(ui);
      await sleep(600);
      await back();
      ok(`FP-denied-back-${ui}-none`, await A.until(`!window.__old && !!document.querySelector('#editor .mb')`, 8000), "with nothing typed or said it loads afresh", await A.ev(`document.querySelector("#older-copy").innerText`).catch(String));
    }
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await A.go(BLANK, "true");
  }

  // ---- Home, and a notebook that was open: opened again, everything comes where it stays
  {
    await seed(A, [], { "sb-ui": "next" });
    await A.go("/agents/?ui=next&speed=20", REAL);
    const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`;
    await A.until(`!!${REG}`);
    const nb = JSON.stringify({ cells: Array.from({ length: 12 }, (_, i) => ({ cell_type: i % 3 ? "code" : "markdown", id: `c${i}`, metadata: {}, source: [i % 3 ? `x${i} = ${i}` : `## Part ${i}`], ...(i % 3 ? { execution_count: null, outputs: [] } : {}) })), metadata: {}, nbformat: 4, nbformat_minor: 5 });
    await A.ev(`(async () => { for (const [p, t] of ${JSON.stringify([["/Long.ipynb", nb], ["/a.txt", "a"], ["/b.txt", "b"]])}) await ${REG}.createByPerson(p, new TextEncoder().encode(t)); return true; })()`);
    const moved = () => A.ev(`(window.__shifts ?? []).filter((s) => s[1] > 0.0001)`), rows = `document.querySelectorAll("#side-files-body .ft-row")`;
    await A.until(`${rows}.length >= 5`); await sleep(1500);
    await reload(A, { path: "/agents/?ui=next&speed=20&again=1", wait: 2500 });
    ok("FP-home-still", (await A.until(`${rows}.length >= 5`)) && !(await moved()).length && await A.ev(`document.querySelector('#home [data-home="explore3d"]').offsetHeight > 0`), "Home: its buttons, the chats and the files come where they stay", await moved());
    ok("FP-home-bars", await A.ev(`getComputedStyle(document.querySelector("#threads")).getPropertyValue("--first-n")`) === "1", "…with one chat, one bar stands for it");
    await A.ev(`([...${rows}].find((r) => /Long/.test(r.textContent)).click(), true)`);
    await A.until(`document.querySelectorAll("#artifacts .cell").length === 12 && !document.querySelector(".nb-opening")`); await sleep(1500);
    await reload(A, { path: "/agents/?ui=next&speed=20&again=2", wait: 3500 });
    ok("FP-notebook-still", (await A.until(`document.querySelectorAll("#artifacts .cell").length === 12`)) && !(await moved()).length, "a notebook that was open: its toolbar and its cells come together, where they stay", await moved());
  }

  // ---- a host's chats: how many, never whose
  {
    const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
    H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
    await seed(A, CHATS, { ...WIDE, "sb-ui": "next" });
    await A.go(`/agents/?chat=gamma&ui=next&speed=20#${H.transport.pairing().query}`, REAL);
    await A.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await A.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await A.until(`/on lab box/.test(document.querySelector("#who").innerText)`, 15000);
    await A.until(`!!document.querySelector("#editor .mb-block, #editor textarea")`);
    await A.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
    await A.type("hostword one"); for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    await A.until(`document.querySelectorAll("#log .turn").length === 1 && !/Working/.test(document.querySelector("#log").innerText)`, 20000);
    await sleep(2500);
    const rec = await record(A);
    ok("FP-host-record", rec && !/hostword|lab box|Claude Code/.test(rec) && /"host"/.test(rec), "the record has a host's rows as a number: no name, no title, no word", rec?.match(/.{60}(hostword|lab box|Claude Code).{20}/)?.[0]);
    A.meWait = 700;
    const fr = await reload(A, { wait: 2500 }), unsure = fr.filter((f) => !/lab box/.test(f.words));
    ok("FP-host-words", unsure.length > 5 && !unsure.some((f) => /hostword/.test(f.words) || WRONG.test(f.words)), "till it's known whose the hosts are: bars, no word of theirs", unsure.find((f) => /hostword/.test(f.words) || WRONG.test(f.words))?.words.slice(0, 300));
    { const s = still(fr, (f) => f.rows.map((r) => r.slice(1))); ok("FP-host-still", s.same, "…and the list doesn't move as they come", s.was); }
    for (const k of ["agents", "newChat", "board", "memory", "files"]) { const s = still(fr, spot(k)); ok(`FP-host-still-${k}`, s.same, `…nor ${k}`, s.was); }
    { const s = still(fr, (f) => [f.at.top, f.at.composer]); ok("FP-host-chat-still", s.same, "…nor the header and the box", s.was); }
    ok("FP-host-back", /hostword one/.test(fr.at(-1).words) && /on lab box/.test(fr.at(-1).words), "…the chat then there");
    const early = await reload(A, { wait: 2500, meanwhile: async () => { await A.type("typed early"); await sleep(60); } });
    ok("FP-host-typed", early.length && /typed early/.test(await A.ev(`document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText`)), "words typed meanwhile in a host's chat are in its box", await A.ev(`document.querySelector("#editor").innerText`));
    // (a host's agent isn't this browser's: what's sent there early doesn't wait for that one)
    await A.ev(`(localStorage.removeItem("sagebrush-agents-drafts-v1"), true)`);
    const s = await slowTried(A, 0);
    await reload(A, { meanwhile: async () => { await A.type("sent to the host"); for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); await sleep(60); } });
    const gone = await A.until(`[...document.querySelectorAll("#log .user")].filter((e) => /sent to the host/.test(e.textContent)).length === 1`, 10000);
    ok("FP-host-sent", gone && (await A.ev("!!window.__asked && !/wasn't sent/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')")), "a message sent early in a host's chat doesn't wait for this browser's own agent", await A.ev(`[document.querySelector("#editor").innerText, document.querySelector("#log").innerText.slice(-200)]`));
    await A.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
    A.meWait = 0;
  }

  // ---- the page itself in two pieces, as on a slow line: not shown half
  {
    const cut = createServer(async (q, res) => {
      const r = await fetch(origin + q.url, { method: q.method }), b = Buffer.from(await r.arrayBuffer()), at = q.url.startsWith("/agents/?") ? b.indexOf("<script>__sbFirst.draw()") : -1;
      res.writeHead(r.status, Object.fromEntries(["content-type", "content-security-policy"].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)]] : []))));
      if (at < 0) return void res.end(b);
      halves++; res.write(b.subarray(0, at)); setTimeout(() => res.end(b.subarray(at)), 500);
    });
    let halves = 0;
    await new Promise((r) => cut.listen(0, "127.0.0.1", r));
    const T = await newTab(), at = `http://127.0.0.1:${cut.address().port}`;
    await T.send("Page.addScriptToEvaluateOnNewDocument", { source: SHIFTS });
    await seed(T, CHATS, WIDE, at);
    await T.go(URL_("gamma"), REAL, at); await sleep(2500);
    await T.ev("window.__old = 1"); await T.send("Page.reload");
    await T.until(`!window.__old && ${REAL}`); await sleep(900);
    const was = await T.ev(`({ shifts: window.__shifts ?? [], first: performance.getEntriesByName("first-paint")[0]?.startTime ?? 0, sent: performance.getEntriesByType("navigation")[0].responseStart })`);
    ok("FP-halves", halves === 2 && was.first - was.sent > 400 && !was.shifts.some((s) => s[1] > 0), "the page comes in two pieces: shown once it's whole, and nothing in it moves", { halves, ...was });
    await T.close(); cut.closeAllConnections?.(); cut.close();
  }
  ok("FP-count", checks > 50, "(all of it ran)", checks);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL", e);
} finally {
  chrome.kill(); server?.kill(); try { await H?.stop?.(); } catch {}
  await sleep(300);
  for (const d of [profile, home]) try { rmSync(d, { recursive: true, force: true }); } catch {}
  console.log(`${checks - fails}/${checks} checks passed${code ? " (FAILED)" : ""}`);
  process.exit(code);
}
