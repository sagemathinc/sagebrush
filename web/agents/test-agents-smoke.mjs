// ci: web-artifacts.1 order=21 runner=bun chrome
// The Agents page's smoke test, run for each UI: the next one (?ui=next, page/ui-flag.ts) and the classic one (the
// default). Open the page; chat with the in-tab scripted agent, which opens a file in a tab beside the chat; start a
// second chat; switch back to the first; reload, and nothing is lost. Each page-landing slice keeps this passing both ways.
// S2 (the chat view): a tool row the person opened stays open as the chat is drawn again (the next UI; the classic page
// draws it closed, as before), and math with a macro defined in the chat renders (the next UI; the classic page as before).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-smoke.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const STORE = "sagebrush-agents-preview-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-smoke-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  let fetchAnswer = null, fetchAsked = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the account's endpoint, answered by the test while a case sets fetchAnswer: {responseCode, body}; null: 404)
    else if (m.method === "Fetch.requestPaused") {
      fetchAsked++;
      const a = fetchAnswer ?? { responseCode: 404, body: "" };
      cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: a.responseCode, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(a.body).toString("base64") } }));
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  await send("Page.enable");

  /** A fresh page at `width`: chats and the stored layout cleared, then `stored` (a raw string) put back if given. */
  // (speed: the scripted preview's pace; 20 by default, so its replies are over at once; a case that needs a turn still
  //  running when it looks gives a slower one)
  const fresh = async (width, { stored = null, query = "", speed = 20 } = {}) => {
    await size(width);
    const url = `${origin}/agents/?speed=${speed}${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(async () => { localStorage.clear(); sessionStorage.clear(); ${stored == null ? "" : `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)});`} await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-agents-chats"); q.onsuccess = q.onerror = q.onblocked = () => r(); }); })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    // (the page loaded with its editor, as before, AND either the layout mounted (its separators wired and valued: apply()
    // writes aria-valuenow only after mountLayout wires them) OR a page exception since this navigate (a mount that throws
    // never values the separators; the case's own checks must then fail it, not this wait); 20 s)
    const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
    const mounted = `document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    for (const t = Date.now(); ; await sleep(50)) {
      if ((await ev(loaded).catch(() => false)) && (exceptions.length > 0 || (await ev(mounted).catch(() => false)))) break;
      if (Date.now() - t > 20000) throw new Error("timeout: the page's load with the layout's mount (or a page exception) at " + url);
    }
    await sleep(300);
  };
  /** A message sent through the composer (the editor focused, the text typed, Ctrl+Enter), and its turn waited out. */
  const say = async (text, wait) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(wait, 30000);
    await sleep(500); // (the chats' save, 300 ms after the last change)
  };
  /** The chats as this browser keeps them (the page's store). */
  // (the next UI keeps them in IndexedDB, a record per chat (S3: agent-chat/thread-store.ts), read through the page's
  //  test hook after its write under way; the classic page in its one localStorage key)
  const shapeOf = `(s) => s && { current: s.current, threads: s.threads.map((t) => ({ id: t.id, entries: t.entries.length, turns: t.entries.filter((e) => e.kind === 'turn').length, artifacts: t.artifacts.length })) }`;
  const stored = () => ev(`(async () => { const shape = ${shapeOf}; if (window.__sbChatStore) { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return shape({ current: r.current, threads: r.threads }); } return shape(JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? 'null')); })()`);

  // One pass per UI: the next (?ui=next) and the classic (the default). In each: a chat with the in-tab scripted agent
  // that opens a file in a tab beside it; a second chat; back to the first, its file still there; a reload, nothing lost.
  for (const [ui, query] of [["next", "&ui=next"], ["classic", ""]]) {
    await fresh(1600, { query });
    ok(`SM-${ui}-mode`, (await ev(`document.body.classList.contains('ui-next')`)) === (ui === "next"), `the ${ui} UI is the one shown`);
    // (a chat that opens a file in a tab: the scripted agent's code artifact)
    await say("plot a Fourier series", `!!document.querySelector('#artifacts [data-tab]') && document.querySelector('#stop').hidden`);
    const a = await stored();
    const first = a?.threads.find((t) => t.id === a.current);
    ok(`SM-${ui}-file-tab`, !!first && first.turns >= 1 && first.artifacts >= 1 && (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) >= 1, "a chat with the in-tab agent opens its file in a tab beside the chat", { first });
    // (S2: the person opens the turn's first tool row)
    const rows = await ev(`document.querySelectorAll('#log details.tool').length`);
    ok(`SM-${ui}-tool-rows`, rows >= 1, "the turn has its tool rows", rows);
    await ev(`(document.querySelector('#log details.tool:not([open]) summary')?.click(), true)`);
    await sleep(100);
    ok(`SM-${ui}-row-opened`, await ev(`!!document.querySelector('#log details.tool')?.open`), "the person opens a tool row");
    // (a second chat)
    await ev(`(document.getElementById('new').click(), true)`);
    await until(`!document.querySelector('#artifacts [data-tab]') || !document.body.classList.contains('has-artifact')`, 5000);
    await say("What can you do?", `document.querySelector('#stop').hidden && document.querySelectorAll('#threads [data-thread]').length >= 2 && document.querySelectorAll('#log .turn').length >= 1`);
    const b = await stored();
    ok(`SM-${ui}-second-chat`, b.threads.length === 2 && b.current !== first.id, "a second chat, with its own reply", b);
    // (back to the first: its messages and its file are there)
    await ev(`(document.querySelector('#threads [data-thread="${first.id}"]').click(), true)`);
    await until(`!!document.querySelector('#artifacts [data-tab]') && !!document.querySelector('#threads [data-thread="${first.id}"].on')`, 5000);
    await sleep(500); // (the chats' save)
    const back = await stored();
    ok(`SM-${ui}-switch-back`, back.current === first.id && back.threads.find((t) => t.id === first.id).entries === first.entries, "back to the first chat: its messages and its file tab are there", back);
    // (S2: the chat drawn again from scratch: the row the person opened is as they left it in the next UI; as before, its
    //  default (closed), in the classic page)
    const reopened = await ev(`!!document.querySelector('#log details.tool')?.open`);
    ok(`SM-${ui}-row-kept`, reopened === (ui === "next"), ui === "next" ? "back in the chat, the tool row the person opened is still open" : "classic: the chat drawn again draws the row closed, as before", reopened);
    // (a reload: the chats, their replies and files, and the UI chosen, all kept; the next UI without its query, remembered)
    await send("Page.navigate", { url: `${origin}/agents/?speed=20` });
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(500);
    const r = await stored();
    const same = JSON.stringify(r.threads.map((t) => [t.id, t.entries, t.turns, t.artifacts]).sort()) === JSON.stringify(back.threads.map((t) => [t.id, t.entries, t.turns, t.artifacts]).sort());
    ok(`SM-${ui}-reload`, same && (await ev(`document.querySelectorAll('#threads [data-thread]').length`)) === 2 && (await ev(`document.body.classList.contains('ui-next')`)) === (ui === "next"), "after a reload: both chats, their replies and files, and the UI chosen", { before: back, after: r });
    // (S2: a macro defined in the chat, and a built-in one: rendered in the next UI; the classic page as before, unknown:
    //  KaTeX draws an unknown command in its error colour)
    await say("Notation: $\\newcommand{\\LL}{\\mathcal{L}}$ so $\\LL_p(E)$ over $\\QQ$.", `document.querySelector('#stop').hidden`);
    await until(`document.querySelectorAll('#log .user .math .katex, #log .user .math .katex-error').length >= 2`, 15000).catch(() => {});
    const m = await ev(`(() => { const u = [...document.querySelectorAll('#log .user')].pop(); return { math: u?.querySelectorAll('.math').length ?? 0, katex: u?.querySelectorAll('.math .katex').length ?? 0, errs: u?.querySelectorAll('.katex-error, .katex [style*="cc0000"], .katex [style*="204, 0, 0"]').length ?? 0, html: u?.innerHTML.slice(0, 300) }; })()`);
    ok(`SM-${ui}-macros`, ui === "next" ? m.katex >= 2 && m.errs === 0 : m.errs > 0, ui === "next" ? "a macro defined in the chat, and \\QQ, render without errors" : "classic: as before, the macros are unknown to the chat's math", m);
    ok(`SM-${ui}-no-errors`, exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }
  // (S3: a draft in the next UI's chat; the classic page then, a chat of its own and a draft in it; the next UI again:
  //  both drafts kept, the next UI's in its composer. The classic page never knew the next UI's chat (it's in the next
  //  UI's store, not the old key) and took its draft for one of a deleted chat)
  {
    const go = async (q) => {
      await send("Page.navigate", { url: `${origin}/agents/?speed=20${q}` });
      await sleep(500);
      await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`);
      await sleep(300);
    };
    const type = async (text) => {
      if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
        const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
      await until(`!!document.querySelector('#editor textarea')`);
      await ev(`document.querySelector('#editor textarea').focus()`);
      await send("Input.insertText", { text });
      await sleep(1200); // (the draft's write, 300 ms after the last key; the chat's, a moment after)
    };
    const drafts = () => ev(`Object.values(JSON.parse(localStorage.getItem('sagebrush-agents-drafts-v1') ?? '{}')).sort()`);
    await fresh(1600, { query: "&ui=next" });
    await type("next draft");
    await go("&ui=classic");
    await ev(`(document.getElementById('new').click(), true)`);
    await sleep(400);
    await type("classic draft");
    const mid = await drafts();
    await go("&ui=next");
    const end = await drafts();
    const shown = await ev(`(document.querySelector('#editor textarea')?.value ?? document.querySelector('#editor').innerText).trim()`);
    ok("SM-drafts-across-uis", JSON.stringify(end) === JSON.stringify(["classic draft", "next draft"]) && shown === "next draft", "a next UI draft, then a classic chat and draft, then the next UI: both drafts kept, the first in its composer", { mid, end, shown });
  }
  // (S3, the next UI: a second tab of the page opened while the first runs a turn: the turn runs on to its end in the
  //  first, its words all there; the second tab never ends it as interrupted)
  {
    await fresh(1600, { query: "&ui=next", speed: 0.1 });
    await say("plot a Fourier series", `!document.querySelector('#stop').hidden`);
    await until(`window.__sbChatStore.read().then((r) => r.threads.some((t) => t.entries.some((e) => e.kind === 'turn')))`, 30000);
    let t2;
    for (let i = 0; i < 100 && !t2; i++) t2 = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const b = new WebSocket(t2.webSocketDebuggerUrl);
    await new Promise((r) => (b.onopen = r));
    let bn = 0; const bw = new Map();
    b.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bw.has(m.id)) (bw.get(m.id)(m.result ?? m.error), bw.delete(m.id)); };
    const bsend = (method, params = {}) => new Promise((r) => { const id = ++bn; bw.set(id, r); b.send(JSON.stringify({ id, method, params })); });
    await bsend("Page.enable");
    await bsend("Page.navigate", { url: `${origin}/agents/?speed=0.1&ui=next` });
    await send("Page.bringToFront");
    // (watched as it runs: the turn is never seen ended as interrupted, stored or drawn, while the first tab runs it)
    let seenInterrupted = null;
    for (const t0 = Date.now(); Date.now() - t0 < 90000; await sleep(250)) {
      const v = await ev(`(async () => { const r = await window.__sbChatStore.read(); const t = r.threads.find((x) => x.id === r.current); const tu = t?.entries.filter((e) => e.kind === 'turn').at(-1); return { outcome: tu?.outcome ?? null, drawn: !!document.querySelector('#log .turn')?.innerText.includes('Interrupted'), stop: document.querySelector('#stop').hidden }; })()`);
      if ((v.outcome === "interrupted" || v.drawn) && !seenInterrupted) seenInterrupted = v;
      if (v.stop) break;
    }
    await sleep(1500);
    const end = await ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); const t = r.threads.find((x) => x.id === r.current); const tu = t.entries.filter((e) => e.kind === 'turn').at(-1); return { outcome: tu?.outcome, text: tu?.parts.filter((p) => p.kind === 'message').map((p) => p.text).join(' ').slice(0, 40), shown: document.querySelector('#log .turn')?.innerText.includes('Interrupted') }; })()`);
    ok("SM-two-tabs", !seenInterrupted && end.outcome === "completed" && /^Here's a script/.test(end.text) && !end.shown, "a second tab opened mid-turn: the turn completes in the first, its reply whole, never ended as interrupted", { seenInterrupted, end });
    b.close();
    await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t2.id}`).catch(() => {});
  }
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
