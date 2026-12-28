// ci: web-runner-sync.1 order=22 runner=bun chrome
// The Agents page (the next UI) open in two tabs of one browser, and one file opened two ways, in headless Chromium,
// with a stand-in for an open model's provider on this computer:
// - a chat answered in both tabs: each answer's model is given what the other tab's turn said;
// - a file closed in one tab closes in the other, and stays closed; Home's files opened in each tab are all kept;
// - a file open from the sidebar, then opened by the chat's agent (or the other way around): one tab, one editor;
// - an image the agent opens is shown as an image; a file the page can't show is said so to the agent, never "shown".
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-two-tabs-files.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in: "OPEN <address>" asks for the open tool; "TOGETHER" is answered once two such have come (20 s at
//      most); anything else at once
const asked = [];
let together = [], met = 0;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
const words = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join(""));
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    const json = (v) => { res.writeHead(200, { ...CORS, "content-type": "application/json" }); res.end(JSON.stringify(v)); };
    if (/\/models$/.test(req.url)) return json(CATALOGUE);
    if (/\/key$/.test(req.url)) return json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } });
    const j = JSON.parse(body || "{}"), last = j.messages.at(-1);
    asked.push(j.messages);
    // (the message itself: the chat's words so far may be given before it)
    const now = last.role === "user" ? words(last).split("The person's new message:\n").at(-1) : "";
    if (/TOGETHER/.test(now)) {
      await new Promise((go) => { together.push(go); if (together.length === 2) { met++; for (const f of together) f(); together = []; } else setTimeout(go, 20000); });
    }
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    const say = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    const open = /OPEN (\S+)/.exec(now)?.[1];
    if (/LATER/.test(now)) await sleep(2500);
    if (open) { say({ role: "assistant", tool_calls: [{ index: 0, id: `c${asked.length}`, type: "function", function: { name: "open", arguments: JSON.stringify({ path: open }) } }] }); say({}, "tool_calls"); }
    else { say({ role: "assistant", content: last.role === "tool" ? `done: ${words(last).slice(0, 80)}` : "heard" }); say({}, "stop"); }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}/api/v1`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-two-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  const exceptions = [];
  /** A tab of the browser, driven. */
  const tab = async () => {
    let t;
    for (let i = 0; i < 100 && !t?.webSocketDebuggerUrl; i++) t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100));
    const ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map();
    await socketOpen(ws);
    let n = 0;
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id)); else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
    const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const seen = async (expr, ms = 10000) => { const at = Date.now(); while (Date.now() - at < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } return false; };
    const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr + "\n" + (await ev(`document.getElementById("log")?.innerText.slice(-1500) + "\\nbox: " + document.getElementById("editor")?.innerText`).catch(String))); };
    await send("Runtime.enable"); await send("Page.enable"); await plainBox(send);
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    const front = () => send("Page.bringToFront");
    const go = async (query) => { await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next${query}` }); await sleep(200); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!window.__sbChatStore`); await sleep(400); };
    const turns = () => ev(`document.querySelectorAll('#log .turn').length`);
    const type = async (text) => {
      await front();
      const n0 = await turns();
      if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
        const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
      await until(`!!document.querySelector('#editor textarea')`);
      await ev(`document.querySelector('#editor textarea').focus()`);
      await send("Input.insertText", { text });
      return n0;
    };
    const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 }); };
    const settled = async (n0) => {
      await until(`document.querySelectorAll('#log .turn').length > ${n0} && !/Working|Thinking…/.test(document.getElementById('log').innerText)`);
      await sleep(400); // (the chats' save, 300 ms after the last change)
      await ev(`window.__sbChatStore.flush().then(() => true)`);
      await sleep(200);
    };
    const say = async (text) => { const n0 = await type(text); await enter(); await settled(n0); };
    const click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
    const tabs = () => ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((b) => b.dataset.tab)`);
    return { send, ev, seen, until, go, say, type, enter, settled, click, tabs, front };
  };

  const one = await tab();
  // (from a page of the site that has no database open)
  await one.send("Page.navigate", { url: `${origin}/agents/connect/` });
  await one.until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
  await clearDatabases(one.send, origin);
  await one.ev(`(async () => { localStorage.clear(); localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(STUB)}); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { openrouter: "sk-or-v1-${"0123456789abcdef".repeat(4)}" } })); })()`);
  await one.go("&chat");
  await one.click("#who"); await one.click("#who-info .om-who-use");
  await one.until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  await one.click('.om-dlg .om-item[data-id="tiny/agent-1b"]');
  await one.until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await one.click(".om-dlg .om-use");
  await one.until(`!document.querySelector('.om-dlg')`);

  // ---- one chat in two tabs
  await one.say("the first word is ALPHA");
  const chat = await one.ev(`new URLSearchParams(location.search).get("chat")`);
  const two = await tab();
  await two.go(`&chat=${chat}`);
  await two.until(`/ALPHA/.test(document.getElementById('log').innerText)`);
  await two.say("the second word is BETA");
  await one.until(`/BETA/.test(document.getElementById('log').innerText)`);
  await one.say("which words did I say?");
  const given = asked.at(-1).map(words).join("\n");
  ok("TT-context", /ALPHA/.test(given) && /BETA/.test(given), "a chat answered in another tab meanwhile: this tab's next turn is given that exchange too", given.slice(-400));
  await two.until(`/which words did I say/.test(document.getElementById('log').innerText)`);
  await two.say("and now?");
  ok("TT-context-back", /which words did I say/.test(asked.at(-1).map(words).join("\n")), "…and the other tab's next turn this one's");
  // (sent in both at once, before either tab knows of the other's turn: each turn's model has only its own exchange)
  await one.until(`/and now/.test(document.getElementById('log').innerText)`);
  const n1at = await one.type("TOGETHER the third word is GAMMA"), n2at = await two.type("TOGETHER the fourth word is DELTA");
  // (by the Send button: a tab behind the other gets no keys)
  await Promise.all([one.click("#send"), two.click("#send")]);
  await Promise.all([one.settled(n1at), two.settled(n2at)]);
  await one.until(`/DELTA/.test(document.getElementById('log').innerText)`);
  await two.until(`/GAMMA/.test(document.getElementById('log').innerText)`);
  for (const [name, t] of [["one", one], ["two", two]]) {
    await t.say(`all the words so far? (${name})`);
    const had = asked.at(-1).map(words).join("\n");
    ok(`TT-at-once-${name}`, met === 1 && /GAMMA/.test(had) && /DELTA/.test(had), `a message sent in each tab at once: ${name === "one" ? "this tab's next turn is given both" : "…and the other's"}`, { met, had: had.slice(-500) });
  }

  // ---- files attached to the chat: text, an image, one the page can't show
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await one.front();
  await one.ev(`(() => { const d = new DataTransfer(), png = Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0)); d.items.add(new File(["line one\\n"], "notes.txt", { type: "text/plain" })); d.items.add(new File([png], "dot.png", { type: "image/png" })); d.items.add(new File([new Uint8Array([0, 1, 2, 0, 255, 254, 0, 7])], "blob.bin")); d.items.add(new File(["other\\n"], "other.txt", { type: "text/plain" })); document.querySelector(".composer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  await one.until(`/other\\.txt/.test(document.querySelector("#editor").innerText)`);
  const dir = `/Attachments/${chat}`;
  await one.say(" these files");

  // ---- the agent opens an image, and a file the page can't show
  await one.say(`OPEN browser:${dir}/dot.png`);
  ok("TT-image", await one.seen(`(() => { const i = document.querySelector('#artifacts .file-body img'); return !!i && i.complete && i.naturalWidth === 1; })()`, 5000), "an image the agent opens is shown as an image", await one.ev(`document.querySelector('#artifacts')?.innerText.slice(0, 200)`));
  const n1 = (await one.tabs()).length;
  await one.say(`OPEN browser:${dir}/blob.bin`);
  const told = words(asked.at(-1).at(-1));
  ok("TT-binary", /can't show/.test(told) && !/Shown beside/.test(told) && (await one.tabs()).length === n1, "a file this page can't show: said to the agent, no tab opened", { told, tabs: await one.tabs() });

  // (the place it's in registered again: drawn from the one there is now)
  await one.ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], was = [...R.registered.values()].find((l) => l.kind === "browser"); window.__reads = 0; const now = Object.create(was, { read: { writable: true, value: (p) => (window.__reads++, was.read(p)) } }); R.registered.set(was.id, now); for (const f of [...R.watchers]) f(); return true; })()`);
  ok("TT-image-place", await one.seen(`window.__reads === 1 && !!document.querySelector('#artifacts .file-body img')?.naturalWidth`, 5000), "…and drawn again once its place is registered anew", await one.ev(`window.__reads`));

  // ---- one file, opened by the agent and from the sidebar: one tab
  const row = (name) => `#side-files-body [data-path="${dir}/${name}"]`;
  /** The file's row in a tab's sidebar, its folders opened. */
  const rowIn = async (t, name) => {
    await t.ev(`(async () => { const find = (p) => document.querySelector('#side-files-body [data-path="' + p + '"]'); for (const p of ["/Attachments", ${JSON.stringify(dir)}]) { let r = find(p); for (let i = 0; !r && i < 40; i++) { await new Promise((f) => setTimeout(f, 50)); r = find(p); } if (r?.getAttribute("aria-expanded") === "false") r.click(); } return true; })()`);
    await t.until(`!!document.querySelector(${JSON.stringify(row(name))})`, 5000);
  };
  await rowIn(one, "notes.txt");
  const of = async (name) => (await one.tabs()).filter((x) => x.endsWith(`${dir}/${name}`));
  await one.say(`OPEN browser:${dir}/notes.txt`);
  await one.click(row("notes.txt")); await sleep(600);
  ok("TT-one-agent-first", (await of("notes.txt")).length === 1, "a file the agent opened, then from the sidebar: one tab", await one.tabs());
  await one.click(row("other.txt")); await sleep(600);
  await one.say(`OPEN browser:${dir}/other.txt`);
  ok("TT-one-side-first", (await of("other.txt")).length === 1 && /Shown beside/.test(words(asked.at(-1).at(-1))), "…the other way around: one tab too", await one.tabs());

  ok("TT-one-form", [...(await of("notes.txt")), ...(await of("other.txt"))].join() === `${dir}/notes.txt,${dir}/other.txt`, "…of the same id whichever way, so two browser tabs opening it at once have the one", await one.tabs());

  // (a file with an editor of its own, opened by the agent: that editor's tab, the sidebar's)
  await one.ev(`(() => { const d = new DataTransfer(); d.items.add(new File([String.fromCharCode(92) + "documentclass{article}"], "paper.tex", { type: "text/plain" })); document.querySelector(".composer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  await one.until(`/paper\\.tex/.test(document.querySelector("#editor").innerText)`);
  await one.say(" one more");
  await one.say(`OPEN browser:${dir}/paper.tex`);
  ok("TT-own-editor", (await of("paper.tex")).join() === `${dir}/paper.tex`, "a .tex the agent opens: the LaTeX editor's own tab, as the sidebar opens it", [await one.tabs(), words(asked.at(-1).at(-1))]);

  // ---- a file shown in one tab, written in the other (an agent's change is the same): shown as it is now, in its colours
  //      and in the editor
  await two.front(); await rowIn(two, "notes.txt"); await two.click(row("notes.txt"));
  const shownIn = (t, w) => t.seen(`[...document.querySelectorAll('#artifacts .file-body')].some((b) => b.getClientRects().length && (b.innerText + [...b.querySelectorAll("textarea")].map((x) => x.value).join("")).includes(${JSON.stringify(w)}))`, 5000);
  const TOGGLE = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => /^(✎ Edit|View)$/.test(b.textContent) && b.getClientRects().length)`;
  const toggle = async (t) => { await t.until(`!!${TOGGLE}`, 5000); await t.ev(`(${TOGGLE}.click(), true)`); };
  await shownIn(two, "line one");
  await one.front(); await one.click(row("notes.txt")); await shownIn(one, "line one");
  const write = async (t, w) => { await t.front(); await t.ev(`(() => { const x = [...document.querySelectorAll('#artifacts textarea.code-edit')].find((b) => b.getClientRects().length); x.focus(); x.setSelectionRange(x.value.length, x.value.length); return true; })()`); await t.send("Input.insertText", { text: w }); };
  await two.front(); await toggle(two); await write(two, "from two");
  const f1 = await shownIn(one, "from two");
  await one.front(); await toggle(one); await write(one, " then one");
  const f2 = await shownIn(two, "from two then one");
  await write(two, " and two");
  const f3 = await shownIn(one, "from two then one and two");
  ok("TT-follows", f1 && f2 && f3, "a file shown in both, written in each in turn: each shows the other's, and nothing is refused", { f1, f2, f3, one: await one.ev(`document.querySelector('#artifacts').innerText.slice(0, 200)`), two: await two.ev(`document.querySelector('#artifacts').innerText.slice(0, 200)`) });
  await toggle(one); await toggle(two);

  // ---- a file whose editor gives its text another form (Markdown without its last line end; a text field without \\r):
  //      untouched, it's never written, and it follows a change made elsewhere; edited, it keeps the file's line ends
  const B = `[...globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.values()].find((l) => l.kind === "browser")`;
  const put = (t, name, text) => t.ev(`(async () => { const L = ${B}, p = ${JSON.stringify(dir)} + "/${name}", b = new TextEncoder().encode(${JSON.stringify(text)}); const r = await L.read(p).catch(() => null); return !!(r ? await L.writeIfUnchanged(p, b, r.sha256) : await L.create(p, b)); })()`);
  const has = (t, name) => t.ev(`${B}.read(${JSON.stringify(dir)} + "/${name}").then((r) => new TextDecoder().decode(r.bytes))`);
  await one.front();
  await put(one, "untouched.md", "# End\n"); await put(one, "readme.md", "ORIGINAL\n"); await put(one, "win.txt", "one\r\ntwo\r\n");
  await one.say(`OPEN browser:${dir}/untouched.md`);
  await one.until(`!!document.querySelector('#artifacts .tab.on[data-tab$="untouched.md"]')`, 5000); await sleep(300);
  await one.click(`#artifacts [data-close$="untouched.md"]`);
  await one.until(`!document.querySelector('#artifacts [data-tab$="untouched.md"]')`, 5000); await sleep(300);
  ok("TT-untouched", (await has(one, "untouched.md")) === "# End\n", "a Markdown file the agent opened, closed untouched: as it was, its last line end kept", await has(one, "untouched.md"));
  await rowIn(one, "readme.md"); await one.click(row("readme.md")); await shownIn(one, "ORIGINAL");
  await put(two, "readme.md", "UPDATED\n");
  await one.say(`OPEN browser:${dir}/readme.md`);
  ok("TT-stale", await shownIn(one, "UPDATED"), "a Markdown file changed in the other tab, then opened by the agent: as it is now", await one.ev(`document.querySelector('#artifacts').innerText.slice(0, 200)`));
  await rowIn(one, "win.txt"); await one.click(row("win.txt")); await shownIn(one, "two"); await toggle(one);
  await put(two, "win.txt", "one\r\ntwo\r\nthree\r\n");
  const crlf = await shownIn(one, "three");
  await write(one, "four"); await sleep(1200);
  ok("TT-crlf", crlf && (await has(one, "win.txt")) === "one\r\ntwo\r\nthree\r\nfour", "a file with \\r\\n line ends, being edited: it follows the other tab's change, and an edit keeps them", { crlf, now: await has(one, "win.txt") });
  await toggle(one);
  for (const n of ["readme.md", "win.txt"]) await one.click(`#artifacts [data-close$="${n}"]`);
  await sleep(300);
  await one.click(row("notes.txt")); await sleep(300);

  // ---- a file closed in one tab: closed in the other, where it was the one shown
  await two.front(); await rowIn(two, "other.txt"); await two.click(row("other.txt"));
  await two.until(`!!document.querySelector('#artifacts .tab.on[data-tab$="other.txt"]')`, 5000); await sleep(400);
  await one.front(); await one.click(`#artifacts [data-close$="other.txt"]`);
  await one.until(`!document.querySelector('#artifacts [data-tab$="other.txt"]')`, 5000);
  await sleep(500); await one.ev(`window.__sbChatStore.flush().then(() => true)`);
  ok("TT-closed", await two.seen(`!document.querySelector('#artifacts [data-tab$="other.txt"]')`, 8000), "a file closed in one tab closes in the other, though it was the one shown there", await two.tabs());
  await two.say("still closed?");
  ok("TT-stays-closed", !(await two.tabs()).some((x) => x.endsWith("other.txt")) && !(await one.tabs()).some((x) => x.endsWith("other.txt")), "…and stays closed in both as the chat goes on", { one: await one.tabs(), two: await two.tabs() });

  await two.front(); await two.click(row("other.txt"));
  await two.until(`!!document.querySelector('#artifacts .tab.on[data-tab$="other.txt"]')`, 5000);
  await one.until(`!!document.querySelector('#artifacts [data-tab$="other.txt"]')`, 8000);
  await one.front(); await one.click(`#artifacts [data-close$="other.txt"]`);
  ok("TT-closed-again", await two.seen(`!document.querySelector('#artifacts [data-tab$="other.txt"]')`, 8000) && (await sleep(1000), !(await one.tabs()).some((x) => x.endsWith("other.txt"))), "opened again there, and closed here once more: closed in both", { one: await one.tabs(), two: await two.tabs() });

  // ---- the agent opens that file again while the person is in another chat: its tab is there, and shown, on return
  await one.front(); await one.click(row("notes.txt")); await sleep(300);
  await one.type(`LATER OPEN browser:${dir}/other.txt`); await one.enter(); await sleep(600);
  await one.click("#new"); await one.until(`!/still closed/.test(document.getElementById("log").innerText)`, 5000);
  await sleep(4000);
  await one.click(`#threads .thread[data-thread="${chat}"]`);
  ok("TT-behind", await one.seen(`!!document.querySelector('#artifacts .tab.on[data-tab="${dir}/other.txt"]')`, 6000), "a closed file the agent opens while another chat is shown: open, and the one shown, back in its chat", await one.tabs());

  // ---- a chat kept from before one file had one form of tab: this browser's file as a location's
  await one.ev(`window.__sbChatStore.flush().then(() => true)`);
  await one.go("&home"); await two.go("&home");
  await one.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => { const st = q.result.transaction("threads", "readwrite"), s = st.objectStore("threads"), g = s.get(${JSON.stringify(chat)}); g.onsuccess = () => { const v = g.result, t = JSON.parse(v.json); t.artifacts = [{ id: "loc:browser:${dir}/notes.txt", kind: "code", title: "notes.txt", path: "${dir}/notes.txt", location: "browser", body: "", turn_id: "", lang: "txt" }]; t.closed = []; v.json = JSON.stringify(t); v.rev++; s.put(v); }; st.oncomplete = () => { q.result.close(); r(true); }; }; })`);
  await one.go(`&chat=${chat}`);
  const old0 = await one.tabs();
  await rowIn(one, "notes.txt"); await one.click(row("notes.txt"));
  ok("TT-old-form", old0.join() === `loc:browser:${dir}/notes.txt` && await one.seen(`[...document.querySelectorAll('#artifacts [data-tab]')].map((b) => b.dataset.tab).join() === "${dir}/notes.txt"`, 6000), "a tab of the file as a location's, from before: the file opened again has the one tab", { old0, now: await one.tabs() });

  // ---- Home in both tabs: each opens a file, both are kept
  await one.go("&home"); await two.go("&home");
  const inHome = async (t, name) => {
    await t.front();
    await rowIn(t, name);
    await t.click(row(name)); await t.until(`!!document.querySelector('#artifacts [data-tab$="${name}"]')`, 5000); await sleep(200);
  };
  await inHome(one, "notes.txt"); await inHome(two, "other.txt");
  const kept = await two.ev(`JSON.parse(localStorage.getItem("sb-home-tabs-v1") ?? "{}").tabs?.map((t) => t.path)`);
  ok("TT-home", kept?.includes(`${dir}/notes.txt`) && kept.includes(`${dir}/other.txt`), "Home open in both tabs, a file opened in each: both kept", kept);

  // ---- a notebook with a cell running, closed in the other tab: it stays, and its cell runs on
  const nb = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: "import time\nwhile True:\n    time.sleep(0.05)" }] };
  await one.go(`&chat=${chat}`); await two.go(`&chat=${chat}`);
  await put(one, "loop.ipynb", JSON.stringify(nb));
  const NB = `[...document.querySelectorAll('#artifacts .nb-root .cell')].find((c) => c.getClientRects().length)`, TAB = `document.querySelector('#artifacts [data-tab$="loop.ipynb"]')`;
  await two.front(); await rowIn(two, "loop.ipynb"); await two.click(row("loop.ipynb"));
  await two.until(`!!${NB}?.querySelector(".runb")`); await two.ev(`(${NB}.querySelector(".runb").click(), true)`);
  await two.until(`/· running/.test(${TAB}?.textContent)`, 60000);
  await one.until(`!!${TAB}`, 8000);
  ok("TT-preview", (await one.ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab`)) === `${dir}/notes.txt` && await shownIn(one, "from two then one"), "a file shown here as a preview, its tab taken there for the next file: it stays shown here, a tab of its own", await one.tabs());
  await one.front(); await one.click(`#artifacts [data-close$="loop.ipynb"]`);
  await one.until(`!${TAB}`, 5000);
  const again = await one.seen(`!!${TAB}`, 8000);
  ok("TT-running", again && (await two.ev(`/· running/.test(${TAB}?.textContent) && !document.querySelector("#close-running").open`)), "a notebook with a cell running, closed in the other tab: it stays, unasked, its cell running, and is a tab there again", { again, one: await one.tabs(), two: await two.tabs() });

  ok("TT-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
