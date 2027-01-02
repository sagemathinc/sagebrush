// ci: web-hosts.1 order=62 runner=bun chrome
// What an agent on a host may do there, the page's side (page/host-may.ts, page/plus-menu.ts), in headless Chromium
// against the assembled host with the stand-in programs: the message box's + offers the agent's own modes, kept by the
// host and shown as it has them; what a mode asks is a card over the chat's message box, whole, as text, answered only by
// the person's own press; a new chat's choice made before its first message runs; a host from before modes.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-may.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { HIDDEN } from "../workspace/hostlink/hidden.ts";
import { HIDDEN_SRC } from "./window/window.ts";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 3000) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostmay-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htmay-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
// (…and what was called, when, and how it ended: said with a check that fails)
const calls = [];
VerbTable.prototype.call = async function (name, raw, ctx) {
  const c = { name, at: Date.now() }; calls.push(c);
  try { const r = (await at[name]?.(raw, this)) ?? (await call0.call(this, name, raw, ctx)); Object.assign(c, { ms: Date.now() - c.at, ...(r?.error ? { no: String(r.error.message).slice(0, 80) } : {}) }); return r; }
  catch (e) { Object.assign(c, { ms: Date.now() - c.at, no: String(e?.message ?? e).slice(0, 80) }); throw e; }
};
let H = startHost({ ...hostOpts, port: 0 });

let H2 = null;
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);


  const gone = async () => { await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`); };
  const pairUp = async () => { await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes"); await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000); };
  await go(`${origin}/agents/?speed=20&setup=1`);
  await gone();
  exceptions = [];

  const post = (key) => ev(`(() => { const r = document.querySelector(${JSON.stringify(key)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  /** The person's own press (a trusted event), once the cards have stood still. */
  const press = async (q, clickCount = 1) => {
    await ev(`(document.querySelector(${JSON.stringify(q)}).scrollIntoView({ block: "nearest" }), true)`); await sleep(500);
    const at = await post(q);
    for (let i = 1; i <= clickCount; i++) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: i });
    await sleep(100);
  };

  const A = H.chats.create("claude", "Lead").id, B = H.chats.create("codex", "Builder").id, O = H.chats.create("open", "Open").id;
  for (const id of [A, B, O]) H.chats.set(id, { title: { [A]: "Lead", [B]: "Builder", [O]: "Open one" }[id] });
  const made = (f) => existsSync(join(home, "work", f)), modeOf = (id) => H.chats.get(id).meta.mode;
  const idle = async (id) => { for (let i = 0; i < 400 && H.chats.isRunning(id); i++) await sleep(25); return !H.chats.isRunning(id); };
  const waits = async (id, n = 1) => { for (let i = 0; i < 400 && H.chats.openApprovals(id).length < n; i++) await sleep(25); return H.chats.openApprovals(id); };
  let mid = 0;
  const say = (id, t) => H.chats.send(id, { id: `t${++mid}`, text: t });
  const showChat = async (id) => { await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`, 8000); };
  const menu = async () => { await press("#attach-add"); return (await seen(`!!document.querySelector("#plus-menu")`, 1500)) ? ev(`[...document.querySelectorAll("#plus-menu button")].map((b) => b.innerText.replace(/\\n/g, " | "))`) : null; };
  const sheet = async () => { const l = await menu(); await click("#plus-menu button:nth-child(2)"); await until(`!!document.querySelector("dialog.use-dlg[open]")`, 5000); return l; };
  const chosen = () => ev(`[...document.querySelectorAll("dialog.use-dlg input[type=radio]:checked")].map((i) => i.value).join("/")`);
  const pick = async (v) => { await press(`dialog.use-dlg input[value="${v}"]`); await until(`!/Saving/.test(${text("dialog.use-dlg")})`, 8000); };
  const shut = async () => { await click("dialog.use-dlg .use-x"); await until(`!document.querySelector("dialog.use-dlg")`, 3000); };
  const cards = () => ev(`[...document.querySelectorAll("#host-approvals .apq")].map((c) => c.innerText)`);
  const card = (n = 1) => `#host-approvals .apq:nth-child(${n})`, button = (label, n = 1) => ev(`([...document.querySelectorAll('${card(n)} button')].forEach((b) => b.classList.toggle("t-it", b.textContent === ${JSON.stringify(label)})), true)`).then(() => `${card(n)} .t-it`);
  const answer = async (label, n = 1, clicks = 1) => press(await button(label, n), clicks);

  /** The person types a message and sends it. */
  const type = async (t) => {
    const at0 = await post("#editor .mb"); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at0, button: "left", clickCount: 1 });
    await send("Input.insertText", { text: t }); await sleep(60);
  };
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const box = () => ev(`(document.querySelector("#editor .mb")?.innerText ?? "").trim()`);
  /** One of the host's calls held till let go. */
  const hold = (name, then) => { let free; const p = new Promise((r) => (free = r)); at[name] = async (...a) => { await p; return then?.(...a); }; return () => { free(); }; };
  /** What the host was asked since `t`, what's in the box, and the end of what the page shows. */
  const story = async (t) => ({ box: await box(), calls: calls.filter((c) => c.at >= t).map((c) => `${c.at - t} ${c.name} ${c.ms ?? "-"}${c.no ? ` ${c.no}` : ""}`).join(", "), toast: await ev(`[...document.querySelectorAll(".toast, #toast")].map((e) => e.innerText).join(" | ")`), page: (await ev(`document.getElementById("log")?.innerText ?? ""`)).slice(-300) });
  const sentTo = (id) => H.chats.get(id).after(0, 100000, 1 << 30).filter((e) => e.method === "chat.message").length;

  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await pairUp();
  await until(`!!document.querySelector('#threads .thread[data-thread="${A}"]')`, 10000);

  // ---- the choice
  await showChat(A);
  const warning = "#agent-opts .no-ask";
  const warned = `document.querySelector("${warning}")?.innerText === "Doesn't ask first"`;
  const box1 = `({ box: document.querySelector(".composer").className, on: document.activeElement?.className || document.activeElement?.nodeName, row: document.querySelector("#agent-opts")?.innerText, mark: (() => { const l = document.querySelector("#agent-opts .om-line"); return l && [l.checkVisibility(), getComputedStyle(l, "::after").width]; })() })`;
  // (the page has the keyboard, as in a window that's used: else it isn't told what is entered and left. And the line is whole)
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await until(`/ · \\S/.test(document.querySelector("#agent-opts .om-line")?.textContent ?? "")`, 5000);
  for (const font of ["system", "dejavu"]) {
    if (font === "dejavu") await ev('document.body.style.fontFamily = "DejaVu Sans"');
    for (const width of [1280, 390, 320]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 840, deviceScaleFactor: 1, mobile: false });
      // (a phone's empty box is one row: a mark on the model's sign says it there; the words stand in the open box)
      if (width <= 480) {
        await ev(`(document.activeElement?.blur(), true)`);
        const mark = await seen(`document.querySelector(".composer.slim") && (() => { const l = document.querySelector("#agent-opts .om-line"), a = getComputedStyle(l, "::after"); return l.checkVisibility() && a.content === '""' && parseFloat(a.width) >= 8 && /Doesn't ask first$/.test(l.getAttribute("aria-label")) && a.backgroundColor !== "rgba(0, 0, 0, 0)"; })()`, 3000);
        ok(`HM-first-mark-${font}-${width}`, mark, "an empty box of one row: the model's sign is marked, and its name says it", await ev(box1));
        await ev(`(document.querySelector("${warning}").focus(), true)`);
        ok(`HM-first-open-${font}-${width}`, await seen(`!document.querySelector(".composer.slim") && document.activeElement?.matches(".no-ask")`, 3000), "…and the box opens for what it says", await ev(box1));
      }
      const fit = await ev(`(() => {
        const b = document.querySelector("${warning}"), m = document.querySelector("#agent-opts .om-line");
        if (!b || !m) return false;
        const r = b.getBoundingClientRect(), left = m.getBoundingClientRect();
        return ${warned} && r.width > 0 && r.right <= innerWidth && left.left >= 0 && left.width >= 60 && r.right <= left.left && r.top < left.bottom && b.scrollWidth <= b.clientWidth;
      })()`);
      ok(`HM-first-${font}-${width}`, fit, "the model and whether it asks fit together");
      if (process.env.SHOTS) { await sleep(200); writeFileSync(join(process.env.SHOTS, font + "-" + width + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
    }
  }
  await ev('document.body.style.fontFamily = ""');
  await send("Emulation.setFocusEmulationEnabled", { enabled: false });
  await click(warning);
  const opened = await seen('!!document.querySelector("dialog.use-dlg[open]")', 1500);
  ok("HM-first-opens", opened && (await chosen()) === "bypassPermissions", "its own button opens the same choices as +");
  if (opened) await shut();
  // (closed, the keyboard is on that button again; but not taken from the message box pressed in the same moment)
  const on = () => ev(`(document.activeElement?.closest("#editor") ? "box" : document.activeElement?.className)`);
  await sleep(100); const again = await on();
  await click(warning); await until('!!document.querySelector("dialog.use-dlg[open]")', 3000);
  await ev(`(() => { document.querySelector("dialog.use-dlg .use-x").click(); const box = document.querySelector("#editor [contenteditable='true'], #editor .mb-block"); for (const t of ["mousedown", "mouseup", "click"]) box.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, detail: 1 })); if (box.isContentEditable) box.focus(); return true; })()`);
  await sleep(300);
  ok("HM-first-focus", again === "no-ask" && (await on()) === "box", "closed: the keyboard is on its button again, or stays in the message box pressed meanwhile", [again, await on()]);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const l = await sheet();
  ok("HM-menu", l?.length === 2 && l[0] === "Attach files…" && l[1] === "What it may do… | Bypass permissions", "+ on a host's chat: files, and what its agent may do, with what's chosen", l);
  const words = await ev(text("dialog.use-dlg"));
  ok("HM-sheet", (await chosen()) === "bypassPermissions" && /What it may do/.test(words) && ["Manual", "Accept edits", "Plan", "Auto", "Don't ask"].every((x) => words.includes(x)) && /From its next turn\. Claude Code keeps to this itself: Sagebrush doesn't check it\. A command you allow can do anything you can on that computer, and use Sagebrush's own tools\./.test(words), "Claude Code's own modes by name, the default chosen, and who keeps to it", words);
  const bypassShown = await ev(warned);
  await pick("default");
  ok("HM-first-manual", bypassShown && await seen(`!(${warned})`), "Manual takes that line away");
  ok("HM-kept", modeOf(A) === "default" && (await chosen()) === "default", "chosen: the host keeps it");
  await ev(`(document.activeElement.closest("dialog") || document.querySelector('dialog.use-dlg input[value="bypassPermissions"]').focus(), true)`);
  at["chat.set"] = () => ({ error: { code: -32000, message: "the disk is full" } });
  await press(`dialog.use-dlg input[value="plan"]`);
  ok("HM-refused", await seen(`/Not changed: the disk is full/.test(${text("dialog.use-dlg")})`) && (await chosen()) === "default" && modeOf(A) === "default", "not taken by the host: said, and shown as it still is", await ev(text("dialog.use-dlg")));
  delete at["chat.set"];
  // (while it's kept, the sheet stays as it is)
  await pick("plan"); await pick("default");
  { const high = `document.querySelector("dialog.use-dlg").offsetHeight`, h0 = await ev(high); let go; const gone = new Promise((r) => (go = r));
    at["chat.set"] = async () => { await gone; };
    await press(`dialog.use-dlg input[value="acceptEdits"]`); await until(`/Saving/.test(${text("dialog.use-dlg")})`, 5000);
    const h1 = await ev(high); go(); delete at["chat.set"]; await until(`!/Saving/.test(${text("dialog.use-dlg")})`, 8000);
    ok("HM-steady", h0 === h1 && h1 === await ev(high), "nothing moves while the host keeps it", [h0, h1, await ev(high)]); }
  await pick("default");
  ok("HM-folder", /Its folder\s+~\/work\s+Change…/.test(await ev(text("dialog.use-dlg"))), "in such a mode it works in a folder, said", await ev(text("dialog.use-dlg .use-folder")));
  mkdirSync(join(home, "proj"));
  const folder = async (v) => { if (await ev(`document.querySelector(".use-folder form").hidden`)) await press(".use-folder .use-row button"); await ev(`(document.querySelector(".use-folder input").select(), true)`); await send("Input.insertText", { text: v }); await press(".use-folder button[type=submit]"); await until(`!/Saving/.test(${text("dialog.use-dlg")})`, 8000); };
  await folder("~");
  ok("HM-folder-home", /Not changed: folder: not ~: it is the home folder/.test(await ev(text("dialog.use-dlg"))) && H.chats.get(A).meta.folder === undefined, "the home folder won't do: said why", await ev(text("dialog.use-dlg")));
  ok("HM-folder-names", await seen(`[...document.querySelectorAll("#use-folders option")].some((o) => o.value === "~/proj") && ![...document.querySelectorAll("#use-folders option")].some((o) => /~\\/\\./.test(o.value))`), "the home folder's folders are offered, no hidden one", await ev(`document.querySelector("#use-folders").innerHTML`));
  await folder("~/proj");
  ok("HM-folder-set", H.chats.get(A).meta.folder === realpathSync(join(home, "proj")) && /Its folder\s+~\/proj\s+Change…/.test(await ev(text("dialog.use-dlg"))) && modeOf(A) === "default", "another chosen: kept, and shown", [H.chats.get(A).meta, await ev(text("dialog.use-dlg .use-folder"))]);
  // (a file its agent writes in that folder, beside the working one: its own is shown, not the working folder's of that name)
  await shut();
  writeFileSync(join(home, "work", "report.md"), "the old report\n");
  const pane = `(document.querySelector("#artifacts")?.innerText ?? "")`;
  for (const nth of ["", " again"]) {
    say(A, "tool report.md"); await until(`/written by the stub: report\\.md/.test(${pane})`, 10000).catch(notYet); await idle(A); await sleep(300);
    ok(`HM-folder-file${nth ? "-again" : ""}`, await ev(`/written by the stub: report\\.md/.test(${pane}) && !/the old report/.test(${pane})`), `a file written in the chosen folder${nth}: that one is shown`, await ev(pane));
  }
  await sheet();
  await press(".use-folder .use-row button"); for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok("HM-folder-esc", await ev(`!!document.querySelector("dialog.use-dlg[open]") && document.querySelector(".use-folder form").hidden`), "Escape leaves the box, not the sheet");
  H.chats.set(A, { folder: "" });
  ok("HM-folder-elsewhere", await seen(`/~\\/work/.test(${text(".use-folder")})`, 4000), "changed in another browser: the open sheet follows", await ev(text(".use-folder")));
  await pick("bypassPermissions");
  ok("HM-folder-none", modeOf(A) === undefined && await ev(`document.querySelector(".use-folder").getClientRects().length === 0`), "with everything allowed there's no such folder to say");
  await pick("default");
  await shut();
  ok("HM-words", (await menu())?.[1] === "What it may do… | Manual", "the menu says it");
  await press("#attach-add");

  // ---- it asks
  say(A, "ask touch one");
  ok("HM-card", await seen(`document.querySelectorAll("#host-approvals .apq").length === 1`), "it asks: a card");
  const c1 = (await cards())[0];
  ok("HM-says", c1.startsWith("Claude Code asks to run a command on lab box") && c1.includes("touch one") && !c1.includes(join(home, "work")) && c1.includes("It says: “a stub's reason”") && c1.includes("“Allow for this chat” covers: Bash(touch one)") && /Deny\s+Allow for this chat\s+Allow once/.test(c1), "what, why, and three answers; no folder, which its request doesn't say", c1);
  ok("HM-list", await ev(`/Waiting for you/.test(${text("#threads")}) && /run a command: touch one/.test(${text("#threads")})`), "the chat list says so");
  ok("HM-off-focus", await ev(`!document.activeElement.closest("#host-approvals")`), "the keyboard isn't moved to it");
  await sleep(600); // (past the moment after a card moves, in which no press counts)
  await ev(`([...document.querySelectorAll("#host-approvals button")].at(-1).click(), true)`); await sleep(500);
  ok("HM-script", !made("one") && H.chats.openApprovals(A).length === 1, "a press that isn't the person's allows nothing");
  await showChat(B); ok("HM-elsewhere", await seen(`!document.querySelector("#host-approvals")`), "no other chat has its card"); await showChat(A);
  ok("HM-back", await seen(`document.querySelectorAll("#host-approvals .apq").length === 1`), "…back, it's there");
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HM-reload", await seen(`document.querySelectorAll("#host-approvals .apq").length === 1`, 15000) && !made("one") && H.chats.isRunning(A), "the page loaded again: it still waits, and is asked still");
  await answer("Allow once");
  ok("HM-once", await idle(A) && made("one") && await seen(`!document.querySelector("#host-approvals")`), "allowed once: done, and the card goes");
  say(A, "ask touch two"); await until(`!!document.querySelector("#host-approvals .apq")`);
  await answer("Deny");
  ok("HM-deny", await idle(A) && !made("two") && await seen(`/asked: refused: The person said no/.test(document.body.innerText)`), "denied: not done, and the agent goes on");
  say(A, "ask touch three"); await until(`!!document.querySelector("#host-approvals .apq")`); await answer("Allow for this chat"); await idle(A);
  say(A, "ask touch three"); ok("HM-chat", await idle(A) && made("three") && await ev(`!document.querySelector("#host-approvals")`), "allowed for this chat: not asked again");

  // ---- closed: the keyboard is on + again, but never taken from the box that was pressed just after
  const onAt = () => ev(`(document.activeElement?.closest("#editor") ? "box" : document.activeElement?.id)`);
  await idle(A); await sheet(); await shut(); await sleep(100);
  const plus = await onAt();
  // (pressed in the same moment: the browser says that a dialog closed only after it did)
  await sheet(); await ev(`(() => { document.querySelector("dialog.use-dlg .use-x").click(); const box = document.querySelector("#editor [contenteditable='true'], #editor .mb-block"); for (const t of ["mousedown", "mouseup", "click"]) box.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, detail: 1 })); if (box.isContentEditable) box.focus(); return true; })()`);
  const pressed = await onAt(); await sleep(300);
  ok("HM-closed-focus", plus === "attach-add" && (await onAt()) === "box", "the sheet closed: the keyboard is on + again, or stays in the message box pressed meanwhile", [plus, pressed, await onAt()]);
  // ---- a message never goes before the choice it was sent after
  await idle(A); await sheet();
  let free = hold("chat.list"), since = Date.now();
  await press(`dialog.use-dlg input[value="acceptEdits"]`); for (let i = 0; i < 100 && modeOf(A) !== "acceptEdits"; i++) await sleep(25);
  await press(`dialog.use-dlg input[value="plan"]`); await press(`dialog.use-dlg input[value="default"]`); await click("dialog.use-dlg .use-x");
  let n0 = sentTo(A);
  await type("ask touch order"); await enter(); await sleep(700);
  ok("HM-order-waits", modeOf(A) === "acceptEdits" && sentTo(A) === n0 && !H.chats.isRunning(A), "chosen twice, the first still on its way: the message waits", [modeOf(A), sentTo(A), n0]);
  free(); delete at["chat.list"]; await waits(A);
  ok("HM-order", modeOf(A) === "default" && sentTo(A) === n0 + 1 && !made("order") && H.chats.openApprovals(A).length === 1, "…and runs in what was chosen last: it asks", [modeOf(A), sentTo(A), n0, H.chats.isRunning(A), await story(since)]);
  H.chats.interrupt(A); await idle(A);
  // (one that isn't kept: the message comes back, and nothing ran)
  H.chats.set(A, { mode: "" }); await sleep(300); await sheet();
  free = hold("chat.set", () => ({ error: { code: -32000, message: "the disk is full" } }));
  await press(`dialog.use-dlg input[value="default"]`); await click("dialog.use-dlg .use-x");
  n0 = sentTo(A); await type("ask touch lost"); await enter(); await sleep(500);
  ok("HM-unkept-waits", sentTo(A) === n0 && !made("lost"), "the choice not kept yet: the message waits", [sentTo(A), n0, await box()]);
  free();
  ok("HM-unkept", await seen(`/Not sent: what its agent may do couldn't be changed \\(the disk is full\\)/.test(document.body.innerText)`, 5000) && await seen(`/ask touch lost/.test(document.querySelector("#editor").innerText)`, 3000) && sentTo(A) === n0 && !made("lost") && modeOf(A) === undefined, "…the host didn't take it: said, the message back in its box, nothing run", [await box(), sentTo(A), n0]);
  // (nor one said, and only later sent for: the sheet was closed before the answer)
  free = hold("chat.set", () => ({ error: { code: -32000, message: "the disk is full" } }));
  await sheet(); await press(`dialog.use-dlg input[value="default"]`); await click("dialog.use-dlg .use-x"); await sleep(100);
  await sheet(); ok("HM-reopened", await ev(`/Saving/.test(${text("dialog.use-dlg")}) && [...document.querySelectorAll("dialog.use-dlg .use-pick:not(.use-folder)")].every((f) => f.disabled)`), "the sheet opened again meanwhile: it waits too");
  free(); await until(`!document.querySelector("dialog.use-dlg .use-pick").disabled`, 5000);
  ok("HM-reopened-shows", (await chosen()) === "bypassPermissions", "…then shows what the chat has"); await shut();
  await ev(`(document.querySelectorAll(".toast, #toast").forEach((t) => (t.textContent = "")), true)`); await press("#editor .mb"); await enter();
  ok("HM-unkept-later", await seen(`/Not sent: what its agent may do/.test(document.body.innerText)`, 5000) && sentTo(A) === n0 && !made("lost"), "sent after a choice that wasn't kept: held once");
  delete at["chat.set"]; await until(`/ask touch lost/.test(document.querySelector("#editor").innerText)`, 5000); await press("#editor .mb"); await enter();
  ok("HM-unkept-again", await (async () => { for (let i = 0; i < 200 && !made("lost"); i++) await sleep(25); return made("lost"); })() && sentTo(A) === n0 + 1, "sent again, knowing: it goes", [sentTo(A), n0, await story(since)]); await idle(A);
  await sheet(); await pick("default"); await shut();

  // (the sheet opened again while a choice is kept, another folder set in it, and a message sent: it waits for both)
  free = hold("chat.set", () => null);
  await sheet(); await press(`dialog.use-dlg input[value="plan"]`); await press(`dialog.use-dlg input[value="default"]`); await click("dialog.use-dlg .use-x"); await sleep(100);
  await sheet(); await press(".use-folder .use-row button"); await ev(`(document.querySelector(".use-folder input").select(), true)`); await send("Input.insertText", { text: "~/proj" }); await press(".use-folder form [type=submit]"); await sleep(100); await click("dialog.use-dlg .use-x");
  await type("tool after.md"); await enter(); await sleep(300);
  const waited = !existsSync(join(home, "proj", "after.md")) && !existsSync(join(home, "work", "after.md"));
  free(); delete at["chat.set"];
  ok("HM-reopened-folder", waited && await (async () => { for (let i = 0; i < 200 && !existsSync(join(home, "proj", "after.md")); i++) await sleep(25); return existsSync(join(home, "proj", "after.md")); })() && !existsSync(join(home, "work", "after.md")), "a folder set as the sheet was open again, the choice before it still on its way: the message runs there", [waited, H.chats.get(A).meta, await ev(text("dialog.use-dlg"))]);
  await idle(A); H.chats.set(A, { folder: "" });

  // (in a chat longer than the page, at its end: the end stays in view over the card, and once it has gone)
  {
    const below = `(() => { const l = document.querySelector("#log"); return l.scrollHeight > l.clientHeight + 100 ? Math.round(l.scrollHeight - l.scrollTop - l.clientHeight) : "short"; })()`;
    say(A, "A long paragraph of many words. ".repeat(120)); await idle(A); await until(`!/Working…/.test(${text("#log")})`); await sleep(300);
    await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(200);
    say(A, "ask touch end"); await until(`!!document.querySelector("#host-approvals .apq")`); await sleep(300);
    const over = await ev(below); await answer("Allow once"); await idle(A); await until(`!document.querySelector("#host-approvals")`); await sleep(300);
    ok("HM-end", over < 5 && (await ev(below)) < 5, "a card in a long chat, at its end: what was said last stays in view", { over, after: await ev(below) });
    // (what stood last goes, as "Working…" does, and a row above grows by a pixel in the same moment: still at its end, with 1 under it)
    const pixel = await ev(`(async () => {
      const log = document.querySelector("#log"), wrap = document.querySelector(".composer-wrap"), frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const under = () => log.scrollHeight - log.scrollTop - log.clientHeight, part = document.createElement("div"), card = document.createElement("div");
      part.style.cssText = "flex:none;height:60px"; log.append(part); await frame(); log.scrollTop = 1e9; await frame(); await frame();
      log.style.overflowAnchor = "none"; part.style.height = "30px"; const none = under(); part.style.height = "31px"; await frame(); // (else Chrome's scroll anchoring may take that pixel up)
      const at = under(); card.style.cssText = "flex:none;height:150px"; wrap.prepend(card); await frame(); await frame();
      const now = under(); card.remove(); part.remove(); log.style.overflowAnchor = ""; await frame();
      return { none, at, now };
    })()`);
    ok("HM-end-pixel", pixel.at === 1 && pixel.now < 5, "…also with a pixel left under it when the card comes", pixel);
    // (two pixels up, by the person, where the browser's whole numbers say there is one: a screen of 1.5, whose pixels are smaller)
    const up = await ev(`(async () => {
      const log = document.querySelector("#log"), wrap = document.querySelector(".composer-wrap"), frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const real = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight").get, card = document.createElement("div");
      Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => real.call(log) - 1 });
      log.dispatchEvent(new WheelEvent("wheel", { deltaY: -2 }));
      log.scrollTop -= 300; await frame(); await frame(); log.scrollTop = 1e9; await frame(); await frame();
      log.scrollTop -= 2; await frame(); await frame();
      const under = log.scrollHeight - log.scrollTop - log.clientHeight, was = log.scrollTop;
      card.style.cssText = "flex:none;height:150px"; wrap.prepend(card); await frame(); await frame();
      const moved = log.scrollTop - was; card.remove(); delete log.scrollHeight; log.scrollTop = 1e9; await frame(); await frame();
      return [under, moved];
    })()`);
    ok("HM-end-up", up[0] === 1 && up[1] === 0, "two pixels up from the end, one by the browser's numbers: what is read stays where it is when a card comes", up);
  }

  // (several, and a double press: the second of it is on the next card)
  say(A, "askhold touch h"); await waits(A, 3); await until(`document.querySelectorAll("#host-approvals .apq").length === 3`);
  let spot = await (async () => { const q = await button("Allow once"); await ev(`(document.querySelector('${q}').scrollIntoView({ block: "nearest" }), true)`); await sleep(500); return post(q); })();
  const hit = async (clickCount) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount }); };
  await hit(1); await hit(2); await until(`document.querySelectorAll("#host-approvals .apq").length === 2`);
  { const q = await button("Allow once"); await ev(`(document.querySelector('${q}').scrollIntoView({ block: "nearest" }), true)`); spot = await post(q); }
  const under = await ev(`document.elementFromPoint(${spot.x}, ${spot.y})?.textContent`); await hit(1); await sleep(500);
  ok("HM-under", under === "Allow once", "(a press at once on the next card's button)", under);
  ok("HM-double", made("h1") && !made("h2") && !made("h3") && H.chats.openApprovals(A).length === 2, "a double press, or one as the cards move, answers one card, never the next", H.chats.openApprovals(A).map((x) => x.text));
  // (answered from another browser: the card goes)
  H.chats.decide(A, H.chats.openApprovals(A)[0].id, "no");
  ok("HM-other", await seen(`document.querySelectorAll("#host-approvals .apq").length === 1`) && /touch h3/.test((await cards())[0]), "answered elsewhere: its card goes, the other stays");
  // (the host says it no longer waits, though the card was still there)
  at["chat.approve"] = () => ({ result: { done: false } });
  await answer("Allow once"); ok("HM-late", await seen(`/It no longer waits for this/.test(${text("#host-approvals")})`), "pressed too late: said");
  at["chat.approve"] = () => ({ error: { code: -32000, message: "no room" } });
  await answer("Allow once"); ok("HM-fail", await seen(`/Not answered: no room/.test(${text("#host-approvals")})`) && !made("h3"), "an answer that didn't arrive: said, the card stays");
  delete at["chat.approve"]; H.chats.interrupt(A); await idle(A);
  ok("HM-stop", await seen(`!document.querySelector("#host-approvals")`) && !made("h3"), "stopped: withdrawn");

  // (the agent's words are text, and hide nothing)
  ok("HM-hidden-list", HIDDEN.toLowerCase() === `[${HIDDEN_SRC}\\u2028\\u2029]`.toLowerCase(), "what doesn't show is the one list the page's windows have", [HIDDEN, HIDDEN_SRC]);
  const nasty = `echo <img src=x onerror="window.pwned=1">\u202e hidden\u200b\u034f\ufe0f\u180b\u2800\u{e0100}\u17b4\n${"\n".repeat(30)}rm -rf important`;
  say(A, `ask ${nasty}`); await until(`!!document.querySelector("#host-approvals .apq")`);
  const t = await ev(`document.querySelector("#host-approvals pre").textContent`), sc = await ev(`(() => { const p = document.querySelector("#host-approvals pre"); return p.scrollHeight > p.clientHeight; })()`);
  ok("HM-text", t.includes("<img src=x") && t.includes("⟨U+202E⟩ hidden⟨U+200B⟩⟨U+034F⟩⟨U+FE0F⟩⟨U+180B⟩⟨U+2800⟩⟨U+E0100⟩⟨U+17B4⟩") && t.endsWith("rm -rf important") && !(await ev(`!!window.pwned || !!document.querySelector("#host-approvals img")`)), "text, never markup; what can't be seen is shown; nothing cut", t);
  ok("HM-long", sc && /32 lines, \d+ characters: scroll to read it all/.test((await cards())[0]), "one with more below says so", await cards());
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await sleep(400);
  const fit = await ev(`(() => { const r = document.querySelector("#host-approvals").getBoundingClientRect(), e = document.querySelector("#editor").getBoundingClientRect(); return { allow: document.querySelector("#host-approvals .primary").getBoundingClientRect().bottom, bottom: r.bottom, left: r.left, right: r.right, top: r.top, editor: e.bottom, wide: document.documentElement.scrollWidth }; })()`);
  ok("HM-phone", fit.left >= 0 && fit.right <= 390 && fit.top >= 0 && fit.editor <= 780 && fit.wide <= 390 && fit.allow <= fit.bottom + 1, "on a phone it fits, its answers in sight, with the message box under it", fit);
  // (a small phone with its keyboard up; a file its agent wrote before is open, over all of a phone: closed)
  await ev(`(document.querySelector("#artifacts") && document.body.classList.contains("has-artifact") && document.querySelector("#artifacts #close")?.click(), true)`); await seen(`!document.body.classList.contains("has-artifact")`, 3000);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 380, deviceScaleFactor: 2, mobile: true }); await sleep(500);
  const tight = await ev(`(() => { const at = (q) => document.querySelector(q).getBoundingClientRect(), box = at(".composer-wrap .composer"), list = at("#host-approvals"), pre = at("#host-approvals pre"), row = at("#host-approvals .clq-row"); const seen = (b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; }; return { box: box.bottom, buttons: [...document.querySelectorAll("#host-approvals button")].map(seen), words: Math.round(Math.min(row.top, list.bottom) - Math.max(pre.top, list.top)), wide: document.documentElement.scrollWidth }; })()`);
  ok("HM-phone-keyboard", tight.box <= 380 && tight.buttons.every(Boolean) && tight.words >= 36 && tight.wide <= 360, "…over a small phone's keyboard too: what it asks, every answer and the message box", tight);
  // (the line of its model takes none of that; it is there in a high window)
  const LINE = `(() => { const o = document.querySelector("#agent-opts"); return o.hidden ? null : Math.round(o.getBoundingClientRect().height); })()`;
  const hint = () => ev(`document.querySelector("#editor [data-placeholder]")?.dataset.placeholder ?? document.querySelector("#editor textarea")?.placeholder`);
  const lowLine = await ev(LINE), smallHint = await hint();
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  const highLine = await ev(LINE), largeHint = await hint();
  ok("HM-phone-hint", smallHint === "Message “Lead” on lab box…" && largeHint === smallHint + " Shift+Enter to send", "at 360 × 380 the box keeps the host name and leaves the shortcut for a wider window", [smallHint, largeHint]);
  // (by keyboard alone)
  await ev(`([...document.querySelectorAll("#host-approvals button")].find((b) => b.textContent === "Deny").focus(), true)`); await sleep(500);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
  ok("HM-keys", await idle(A) && await seen(`!document.querySelector("#host-approvals") && !!document.activeElement.closest("#editor")`), "answered with the keyboard: the caret is back in the message box", await ev(`document.activeElement.outerHTML.slice(0, 120)`));
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 380, deviceScaleFactor: 2, mobile: true }); await sleep(300);
  const backLine = await ev(LINE);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  ok("HM-phone-line", lowLine === 0 && highLine > 15 && backLine > 15, "the line of its model gives way over a phone's keyboard while a question waits, and is back once it's answered", { lowLine, highLine, backLine });

  // ---- Codex, and an agent with nothing to choose
  await showChat(B);
  const lb = await sheet();
  ok("HM-codex", lb?.[1] === "What it may do… | Full access, approvals never" && (await chosen()) === "danger-full-access/never", "Codex: its sandbox and its approvals", lb);
  await pick("read-only");
  const never = await ev(warned);
  await pick("on-request");
  ok("HM-first-never", never && await seen(`!(${warned})`), "Codex follows Approvals even when its folder is read only");
  ok("HM-codex-kept", modeOf(B) === "read-only/on-request" && (await chosen()) === "read-only/on-request", "both kept", modeOf(B));
  await shut();
  say(B, "patch p"); await until(`!!document.querySelector("#host-approvals .apq")`);
  ok("HM-codex-card", /^Codex asks to change files on lab box/.test((await cards())[0]) && /add \/w\/p\s+made/.test((await cards())[0]), "it asks: every change", await cards());
  await answer("Allow once"); ok("HM-codex-done", await idle(B) && made("p"), "allowed");
  say(B, "ask touch q"); await until(`!!document.querySelector("#host-approvals .apq")`);
  ok("HM-codex-where", /touch q\s+in \/w\s/.test((await cards())[0]), "a command whose request says its folder: shown", await cards());
  await answer("Deny"); await idle(B);
  say(B, "usetool we\u034fird\ufe0f"); await until(`!!document.querySelector("#host-approvals .apq")`);
  ok("HM-hidden-names", /asks to use we⟨U\+034F⟩ird⟨U\+FE0F⟩ \(sagebrush_host\)/.test((await cards())[0]) && /covers: we⟨U\+034F⟩ird⟨U\+FE0F⟩, whatever/.test((await cards())[0]), "a tool's name with what can't be seen in it: written out, in what it asks and in what allowing it covers", await cards());
  await answer("Deny"); await idle(B);
  say(B, "patchlate late"); await until(`!!document.querySelector("#host-approvals .apq")`);
  ok("HM-late-changes", await seen(`!document.querySelector("#host-approvals")`, 5000) && await idle(B) && !made("late"), "its changes grew while the card was shown: the card goes, nothing done");
  // (changed elsewhere, as the person chooses from what they were shown: not mixed with it)
  await sheet();
  H.chats.set(B, { mode: "workspace-write/untrusted" });
  ok("HM-follows", await seen(`[...document.querySelectorAll("dialog.use-dlg input[type=radio]:checked")].map((i) => i.value).join("/") === "workspace-write/untrusted"`, 4000) && /It was changed in another browser/.test(await ev(text("dialog.use-dlg"))), "changed in another browser: the open sheet shows it", await chosen());
  H.chats.set(B, { mode: "" }); await seen(`document.querySelector('dialog.use-dlg input[value="danger-full-access"]').checked`, 4000);
  at["chat.set"] = () => { delete at["chat.set"]; H.chats.set(B, { mode: "read-only/on-request" }); };
  await press(`dialog.use-dlg input[value="untrusted"]`);
  ok("HM-stale", await seen(`/Not changed: it was changed in another browser meanwhile\\. This is how it is now\\./.test(${text("dialog.use-dlg")})`, 8000) && modeOf(B) === "read-only/on-request" && (await chosen()) === "read-only/on-request", "…just before the choice came: not overwritten, and shown as it is", [modeOf(B), await chosen(), await ev(text("dialog.use-dlg"))]);
  await shut();
  await showChat(O); await ev(`(HTMLInputElement.prototype.click = function () { window.picked = (window.picked ?? 0) + 1; }, true)`);
  ok("HM-open", (await menu()) === null && (await ev(`window.picked`)) === 1, "an open model's chat has none here: + attaches at once");

  // ---- a new chat: chosen before its first message
  H.models.add({ provider: "endpoint", base: "http://127.0.0.1:9/v1", model: "small-7b" });
  await go(`${origin}/agents/?speed=20&chat=${A}`); await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  const before = H.chats.list().length;
  await click("#new"); await until(`!!document.querySelector(".new-menu")`); await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /On lab box/.test(b.textContent)).click(), true)`);
  // (it's offered the open model of the chat before it, the one used last there)
  const agent = async (v) => { await click("#who"); await until(`!!document.querySelector("dialog.host-chat-dlg[open] select")`, 8000); await ev(`(() => { const s = document.querySelector("dialog.host-chat-dlg select"); s.value = "${v}"; s.dispatchEvent(new Event("change")); return true; })()`); await sleep(200); await click("dialog.host-chat-dlg .row .primary"); await until(`!document.querySelector("dialog.host-chat-dlg")`, 8000); };
  await agent("claude");
  ok("HM-new", await seen(`document.querySelector("#threads .thread.on")?.textContent.includes("New chat")`) && (await sheet())?.[1] === "What it may do… | Bypass permissions" && H.chats.list().length === before, "a new chat, not on the host yet: the same choice", await ev(text("#threads")));
  await pick("default"); await shut();
  // (another agent for it, before it's made: held back there too; and back again, as it was)
  // (by way of one that has no modes)
  await agent("open"); const lo = await ev(`document.querySelector("#who").title`);
  ok("HM-new-open", /Open model/.test(lo), "an open model for it, which has no modes", lo);
  await agent("codex"); const lx = await menu(); await press("#attach-add");
  ok("HM-new-agent", lx?.[1] === "What it may do… | Workspace write, approvals on request", "its agent changed, and again: one of the new agent's that asks, never everything", lx);
  await agent("claude"); await sheet(); await pick("default"); await shut();
  await sheet(); await folder("~/proj"); await shut();
  await type("ask touch fresh"); await enter();
  ok("HM-new-asks", await seen(`!!document.querySelector("#host-approvals .apq")`, 15000) && !made("fresh"), "its first message already runs in it: it asks", H.chats.list().map((c) => [c.title, c.mode]));
  const N = H.chats.list().find((c) => c.running)?.id;
  ok("HM-new-kept", N && modeOf(N) === "default", "…kept by the host");
  ok("HM-new-folder", N && H.chats.get(N).meta.folder === realpathSync(join(home, "proj")), "…with its folder", N && H.chats.get(N).meta);
  if (N) { H.chats.interrupt(N); await idle(N); }
  await click("#new"); await until(`!!document.querySelector(".new-menu")`); await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /On lab box/.test(b.textContent)).click(), true)`); await until(`document.querySelector("#threads .thread.on")?.textContent.includes("New chat")`);
  const next = await menu(); await press("#attach-add");
  ok("HM-new-own", next?.[1] === "What it may do… | Bypass permissions" && await ev(`!/"(mode|folder)"/.test(localStorage.getItem("sb-host-chat-choice-v1") ?? "")`), "the choice was that chat's: the next new one has its agent's default", next);

  // (one whose first message goes to an open model: the mode chosen before is kept there for the agents after it)
  const fresh = async () => { await click("#new"); await until(`!!document.querySelector(".new-menu")`); await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /On lab box/.test(b.textContent)).click(), true)`); await until(`document.querySelector("#threads .thread.on")?.textContent.includes("New chat")`); };
  await sheet(); await pick("plan"); await folder("~/proj"); await shut();
  await agent("open"); await type("by way of an open model"); await enter();
  const V = await until(`!document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`, 15000).then(() => ev(`document.querySelector("#threads .thread.on").dataset.thread`));
  await idle(V); const kept = H.chats.get(V).meta;
  await agent("codex"); const vx = modeOf(V); await agent("claude");
  ok("HM-new-open-kept", kept.agent === "open" && !kept.mode && kept.folder === realpathSync(join(home, "proj")) && vx === "workspace-write/on-request" && modeOf(V) === "plan", "a new chat begun on an open model: another agent after it asks, and the one the mode was chosen for has it again", [kept, vx, modeOf(V)]);
  await fresh(); await agent("open"); await type("nothing chosen"); await enter();
  const V2 = await until(`!document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`, 15000).then(() => ev(`document.querySelector("#threads .thread.on").dataset.thread`));
  await idle(V2); await agent("claude");
  ok("HM-new-open-none", V2 !== V && H.chats.get(V2).meta.agent === "claude" && !modeOf(V2), "…and one with nothing chosen has its agent's default, as ever", H.chats.get(V2).meta);

  // (its message sent: the chat made for it, and how its last program was started)
  const onHost = () => until(`!document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`, 15000).then(() => ev(`document.querySelector("#threads .thread.on").dataset.thread`));
  const ran = () => { const t = readFileSync(join(home, "stub.log"), "utf8").trim().split("\n").map((x) => JSON.parse(x)).filter((x) => x.method === "thread/start").at(-1)?.params; return t && `${t.sandbox}/${t.approvalPolicy}`; };
  const none = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`);
  const sendBox = async () => { await type(""); await enter(); };
  // (what the host offers comes late: another agent chosen before it's known, the message sent before it, and after it)
  for (const [when, after] of [["before", false], ["after", true]]) {
    await fresh(); await agent("claude"); await sheet(); await pick("default"); await shut(); await agent("open"); await type(`late ${when}`); await sleep(600);
    const free = hold("chat.list");
    await go(await ev("location.href")); await until(`/late ${when}/.test(document.querySelector("#editor .mb")?.innerText ?? "")`, 10000);
    await agent("codex"); const early = await ev(`document.querySelector("#who").title`), chats = H.chats.list().length;
    if (!after) { await sendBox(); await sleep(400); }
    const waited = H.chats.list().length === chats && (await none());
    free(); delete at["chat.list"];
    let shown = null;
    if (after) { await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await until(`!!document.querySelector('#threads .thread[data-thread="${A}"]')`, 10000); await sleep(500); shown = await menu(); await press("#attach-add"); await sendBox(); }
    const id = await onHost(); await until(`/late ${when}/.test(${text("#thread")})`, 8000).catch(notYet); await idle(id);
    ok(`HM-new-late-${when}`, /Codex/.test(early) && waited && modeOf(id) === "workspace-write/on-request" && ran() === "workspace-write/on-request" && (!after || shown?.[1] === "What it may do… | Workspace write, approvals on request"), `an open model, then Codex chosen before the host has said what it offers, sent ${when} it: its first turn asks${after ? ", and + says so" : ""}`, [early, waited, modeOf(id), ran(), shown]);
  }
  // (each answer on the way lost in turn, and the message sent again: it goes once all of it is in place)
  await fresh(); await agent("claude"); await sheet(); await pick("plan"); await folder("~/proj"); await shut(); await agent("open"); await type("lost on the way");
  const early = [], had = H.chats.list().length;
  for (const [verb, nth] of [["chat.create", 1], ["chat.set", 1], ["chat.set", 2]]) {
    let k = 0;
    at[verb] = async (p, table) => { if (++k !== nth) return; await call0.call(table, verb, p, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal }); return { error: { code: -32000, message: "the answer was lost" } }; };
    await sendBox(); await until(`/Not sent: the answer was lost/.test(document.body.innerText) && document.querySelector("#editor .mb").innerText.trim() === "lost on the way"`, 10000);
    early.push(H.chats.list().length - had, H.chats.list().reduce((n, c) => n + (c.title === "lost on the way" ? sentTo(c.id) : 0), 0));
    delete at[verb]; await until(`!/Not sent: the answer was lost/.test(document.body.innerText)`, 10000);
  }
  await sendBox(); const Z = await onHost(); await idle(Z);
  { const m = H.chats.get(Z).meta; await agent("codex"); const x = modeOf(Z); await agent("claude"); ok("HM-new-open-again", early.join() === "1,0,1,0,1,0" && sentTo(Z) === 1 && m.agent === "open" && x === "workspace-write/on-request" && modeOf(Z) === "plan", "an answer lost as it's made, and sent again: one chat, no message before its mode is kept there; Codex asks after it, and Claude Code has its own again", [early, m, x, modeOf(Z)]); }
  // (the picker for a model opened and closed, then its tab closed: another tab has the chat as it was left)
  await fresh(); await agent("claude"); await sheet(); await pick("plan"); await shut();
  await click("#who"); await until(`!!document.querySelector("dialog.host-chat-dlg[open] select")`, 8000); await ev(`(() => { const s = document.querySelector("dialog.host-chat-dlg select"); s.value = "open"; s.dispatchEvent(new Event("change")); return true; })()`);
  await until(`[...document.querySelectorAll("dialog.host-chat-dlg button")].some((b) => /^Add another/.test(b.textContent) && !b.disabled)`, 8000);
  await ev(`([...document.querySelectorAll("dialog.host-chat-dlg button")].find((b) => /^Add another/.test(b.textContent)).click(), true)`); await until(`!document.querySelector("dialog.host-chat-dlg") && !!document.querySelector(".om-dlg")`, 8000);
  await ev(`(document.querySelector(".om-dlg").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`); await until(`!!document.querySelector("dialog.host-chat-dlg[open] select")`, 8000);
  await click("dialog.host-chat-dlg .row .primary"); await until(`!document.querySelector("dialog.host-chat-dlg")`, 8000);
  await type("from a closed tab"); await sleep(600);
  await send("Page.navigate", { url: `${origin}/favicon.ico` }); await sleep(500); await ev(`(sessionStorage.clear(), true)`);
  await go(`${origin}/agents/?speed=20`); await until(`[...document.querySelectorAll("#threads .thread")].some((t) => t.dataset.thread.startsWith("host-"))`, 15000); await ev(`([...document.querySelectorAll("#threads .thread")].find((t) => t.dataset.thread.startsWith("host-")).click(), true)`);
  await until(`/from a closed tab/.test(document.querySelector("#editor .mb")?.innerText ?? "")`, 8000);
  { const w = await ev(`document.querySelector("#who").title`); await agent("codex"); const x = await menu(); await press("#attach-add"); await agent("open"); await agent("claude"); const c = await menu(); await press("#attach-add"); await agent("open");
    await sendBox(); const id = await onHost(); await idle(id); await agent("codex");
    ok("HM-new-open-tab", /Open model/.test(w) && x?.[1] === "What it may do… | Workspace write, approvals on request" && c?.[1] === "What it may do… | Manual" && modeOf(id) === "workspace-write/on-request", "the picker closed, the tab closed: in another tab the chat still asks, before its first message and after it", [w, x, c, modeOf(id)]); }
  // (the host starts anew between the chat made and its mode)
  await fresh(); await agent("claude"); await sheet(); await pick("plan"); await shut(); await agent("open"); await type("over a restart");
  { const port = H.transport.loopbackPort; let down = false;
    at["chat.set"] = () => { if (down) return; down = true; H.stop(); return { error: { code: -32000, message: "stopping" } }; };
    await sendBox(); await until(`document.querySelector("#editor .mb").innerText.trim() === "over a restart" && !document.querySelector("#threads .thost .conn.on")`, 15000);
    delete at["chat.set"]; H = startHost({ ...hostOpts, port }); const c0 = H.chats.list().find((c) => !c.last);
    await sleep(500); await sendBox(); const id = await onHost(); await idle(id); const m = H.chats.get(id).meta;
    await agent("claude");
    ok("HM-new-open-restart", c0?.id === id && !c0.mode && sentTo(id) === 1 && m.agent === "open" && modeOf(id) === "plan", "the host starts anew between the chat made and its mode: sent again, the same chat, its mode kept", [c0, m, modeOf(id)]); }

  // ---- a host from before modes: nothing is offered; and one that takes no notice of the choice isn't believed
  at["chat.set"] = (p, table) => { const { mode: _, ...rest } = p; return call0.call(table, "chat.set", rest, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal }); };
  await showChat(A); await sheet(); await press(`dialog.use-dlg input[value="plan"]`);
  ok("HM-old-set", await seen(`/Not changed: Sagebrush there is too old for that: update it first/.test(${text("dialog.use-dlg")})`) && (await chosen()) === "default", "a host that takes no notice of a mode: said, never shown as chosen", await ev(text("dialog.use-dlg")));
  await shut(); delete at["chat.set"];
  at["chat.list"] = async (p, table) => { const r = await call0.call(table, "chat.list", p, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal }); delete r.result.modes; return r; };
  await go(`${origin}/agents/?speed=20&chat=${A}`); await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(500);
  await ev(`(HTMLInputElement.prototype.click = function () { window.picked = (window.picked ?? 0) + 1; }, true)`);
  ok("HM-old", (await menu()) === null && (await ev(`window.picked`)) === 1, "a host from before modes: + attaches at once");
  ok("HM-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const h of [H, H2]) try { h?.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
