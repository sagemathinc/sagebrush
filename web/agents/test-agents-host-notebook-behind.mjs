// ci: web-artifacts-hosts.1 order=11 runner=bun chrome
// A host's notebooks that go on when nobody looks at them, in the Agents page's next UI, in headless Chrome against the
// assembled host (this browser's own: test-agents-notebook-behind.mjs): one whose kernel is started runs on as another
// chat is shown, and is there again with its variables; opened beside another chat it is that one, not a second; a cell
// that runs as the page is reloaded goes on, all it wrote shown; the Activity window lists them, opens them, stops a cell
// and ends a kernel, also one whose browser is gone; a chat deleted ends its notebooks; renamed, or its
// folder, one goes on under its new name.
//   (built as test-agents-host-notebook.mjs says)
//   CHROME=google-chrome bun web/agents/test-agents-host-notebook-behind.mjs      (SB_SAGEBRUSH: another sagebrush command)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { ERR } from "../../host/src/protocol.ts";
import { VerbError, VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};
process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", join(here, "..", "..", "build", "cli", "pyjs.cjs")]);

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostnbbehind-profile-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-hostnbbehind-"));
mkdirSync(join(home, "proj"));
const CODE = {
  first: `x = 41\nprint("made x")`,
  after: `print("x is", x)`,
  ticks: `import time as t2\nfor i2 in range(40):\n    print("t%d;" % i2, end="", flush=True)\n    t2.sleep(0.1)`,
  long: `import time as t1\nfor i1 in range(6000):\n    t1.sleep(0.1)`,
};
const file = join(home, "proj", "run.ipynb"), notebook = JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, nbformat: 4, nbformat_minor: 5 });
writeFileSync(file, notebook);
// (one with a cell that runs for a while)
CODE.walk = `import time as t3\nfor i3 in range(120):\n    print("w%d;" % i3, end="", flush=True)\n    t3.sleep(0.1)`;
// (…and one that runs till it's stopped, the next one waiting for it)
CODE.loop = `import time as t5\nwhile True:\n    t5.sleep(0.1)`;
CODE.next = `open("two.txt", "a").write("ran")`;
writeFileSync(join(home, "proj", "two.ipynb"), JSON.stringify({ ...JSON.parse(notebook), cells: ["first", "loop", "next"].map((id) => ({ cell_type: "code", id, metadata: {}, source: CODE[id], execution_count: null, outputs: [] })) }));
writeFileSync(join(home, "proj", "walk.ipynb"), JSON.stringify({ ...JSON.parse(notebook), cells: ["first", "walk", "after"].map((id) => ({ cell_type: "code", id, metadata: {}, source: CODE[id], execution_count: null, outputs: [] })) }));
// (each writes to a file as it runs; l4 runs till there is one called go)
const mark = (name, what) => `open("${name}.txt", "a").write(str(${what}) + " ")`;
Object.assign(CODE, { l1: `y = [1]\n${mark("made", "y[0]")}`, l2: mark("used", "len(y)"), l3: mark("other", 3), l4: `import os, time as t4\ny.append(2)\nprint("on", flush=True)\nwhile not os.path.exists("go"):\n    t4.sleep(0.1)\nprint("over")` });
CODE.l1theirs = CODE.l1.replace("[1]", "[7]"); CODE.l2theirs = `${CODE.l2} # theirs`; CODE.l4theirs = `${CODE.l4} # theirs`;
// (s1never: its whole wait inside the try, for a Stop that lands between two sleeps ended the cell)
Object.assign(CODE, { s1: `import os, time as t5\n${mark("s", 1)}\nprint("s on", flush=True)\nwhile not os.path.exists("go"):\n    t5.sleep(0.1)\nprint("s over")`, s1never: `import os, time as t5\n${mark("s", 1)}\nprint("s on", flush=True)\nwhile not os.path.exists("go"):\n    try:\n        while not os.path.exists("go"):\n            t5.sleep(0.1)\n    except KeyboardInterrupt:\n        print("s no", flush=True)`, s1theirs: `print(123)`, s2: `print("s2 ran")` });
CODE.e1 = `import os, time as t6\nx = 1; print(x, flush=True)\nwhile not os.path.exists("go"):\n    t6.sleep(0.1)\nprint("over")`;
CODE.e1empty = "";
const late = (...ids) => writeFileSync(join(home, "proj", "late.ipynb"), JSON.stringify({ ...JSON.parse(notebook), cells: ids.map((k) => ({ cell_type: "code", id: k.slice(0, 2), metadata: {}, source: CODE[k], execution_count: null, outputs: [] })) }));
late("l1", "l2", "l3");
// (three more, of one short cell)
const MORE = ["m1", "m2", "m3"];
for (const m of MORE) { CODE[m] = `print("${m} ran")`; writeFileSync(join(home, "proj", `${m}.ipynb`), JSON.stringify({ ...JSON.parse(notebook), cells: [{ cell_type: "code", id: m, metadata: {}, source: CODE[m], execution_count: null, outputs: [] }] })); }
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
const H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [], leaves = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") leaves.push(m.params.type), cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  const onHost = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) { try { if (f()) return true; } catch {} } return false; };
  await send("Runtime.enable");
  await send("Page.enable");
  // (the analyzer of cells answers nothing till it's let: a slow page)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const W = Worker, held = [];
    window.__analyze = () => { sessionStorage.removeItem("slow-analyzer"); for (const f of held.splice(0)) f(); return true; };
    window.Worker = class extends W { constructor(u, o) { super(u, o); if (/sagebrush-analyze/.test(u)) this.slow = true; } postMessage(...a) { if (this.slow && sessionStorage.getItem("slow-analyzer")) held.push(() => super.postMessage(...a)); else super.postMessage(...a); } };
  })()` });
  // (whether "Saved in" was shown since __saved was last set to false: it may be there for a moment only)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver((l) => { for (const r of l) for (const n of r.addedNodes) if (r.target.classList?.contains("hnb-saved") && /^Saved in /.test(n.textContent)) window.__saved = true; }).observe(document, { subtree: true, childList: true })` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(300); writeFileSync(join(process.env.SHOTS, `hnb-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(loaded); await sleep(300); };
  const reload = async () => { await ev(`(window.__was = true)`); await send("Page.reload"); await until(`!window.__was && (${loaded})`); };
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  // (the notebook shown, and its cells by their code)
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const cell = (k) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(CODE[k])})`;
  const out = (k) => `(${cell(k)}?.querySelector('.out')?.innerText ?? "")`;
  const run = (k) => press(`${cell(k)}.querySelector('.runb')`);
  const word = (cls) => `(document.querySelector('#artifacts .${cls}:not([hidden])')?.textContent ?? "")`;
  const idle = (k) => `!/running|queued/.test(${cell(k)}?.className ?? "running")`;
  const opened = () => until(`!!${nb} && !!${cell("first")}`, 20000);
  const show = async (name = "run.ipynb") => { await until(`!!${row("proj")}`, 15000); if (!(await ev(`!!${row(name)}`))) await press(row("proj")); await until(`!!${row(name)}`, 10000); await press(row(name)); await opened(); };

  // (as a person does in the tree: F2, the new name, Enter)
  const key = async (k, code, vk, text = "") => { for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, text: type === "keyDown" ? text : "" }); };
  const rename = async (sel, to) => {
    await until(`!!${sel}`, 15000);
    await ev(`(${sel}.focus(), true)`);
    await key("F2", "F2", 113);
    const field = `document.querySelector("#side-files-body input.ft-input")`;
    await until(`!!${field}`, 5000);
    await sleep(50);
    await ev(`(${field}.focus(), ${field}.select(), true)`);
    await send("Input.insertText", { text: to });
    await key("Enter", "Enter", 13);
  };
  const TICKS = Array.from({ length: 40 }, (_, i) => `t${i};`).join("");
  const chats = `[...document.querySelectorAll("#threads .thread")].filter((b) => b.dataset.thread)`;
  const current = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const toChat = async (id) => { await press(`${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)})`); await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(id)}`, 5000); };
  // (a chat with something in it, so it stays in the list)
  const newChat = async (text, at = "In this browser") => {
    const was = await current();
    await press(`document.querySelector("#new")`);
    // (with a host paired it asks where)
    const where = `[...document.querySelectorAll(".new-menu button")].find((b) => b.innerText.startsWith(${JSON.stringify(at)}) && !b.disabled)`;
    await until(`!!${where}`, 10000);
    await press(where);
    // (on the host, one with nothing in it yet may be shown already: that one)
    await until(at === "In this browser" ? `new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)}` : `/^host-/.test(new URLSearchParams(location.search).get("chat"))`, 5000);
    const id = await current();
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    return id;
  };
  const asked = `!!document.querySelector("dialog[open]")`;
  const act = async () => { await press(`document.querySelector("#activity-btn")`); await until(`!!document.querySelector(".win")?.offsetParent || !!document.querySelector("dialog.win[open]")`, 10000); };
  const book = `document.querySelector(".act-notebooks .act-run")`, books = `document.querySelectorAll(".act-notebooks .act-run").length`;
  const bookButton = (t) => `[...(${book}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(t)})`;
  const shut = () => press(`document.querySelector('.win [data-key="close"]')`);

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  // (paired and connected: New asks where from then on)
  await until(`!document.querySelector("dialog[open]") && !!document.querySelector("#threads .thost .conn")?.classList.contains("on") && /lab box/.test(document.querySelector("#threads")?.innerText)`, 30000);
  // (a chat of the host, nothing sent in it yet; the others are this browser's)
  const A = await newChat("chat A", "On lab box");

  // ---- a host's notebook beside chat A goes on as another chat is shown
  await show();
  await run("first");
  await until(`/made x/.test(${out("first")})`, 60000);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")})`, 20000);
  const B_ = await newChat("chat B");
  ok("NB-leave", !(await ev(asked)) && !(await ev(`!!${nb}`)) && H.kernels.count() === 1 && H.kernels.holding() === 1, "another chat shown while a cell runs: nothing asked, the notebook goes on out of sight", [await ev(asked), H.kernels.count()]);
  await sleep(1500);
  await toChat(A);
  ok("NB-back", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "its chat shown again: the cell ran on, all its output there", await ev(out("ticks")));
  await run("after");
  ok("NB-vars", await seen(`${out("after")}.trim() === "x is 41"`, 10000) && H.kernels.count() === 1, "…with its variables, in the same kernel", await ev(out("after")));

  // ---- the same notebook opened beside chat B: that one, not a second
  await toChat(B_);
  await show();
  ok("NB-one", H.kernels.count() === 1 && (await ev(`${out("after")}.trim()`)) === "x is 41" && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1, "opened beside another chat: the same notebook, its outputs and kernel", [H.kernels.count(), await ev(out("after"))]);
  await toChat(A);
  await opened();
  ok("NB-one-back", H.kernels.count() === 1 && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1, "…and in the first again");

  // ---- Activity
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  const C = await newChat("chat C"); // (one that never had it)
  await act();
  ok("NB-activity", await seen(`${books} === 1 && /run\\.ipynb/.test(${book}.innerText) && /Running on lab box, beside “New chat”/.test(${book}.innerText)`, 8000), "Activity lists the notebook that runs behind another chat, with where", await ev(`document.querySelector(".win")?.innerText`));
  await shot("activity");
  await sleep(1200);
  await press(bookButton("Stop"));
  ok("NB-activity-stop", await seen(`/Idle on lab box/.test(${book}?.innerText) && !!${bookButton("Shut down")}`, 10000) && H.kernels.count() === 1, "Stop there stops the cell, its variables stay", await ev(`${book}?.innerText`));
  await press(bookButton("Open"));
  ok("NB-activity-open", await seen(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(A)} && /KeyboardInterrupt/.test(${out("long")})`, 10000), "Open shows it, beside its chat", [A, await current(), await ev(out("long"))]);

  // ---- the page reloaded while a cell runs
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")}) && !/t39;/.test(${out("ticks")})`, 20000);
  await reload();
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  ok("NB-reload", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 25000), "the page reloaded while a cell runs: it goes on, and all it wrote is there, once", await ev(`[${out("ticks")}, ${cell("ticks")}.className, ${word("hnb-warn")}]`));
  await run("after");
  ok("NB-reload-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 15000), "…its variables there", await ev(out("after")));
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await reload();
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  ok("NB-reload-running", await seen(`${cell("long")}.classList.contains("running")`, 15000), "one that still runs is shown running", await ev(`[location.search, document.querySelector("#artifacts")?.innerText.slice(0, 900), document.querySelectorAll('#artifacts .nb-root').length]`));
  // (so it counts as one that runs, which is never closed to make room, when its chat is left again)
  await toChat(C);
  await act();
  ok("NB-reload-left", await seen(`${books} === 1 && /Running on lab box, beside/.test(${book}.innerText) && !!${bookButton("Stop")}`, 8000) && H.kernels.holding() === 1, "…and its chat left again, Activity says that it runs", await ev(`${book}?.innerText`));
  await shut();
  await toChat(A);
  await opened();
  await sleep(1500);
  await run("long");
  ok("NB-reload-stop", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 15000), "…and Stop stops it", await ev(out("long")));

  // ---- Stop in the kernel's own dialog (its state clicked): its kernel on the host ends, also while a cell runs
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  const inPop = (what) => `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .hnb-kacts button")].find((b) => b.offsetParent && b.textContent === ${JSON.stringify(what)})`;
  await press(`document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-kstate")`);
  await ev(`(${inPop("Stop")}.focus(), true)`);
  await key("Enter", "Enter", 13, "\r");
  ok("NB-dialog-stop", await seen(`/not started/.test(${word("hnb-kstate")}) && ${idle("long")} && !!${inPop("Start")}`, 5000) && await onHost(() => H.kernels.count() === 0), "Stop in the kernel's dialog ends it on the host, and says so", [H.kernels.count(), await ev(`[${word("hnb-kstate")}, ${word("hnb-kpop")}, ${cell("long")}.className]`)]);
  const focused = await ev(`document.activeElement === ${inPop("Start")}`);
  await key("Escape", "Escape", 27);
  ok("NB-stop-focus", focused && await ev(`document.activeElement.matches(".hnb-kstate") && !${inPop("Start")}`), "Stop from the keyboard keeps focus on Start, then Escape closes details", [focused, await ev("document.activeElement.className")]);
  await act();
  ok("NB-dialog-listed", await seen(`!!document.querySelector(".win")`, 5000) && (await ev(`${books} === 0`)) && !(await seen(`${books} > 0`, 1500)), "…and Activity doesn't list it", await ev(`document.querySelector(".win")?.innerText`));
  await shut();
  const ended = H.kernels.count() === 0;
  if (ended) await run("first");
  ok("NB-dialog-again", ended && await seen(`/made x/.test(${out("first")}) && /idle/.test(${word("hnb-kstate")})`, 60000) && H.kernels.count() === 1, "…and the next run starts another", [H.kernels.count(), await ev(word("hnb-kstate"))]);

  // ---- the browser that had it is gone: still listed, and ended from here
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await send("Page.navigate", { url: "about:blank" });
  await onHost(() => H.kernels.list({ device: "" }).kernels[0]?.open === false, 10000);
  await go(`${origin}/agents/?home&speed=20`);
  await until(`!document.querySelector("#activity-btn")?.hidden`, 10000);
  await act();
  ok("NB-gone-listed", await seen(`${books} === 1 && /run\\.ipynb/.test(${book}.innerText) && /Running on lab box/.test(${book}.innerText)`, 10000), "a kernel no page is with: listed", await ev(`document.querySelector(".win")?.innerText`));
  ok("NB-gone-end", !(await ev(`!!${bookButton("Stop")}`)), "…with no Stop: that would keep its variables, which only a page with it can");
  await press(bookButton("Shut down"));
  ok("NB-gone-stop", await onHost(() => H.kernels.count() === 0) && await seen(`${books} === 0`, 10000), "…and ended from here", H.kernels.count());
  await shut();

  // ---- its chat deleted: it ends
  // (Run pressed before the host has said that it's gone)
  const attach = H.kernels.attach;
  // (the host answers a page that asks for its kernel when the test says so)
  let asks = 0, answer = () => {}, answered = Promise.resolve();
  const wait = () => { asks = 0; answered = new Promise((r) => { answer = r; }); };
  wait();
  H.kernels.attach = async (...a) => { asks++; await answered; try { return attach(...a); } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason, ...e.more }); } };
  await toChat(B_);
  await show();
  await onHost(() => asks > 0);
  await run("after");
  ok("NB-early", H.kernels.count() === 0 && !(await ev(`/ended while/.test(${out("long")})`)), "(Run pressed on another cell before the host has answered)", H.kernels.count());
  answer();
  ok("NB-gone-said", await seen(`/ended while this page was away/.test(${out("long")}) && ${idle("long")}`, 15000), "opened again, the cell that ran there says that its kernel ended", await ev(`[${out("long")}, ${word("hnb-kstate")}]`));
  ok("NB-early-runs", await onHost(() => H.kernels.count() === 1) && await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 60000) && (await ev(`/ended while/.test(${out("long")})`)), "…and the Run goes on in another kernel, with the cell it needs", await ev(`[${cell("after")}?.className, ${out("after")}, ${out("first")}, ${word("hnb-warn")}, ${word("hnb-kstate")}]`));
  // (the same with no cell running there; and one taken back by Stop isn't run)
  const gone = async (k = "first", name) => {
    await sleep(1000);
    await send("Page.navigate", { url: "about:blank" });
    await onHost(() => H.kernels.list({ device: "" }).kernels[0]?.open === false);
    H.kernels.stop({ device: "" }, H.kernels.list({ device: "" }).kernels[0].id, true);
    await onHost(() => H.kernels.count() === 0);
    wait();
    await go(`${origin}/agents/?chat=${B_}&speed=20`);
    if (!(await seen(`!!${nb} && !!${cell(k)}`, 8000))) await show(name);
    await onHost(() => asks > 0);
  };
  await gone();
  await run("after");
  answer();
  ok("NB-early-idle", await onHost(() => H.kernels.count() === 1) && await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 60000), "…also when no cell ran there", await ev(`[${cell("after")}?.className, ${out("after")}, ${word("hnb-kstate")}]`));
  await gone();
  await press(`[...document.querySelectorAll('#artifacts [data-nb="runall"]')].find((b) => b.offsetParent)`);
  answer();
  ok("NB-early-all", await onHost(() => H.kernels.count() === 1) && await seen(`${cell("long")}.classList.contains("running") && ${idle("ticks")} && ${out("ticks")}.trim() === ${JSON.stringify(TICKS)}`, 60000), "…and Run all runs them all", await ev(`[...${nb}.querySelectorAll(".cell")].map((c) => c.className)`));
  await sleep(1000);
  await run("long");
  await until(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 15000);
  await gone();
  await run("after");
  await until(`!${idle("after")}`, 4000);
  await sleep(600); // (a Stop right after Run is a double click)
  await run("after");
  answer();
  await until(idle("after"));
  await sleep(2000);
  ok("NB-early-stop", H.kernels.count() === 0 && (await ev(idle("after"))), "…but not once Stop is pressed on it", [H.kernels.count(), await ev(`[${cell("after")}?.className, ${out("after")}]`)]);
  // (Run all, a cell running and the next one waiting for it there: neither runs in another kernel)
    H.kernels.attach = attach;
  await show("two.ipynb");
  await until(`!!${cell("next")}`);
  await press(`[...document.querySelectorAll('#artifacts [data-nb="runall"]')].find((b) => b.offsetParent)`);
  await onHost(() => H.kernels.count() === 1, 20000);
  await until(`${cell("loop")}.classList.contains("running")`, 60000);
  H.kernels.attach = async (...a) => { asks++; await answered; try { return attach(...a); } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason, ...e.more }); } };
  await gone("next", "two.ipynb");
  answer();
  ok("NB-gone-two", await seen(`/ended while this page was away/.test(${cell("loop")}?.innerText) && ${idle("loop")} && ${idle("next")}`, 15000), "two that ran there, or waited: the first says that the kernel ended", await ev(`[${cell("loop")}?.innerText, ${cell("next")}?.innerText]`));
  await sleep(2000);
  ok("NB-gone-none", H.kernels.count() === 0 && !existsSync(join(home, "proj", "two.txt")), "…and none is run in another kernel", [H.kernels.count(), await ev(`[${cell("loop")}?.className, ${cell("next")}?.className, ${cell("next")}?.innerText]`)]);
  H.kernels.attach = attach;
  await show();
  await run("first");
  ok("NB-another", await onHost(() => H.kernels.count() === 1, 20000), "the next run there starts another", await ev(`[${cell("first")}?.className, ${out("first")}, ${word("hnb-warn")}, ${word("hnb-kstate")}]`));
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  // (its kernel ended there: behind another chat it isn't one that runs. The next run starts another)
  H.kernels.stop({ device: "" }, H.kernels.list({ device: "" }).kernels[0].id, true);
  await onHost(() => H.kernels.count() === 0);
  await sleep(1000);
  await toChat(C);
  await act();
  ok("NB-ended-listed", !(await seen(`${books} > 0`, 2500)), "one whose kernel ended isn't listed", await ev(`document.querySelector(".win")?.innerText`));
  await shut();
  await toChat(B_);
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 3000))) await show();
  await run("first");
  await onHost(() => H.kernels.count() === 1, 20000);
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  await sleep(1000);
  await toChat(C);
  ok("NB-behind", H.kernels.count() === 1, "(it goes on behind another chat)");
  await ev(`(${chats}.find((b) => b.dataset.thread === ${JSON.stringify(B_)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })), true)`);
  await until(`!!document.querySelector(".tmenu")`, 5000);
  await press(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete")`);
  ok("NB-deleted", await onHost(() => H.kernels.count() === 0, 10000), "a chat deleted: the notebook behind it ends", H.kernels.count());

  // ---- the whole way, by the mouse: a long cell run, another chat shown, the page reloaded there, and back
  {
    const click = async (sel) => {
      await until(`!!${sel}`, 10000);
      const [x, y] = await ev(`(() => { ${sel}.scrollIntoView({ block: "nearest" }); const r = ${sel}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    };
    const byMouse = async (id) => { await click(`${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)})`); await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(id)}`, 5000); };
    const W = await newChat("chat W");
    await show("walk.ipynb");
    const tab = `[...document.querySelectorAll("#artifacts .tab-wrap")].find((t) => t.textContent.includes("walk.ipynb"))`;
    // (kept, as a cell run keeps it: only what running says is looked at)
    await ev(`(${tab}.querySelector("[data-tab]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
    await until(`!${tab}.classList.contains("preview")`, 5000);
    const size = () => ev(`(() => { const r = ${tab}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(); })()`);
    const runs = `/running/.test(${tab}?.textContent ?? "")`, first = await size(), sizes = [];
    // (anything asked, in the page or by the browser)
    let askedFor = 0;
    leaves.length = 0;
    // (a cell's result in the file, before the next one is run)
    const fileOut = (k) => JSON.parse(readFileSync(join(home, "proj", "walk.ipynb"), "utf8")).cells.find((c) => [].concat(c.source).join("") === CODE[k]).outputs.map((o) => [].concat(o.text ?? o.ename ?? "").join("")).join("");
    const inFile = async (k, re) => { if (!(await onHost(() => re.test(fileOut(k)), 20000))) throw new Error(`timeout: ${k}'s ${re} in the file, which has ${JSON.stringify(fileOut(k)).slice(0, 200)}`); };
    const free = async (at) => { if (await ev(asked)) askedFor++; sizes.push(`${at} ${await size()}`); };
    await click(`${cell("first")}.querySelector(".runb")`);
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
    await free("ran");
    await inFile("first", /made x/);
    await click(`${cell("walk")}.querySelector(".runb")`);
    await until(`/w5;/.test(${out("walk")}) && ${runs}`, 20000);
    await free("runs");
    await shot("walk-runs");
    await byMouse(C);
    if (await ev(asked)) askedFor++;
    const at = H.kernels.list({ device: "" }).kernels.map((k) => k.id).join();
    await reload();
    const went = (await current()) === C && H.kernels.holding() === 1;
    if (await ev(asked)) askedFor++;
    await byMouse(W);
    await opened();
    const back = await seen(`${cell("walk")}.classList.contains("running") && ${runs}`, 8000);
    if (back) await free("back");
    ok("NB-walk", went && back, "a long cell run, another chat shown and the page reloaded there: it goes on, and back in its chat it's shown running", { went, back, cls: await ev(`${cell("walk")}?.className`) });
    const all = Array.from({ length: 120 }, (_, i) => `w${i};`).join("");
    ok("NB-walk-output", await seen(`${out("walk")}.trim() === ${JSON.stringify(all)} && ${idle("walk")}`, 40000), "…to its end, with all it wrote", await ev(`[${out("walk")}, ${cell("walk")}?.className]`));
    await click(`${cell("after")}.querySelector(".runb")`);
    ok("NB-walk-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 15000) && H.kernels.list({ device: "" }).kernels.map((k) => k.id).join() === at, "…its variables there, in the same kernel", await ev(out("after")));
    await until(`!${runs}`, 5000);
    await free("done");
    // (what's typed meanwhile isn't: asked)
    await inFile("after", /x is 41/);
    await click(`${cell("walk")}.querySelector(".runb")`);
    await until(`/w5;/.test(${out("walk")})`, 20000);
    const typedAsks = await ev(`(async () => {
      const asks = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
      const was = [];
      for (let i = 0; i < 20; i++) { was.push(asks()); await new Promise((r) => setTimeout(r, 40)); }
      const t = ${cell("after")}.querySelector("textarea"), text = t.value;
      const type = (v) => { t.value = v; t.dispatchEvent(new Event("input", { bubbles: true })); };
      type(text + " # typed");
      await new Promise((r) => setTimeout(r));
      const typed = asks();
      type(text);
      return { was: was.some(Boolean), typed };
    })()`);
    ok("NB-walk-typed", !typedAsks.was && typedAsks.typed, "…though it is for text typed that isn't saved yet", typedAsks);
    await click(`${cell("walk")}.querySelector(".runb")`);
    await until(idle("walk"), 15000);
    await shot("walk-done");
    ok("NB-walk-asked", askedFor === 0 && !leaves.length, "…nothing asked on the way", { askedFor, leaves });
    ok("NB-walk-tab", sizes.length === 4 && sizes.every((s) => s.split(" ")[1] === first), "…and its tab has one size and place, its cell running or not", { first, sizes });
    // (loaded again as a cell runs: what it wrote so far is saved as the page goes, and that lands only once the new page
    //  has read the file, while the cell runs or after it. It's nobody else's change)
    const question = `!![...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`;
    const walk = () => JSON.parse(readFileSync(join(home, "proj", "walk.ipynb"), "utf8")), wrote = () => walk().cells.find((c) => [].concat(c.source).join("") === CODE.walk).outputs.map((o) => [].concat(o.text).join("")).join("").trim();
    for (const after of [false, true]) {
      // (what the file has of it first is another result: the one of a run stopped early)
      await click(`${cell("walk")}.querySelector(".runb")`);
      await until(`/w5;/.test(${out("walk")}) && ${runs}`, 20000);
      await click(`${cell("walk")}.querySelector(".runb")`);
      await until(`/KeyboardInterrupt/.test(${out("walk")}) && ${idle("walk")} && ${idle("after")}`, 20000);
      await inFile("walk", /KeyboardInterrupt/);
      const from = wrote(), call = VerbTable.prototype.call, held = [];
      await click(`${cell("walk")}.querySelector(".runb")`);
      await until(`/w20;/.test(${out("walk")}) && !/w90;|Interrupt/.test(${out("walk")}) && ${runs}`, 20000);
      VerbTable.prototype.call = async function (name, ...a) { if (name === "fs.write") await new Promise((go) => held.push(go)); return call.call(this, name, ...a); };
      await reload();
      const own = await onHost(() => held.length > 0, 5000);
      if (!(await seen(`!!${nb} && !!${cell("walk")}`, 5000))) await show("walk.ipynb");
      await until(`${cell("walk")}.classList.contains("running") && ${runs}`, 10000);
      const ended = () => seen(`${out("walk")}.trim() === ${JSON.stringify(all)} && ${idle("walk")}`, 30000);
      if (after) await ended();
      // (the page before's lands, then whatever this one has to write)
      held.shift()?.();
      const landed = await onHost(() => wrote() !== from, 5000) && wrote();
      await sleep(300);
      VerbTable.prototype.call = call;
      for (const go of held.splice(0)) go();
      const ends = await ended(), whole = await onHost(() => wrote() === all, 10000);
      ok(after ? "NB-own-late" : "NB-own-write", own && landed && landed !== all && ends && whole && !(await ev(question)), after ? "…nor when it lands after the cell has ended" : "a page loaded again while its last save is on its way: that save isn't taken for another's change, nothing is asked, and the cell's whole output is in the file", { own, landed: landed && landed.length, ends, whole, asked: await ev(question), file: wrote().slice(-20), says: await ev(word("hnb-saved")) });
      await run("after");
      await until(`${idle("after")} && ${idle("walk")}`, 20000);
    }
    // (left as a cell has just ended, its result not in the file yet: nothing is asked for that, only for what's typed; and
    //  the result is there once the page is back)
    {
      CODE.quiet = `print("quiet", 6 * 7)`;
      writeFileSync(join(home, "proj", "quiet.ipynb"), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "quiet", metadata: {}, source: CODE.quiet, execution_count: null, outputs: [] }] }));
      const has = () => /quiet 42/.test(readFileSync(join(home, "proj", "quiet.ipynb"), "utf8"));
      await until(`!!${row("quiet.ipynb")}`, 15000);
      await press(row("quiet.ipynb"));
      await until(`!!${nb} && !!${cell("quiet")}`, 20000);
      const call = VerbTable.prototype.call, held = [];
      VerbTable.prototype.call = async function (name, ...a) { if (name === "fs.write") await new Promise((go) => held.push(go)); return call.call(this, name, ...a); };
      leaves.length = 0;
      await run("quiet");
      await until(`/quiet 42/.test(${out("quiet")}) && ${idle("quiet")}`, 60000);
      const asksNow = () => ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`);
      const typed = async (v) => { await ev(`(() => { const t = document.__quiet ??= ${cell("quiet")}.querySelector("textarea"); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`); await sleep(50); return asksNow(); };
      const result = await asksNow(), words = await typed(CODE.quiet + " # typed"), again = await typed(CODE.quiet);
      ok("NB-quiet", !has() && !result && words && !again, "a result not in the file yet: leaving isn't asked about, only with something typed", { has: has(), result, words, again });
      await reload();
      VerbTable.prototype.call = call;
      for (const go of held.splice(0)) go();
      ok("NB-quiet-kept", !leaves.length && (await onHost(has, 10000)) && (await seen(`!!${nb} && /quiet 42/.test(${out("quiet")})`, 15000)), "…left like that: nothing asked, and the result is in the file and on the page that's back", { leaves, has: has(), out: await ev(out("quiet")).catch(String) });
      await press(row("walk.ipynb"));
      await opened();
    }
    // (another program adds a cell while what's typed here isn't saved: both are kept, nothing asked)
    await inFile("after", /x is 41/);
    await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.value += " # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    { const j = walk(); j.cells.push({ cell_type: "code", id: "added", metadata: {}, source: ["added = 1"], execution_count: null, outputs: [] }); writeFileSync(join(home, "proj", "walk.ipynb"), JSON.stringify(j, null, 1)); }
    const texts = () => walk().cells.map((c) => [].concat(c.source).join(""));
    ok("NB-both", await onHost(() => texts().includes("added = 1") && texts().includes(`${CODE.after} # mine`), 10000) && await seen(`[...${nb}.querySelectorAll(".cell textarea")].map((t) => t.value).filter((t) => t === "added = 1" || / # mine$/.test(t)).length === 2 && !(${question})`, 5000), "a cell added in the file while something typed here isn't saved: both there, nothing asked", [texts(), await ev(question)]);
    // (…or moves a cell and runs another: its order and its result stay, with what's typed here; the same cell changed there
    //  too: asked, and the file is left as it is)
    const type = (t) => ev(`(() => { const t = [...${nb}.querySelectorAll(".cell textarea")].find((x) => / # mine/.test(x.value)); t.focus(); t.value += ${JSON.stringify(t)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    const change = (f) => { const j = walk(); f(j.cells); const text = JSON.stringify(j, null, 1); writeFileSync(join(home, "proj", "walk.ipynb"), text); return text; };
    const said = (k) => walk().cells.find((c) => [].concat(c.source).join("") === CODE[k])?.outputs.map((o) => [].concat(o.text).join("")).join("").trim();
    await sleep(1500);
    await type(" 2");
    change((l) => { l.unshift(l.splice(l.findIndex((c) => c.id === "added"), 1)[0]); Object.assign(l.find((c) => c.id === "first"), { execution_count: 77, outputs: [{ output_type: "stream", name: "stdout", text: ["made x again\n"] }] }); });
    ok("NB-both-moved", await onHost(() => texts().includes(`${CODE.after} # mine 2`), 10000) && texts()[0] === "added = 1" && said("first") === "made x again" && await seen(`${nb}.querySelector(".cell textarea").value === "added = 1" && ${out("first")}.trim() === "made x again" && !(${question})`, 5000), "a cell moved and another run in the file while something typed here isn't saved: the new order and result stay, with what's typed, nothing asked", [texts(), said("first"), await ev(`[${out("first")}, ${question}]`)]);
    await sleep(1500);
    await type(" 3");
    const theirs = change((l) => Object.assign(l.find((c) => c.id === "after"), { execution_count: 78, outputs: [{ output_type: "stream", name: "stdout", text: ["x is theirs\n"] }] }));
    const wasAsked = await seen(question, 10000);
    await sleep(1500);
    ok("NB-both-asks", wasAsked && readFileSync(join(home, "proj", "walk.ipynb"), "utf8") === theirs, "the cell typed in here run in the file meanwhile: asked, and the file is left as it is", [wasAsked, texts()]);
    await click(`[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`);
    await until(`!(${question}) && [...${nb}.querySelectorAll(".cell .out")].some((o) => /x is theirs/.test(o.innerText))`, 10000);
    // (two cells changed, one here and one in another tab, and each side run whole: the outputs are of two interpreters,
    //  also where one side's are as they were. The file says of a cell that was edited whether it was run since)
    {
      Object.assign(CODE, { p1: "p = 0", q1: "q = 1", pq: "print(p * q)", p2: "p = 2", q5: "q = 5" });
      const at = join(home, "proj", "twice.ipynb"), book = () => JSON.parse(readFileSync(at, "utf8")), its = (id) => book().cells.find((c) => c.id === id);
      writeFileSync(at, JSON.stringify({ ...JSON.parse(notebook), cells: ["p1", "q1", "pq"].map((id) => ({ cell_type: "code", id, metadata: {}, source: CODE[id], execution_count: null, outputs: [] })) }));
      const all = () => press(`[...document.querySelectorAll('#artifacts [data-nb="runall"]')].find((b) => b.offsetParent)`);
      const edit = (from, to) => ev(`(() => { const t = ${cell(from)}.querySelector("textarea"); t.focus(); t.value = ${JSON.stringify(CODE[to])}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      const text = (id) => [].concat(its(id).source).join(""), prints = () => its("pq").outputs.map((o) => [].concat(o.text).join("")).join("").trim(), time = (id) => its(id).metadata.sagebrush?.ms;
      await until(`!!${row("twice.ipynb")}`, 15000);
      await press(row("twice.ipynb"));
      await until(`!!${nb} && !!${cell("pq")}`, 20000);
      await all();
      const first = await onHost(() => prints() === "0" && ["p1", "q1", "pq"].every((id) => time(id) !== undefined), 60000);
      await sleep(1500);
      await edit("q1", "q5");
      const only = await onHost(() => text("q1") === CODE.q5) && time("q1") === undefined && time("p1") !== undefined;
      await sleep(1500);
      await all();
      ok("NB-ran-or-not", first && only && await onHost(() => time("q1") !== undefined, 20000), "a cell edited and not run yet has no time in the file, and has one once it's run", { first, only, cells: book().cells.map((c) => [c.source, c.metadata]) });
      await until(`${idle("pq")} && ${idle("q5")}`, 20000);
      await sleep(1500);
      const was = readFileSync(at, "utf8"), call = VerbTable.prototype.call, held = [];
      VerbTable.prototype.call = async function (name, ...a) { if (name === "fs.write") await new Promise((go) => held.push(go)); return call.call(this, name, ...a); };
      await edit("p1", "p2");
      await all();
      await until(`${out("pq")}.trim() === "10" && ${idle("pq")}`, 20000);
      // (the other tab's: q = 1 there, run whole: it prints 0, as before)
      const other = was.replace(CODE.q5, CODE.q1);
      writeFileSync(at, other);
      VerbTable.prototype.call = call;
      for (const go of held.splice(0)) go();
      const asked2 = await seen(question, 10000);
      await sleep(1500);
      ok("NB-two-runs", other !== was && asked2 && readFileSync(at, "utf8") === other, "p changed here and q in the file, each side run whole, the output there as it was: asked, and the file is left as it is", { asked2, cells: book().cells.map((c) => [c.source, c.outputs, c.metadata]) });
      await click(`[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`);
      await until(`!(${question}) && !!${cell("p1")} && !!${cell("q1")}`, 10000);
    }
  }
  // ---- the file changed by another program while a Run waits, or goes on with no page
  {
    const wrote = (n) => { try { return readFileSync(join(home, "proj", `${n}.txt`), "utf8").trim(); } catch { return ""; } };
    const says = (k) => ev(`(${cell(k)}?.innerText ?? "")`), stale = (k) => `${cell(k)}?.classList.contains("stale")`;
    const kernels = () => H.kernels.list({ device: "" }).kernels.filter((k) => /late/.test(k.path));
    const take = `[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`;
    // (what this page wrote last may be asked about, the file being another by then: the file's is taken)
    const openLate = async (k) => { if (await seen(`!!${take} || (!!${nb} && !!${cell(k)})`, 8000) && (await ev(`!!${take}`))) await press(take); if (!(await seen(`!!${nb} && !!${cell(k)}`, 8000))) { await until(`!!${row("proj")}`, 15000); if (!(await ev(`!!${row("late.ipynb")}`))) await press(row("proj")); await until(`!!${row("late.ipynb")}`, 10000); await press(row("late.ipynb")); await until(`!!${nb} && !!${cell(k)}`, 20000); } };
    const here = await newChat("chat L");
    // (left once what ended is in the file: what isn't is kept, and shown again over the file as it's changed below)
    const away = async () => { await sleep(1000); await seen(`!Object.keys(localStorage).some((k) => /file-kept.*late\\.ipynb/.test(k))`, 15000); await send("Page.navigate", { url: "about:blank" }); await onHost(() => kernels()[0]?.open === false); };
    const again = async (k) => { await go(`${origin}/agents/?chat=${here}&speed=20`); await openLate(k); };
    const saved = `window.__saved === true || /Saved in /.test(document.querySelector("#artifacts").innerText)`;
    const unsaid = () => ev(`!(window.__saved = false)`);
    const written = async (k) => { await until(`!!${take} || !!${cell(k)}`, 15000); if (await ev(`!!${take}`)) await press(take); await until(`!!${cell(k)}`, 15000); };
    await openLate("l1");
    await run("l2");
    ok("NB-late-first", await onHost(() => wrote("made") === "1" && wrote("used") === "1", 60000) && await seen(idle("l2")), "(a cell run, with the one it needs)", [wrote("made"), wrote("used")]);
    // Run pressed before the host has said that the kernel is gone; the cell it needs is changed there before it has
    H.kernels.attach = async (...a) => { asks++; await answered; try { return attach(...a); } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason, ...e.more }); } };
    for (const all of [false, true]) {
      // (changed once the page has saved what it has, and taken by the page: text that isn't saved is kept, and shown again)
      if (all) { await until(saved, 15000); await unsaid(); late("l1", "l2", "l3"); await sleep(500); await written("l1"); await until(saved, 15000); }
      await away();
      for (const k of kernels()) H.kernels.stop({ device: "" }, k.id, true);
      await onHost(() => kernels().length === 0);
      wait();
      await again("l1");
      await onHost(() => asks > 0);
      if (all) await press(`[...document.querySelectorAll('#artifacts [data-nb="runall"]')].find((b) => b.offsetParent)`); else await run("l2");
      late("l1theirs", "l2", "l3");
      await written("l1theirs");
      answer();
      const told = await seen(`/not run: a cell it needs changed in the file after you pressed Run/.test(${cell("l2")}?.innerText)`, 20000);
      ok(all ? "NB-late-all" : "NB-late-one", told && /not run: changed in the file after you pressed Run/.test(await says("l1theirs")) && (!all || await onHost(() => wrote("other") === "3", 40000)) && wrote("made") === "1" && wrote("used") === "1", all ? "Run all too: only the cells that weren't changed, and don't need one that was, run" : "Run pressed before the host has said that the kernel is gone, and the cell it needs changed in the file meanwhile: neither runs in the new one, and that's said", { told, made: wrote("made"), used: wrote("used"), other: wrote("other"), l1: await says("l1theirs"), l2: await says("l2") });
      if (all) {
        await until(idle("l3"), 20000);
        await run("l2");
        ok("NB-late-again", await onHost(() => wrote("made") === "1 7" && wrote("used") === "1 1", 40000), "…till Run is pressed again", [wrote("made"), wrote("used")]);
      } else if (!kernels().length) { await unsaid(); await run("l3"); await onHost(() => wrote("other") === "3", 40000); rmSync(join(home, "proj", "other.txt"), { force: true }); }
      await until(`${idle("l2")} && ${idle("l3")}`, 20000);
    }
    H.kernels.attach = attach;
    // a cell that runs on with no page: the cell that made what it changes isn't run again; what depends on it runs after
    // it if the notebook is as it was at the press
    const go2 = join(home, "proj", "go");
    late("l1theirs", "l4", "l2");
    await written("l4");
    for (const [id, change] of [["NB-on", null], ["NB-on-reader", ["l1theirs", "l4", "l2theirs"]], ["NB-on-text", ["l1theirs", "l4theirs", "l2theirs"]]]) {
      rmSync(go2, { force: true });
      await run("l4");
      await until(`/on/.test(${out("l4")}) && !/over/.test(${out("l4")})`, 40000);
      const made = wrote("made"), used = wrote("used");
      await away();
      if (change) late(...change);
      const l4 = change?.[1] ?? "l4", l2 = change?.[2] ?? "l2";
      await again(l4);
      const on = await seen(`${cell(l4)}?.classList.contains("running")`, 15000);
      writeFileSync(go2, "");
      const over = await seen(`/on\\s+over/.test(${out(l4)}) && ${idle(l4)}`, 20000);
      await sleep(1500);
      const more = wrote("used").slice(used.length).trim();
      const counted = await ev(`[...document.querySelectorAll('#artifacts [data-nb="runstale"]')].find((b) => b.offsetParent)?.textContent ?? ""`);
      ok(id, on && over && wrote("made") === made && (change ? !more && (await ev(stale(l2))) : /^\d+$/.test(more)) && (await ev(stale(l4))) === (id === "NB-on-text") && (!change || /^Run \d stale/.test(counted)),
        { "NB-on": "the page left and back while a cell runs: it goes on, the cell whose list it changes isn't run again, and what depends on it runs after it", "NB-on-reader": "…a cell that depends on it changed in the file meanwhile isn't run", "NB-on-text": "…and one whose own text was changed ends, all it wrote there, and is shown as not up to date" }[id],
        { on, over, counted, made: [made, wrote("made")], used: [used, wrote("used")], l4: await ev(`[${cell(l4)}?.className, ${out(l4)}]`), l2: await ev(`${cell(l2)}?.className`) });
    }
    // A single cell with its source cleared on disk still owns the output of its earlier run.
    late("e1");
    await written("e1");
    rmSync(go2, { force: true });
    await run("e1");
    await until(`/1/.test(${out("e1")}) && ${cell("e1")}.classList.contains("running")`, 40000);
    await away();
    late("e1empty");
    const send0 = H.kernels.send, executions = [];
    H.kernels.send = (page, id, m, seq) => {
      if (m.code !== undefined) executions.push(m.code);
      return send0.call(H.kernels, page, id, m, seq);
    };
    await again("e1empty");
    const back = await seen(`${cell("e1empty")}?.classList.contains("running")`, 15000);
    writeFileSync(go2, "");
    const recovered = await seen(`/1\\s+over/.test(${out("e1empty")}) && ${idle("e1empty")} && ${stale("e1empty")}`, 20000);
    H.kernels.send = send0;
    ok("NB-on-empty", back && recovered && !executions.length, "a cell cleared while away keeps the earlier run's output, stale, with no new execution", { back, executions, out: await ev(out("e1empty")) });
    // a page so slow that its cells come back long after its kernel has: the one that runs is never sent again, whatever
    // the file says by then; Stop before that stops it, and only it
    const was = kernels()[0].id, slowly = async (k) => { wait(); H.kernels.attach = (...a) => { asks++; return attach(...a); }; await again(k); await onHost(() => asks > 0, 20000); H.kernels.attach = attach; await sleep(3500); };
    late("s1", "s2");
    await written("s1");
    for (const stop of [false, true]) {
      rmSync(go2, { force: true });
      const before = wrote("s");
      await until(idle("s1"), 20000);
      await run("s1");
      await until(`/s on/.test(${out("s1")}) && !/s over/.test(${out("s1")})`, 40000);
      const ran = wrote("s");
      await ev(`(sessionStorage.setItem("slow-analyzer", "1"), true)`);
      await away();
      late(stop ? "s1" : "s1theirs", "s2");
      await slowly(stop ? "s1" : "s1theirs");
      const k = stop ? "s1" : "s1theirs";
      if (stop) {
        // (Activity knows that it runs)
        await act();
        const row = `[...document.querySelectorAll(".act-notebooks .act-run")].find((r) => /late\\.ipynb/.test(r.innerText))`, button = `[...(${row}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Stop")`;
        await until(`/Running on lab box/.test(${row}?.innerText) && !!${button}`, 10000);
        await press(button);
        await onHost(() => !kernels()[0]?.running);
        await shut();
        await sleep(2500); // (a cell that doesn't stop within two seconds is ended with its kernel)
      } else writeFileSync(go2, "");
      const early = [await ev(`${cell(k)}?.className`), kernels().length];
      await ev(`__analyze()`);
      const end = await seen(`${stop ? `/KeyboardInterrupt/` : `/s on\\s+s over/`}.test(${out(k)}) && ${idle(k)}`, 20000);
      await sleep(1000);
      ok(stop ? "NB-slow-stop" : "NB-slow", end && wrote("s") === ran && ran === `${before} 1`.trim() && kernels().length === 1 && kernels()[0].id === was, stop ? "…Stop before then stops it, its kernel and variables stay" : "a slow page takes a running cell back long after its kernel: it isn't run again, nor is what the file says now", { early, s: [before, ran, wrote("s")], out: await ev(`[${cell(k)}?.className, ${out(k)}]`), kernels: [kernels(), was] });
      late("s1", "s2");
      await written("s1");
    }
    // …and one that goes on all the same is ended with its kernel, two seconds after the host's answer, its cell back or not
    {
      rmSync(go2, { force: true });
      late("s1never", "s2");
      await written("s1never");
      await until(idle("s1never"), 20000);
      await run("s1never");
      await until(`/s on/.test(${out("s1never")})`, 40000);
      const id = kernels()[0].id, ran = wrote("s");
      await ev(`(sessionStorage.setItem("slow-analyzer", "1"), true)`);
      await away();
      late("s1never", "s2");
      await slowly("s1never");
      await act();
      const row = `[...document.querySelectorAll(".act-notebooks .act-run")].find((r) => /late\\.ipynb/.test(r.innerText))`, button = `[...(${row}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Stop")`;
      await until(`/Running on lab box/.test(${row}?.innerText) && !!${button}`, 10000);
      const t0 = Date.now();
      await press(button);
      const ended = await onHost(() => !kernels().some((x) => x.id === id), 10000), ms = Date.now() - t0;
      ok("NB-slow-never", ended && ms >= 1900 && wrote("s") === ran, "Stop in Activity on a run that catches it and goes on, its cell not there yet: ended with its kernel, two seconds later", { ms, kernels: [kernels(), id], s: [ran, wrote("s")] });
      await shut();
      await ev(`__analyze()`);
      await until(idle("s1never"), 20000);
      late("s1", "s2");
      await written("s1");
    }
    // a Run the host never got, the page gone with it: said, and the next one runs
    const deliver = H.kernels.send;
    let lost = 0;
    H.kernels.send = () => { lost++; return new Promise(() => {}); };
    await run("s2");
    await onHost(() => lost > 0);
    await send("Page.navigate", { url: "about:blank" });
    await onHost(() => kernels()[0]?.open === false);
    H.kernels.send = deliver;
    const same = kernels()[0]?.id;
    await again("s2");
    ok("NB-never", await seen(`/Not run: it never reached lab box/.test(${cell("s2")}?.innerText) && ${idle("s2")}`, 20000), "a Run that never reached the host, the page loaded again: said, and its cell doesn't wait", await ev(`[${cell("s2")}?.className, ${cell("s2")}?.innerText]`));
    await run("s2");
    ok("NB-never-again", await seen(`${out("s2")}.trim() === "s2 ran" && ${idle("s2")}`, 20000) && kernels()[0]?.id === same, "…and runs when Run is pressed again", await ev(out("s2")));
  }
  // ---- the page reloaded while a cell runs, its chat left, and other notebooks run and left: what's closed to make room
  //      is one that waits, never the one that runs, though it was left first
  {
    for (const k of H.kernels.list({ device: "" }).kernels) H.kernels.stop({ device: "" }, k.id, true);
    await onHost(() => H.kernels.count() === 0);
    const on = () => H.kernels.list({ device: "" }).kernels.map((k) => k.path.split("/").pop()).sort().join(" ");
    const R = await newChat("chat R");
    await show();
    await run("first");
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
    await run("long");
    await until(`${cell("long")}.classList.contains("running")`, 20000);
    await sleep(1000);
    await reload();
    if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
    await until(`${cell("long")}.classList.contains("running")`, 15000);
    for (const m of MORE) {
      await newChat(`chat ${m}`);
      await until(`!!${row(`${m}.ipynb`)}`, 10000);
      await press(row(`${m}.ipynb`));
      await until(`!!${nb} && !!${cell(m)}`, 20000);
      await run(m);
      await until(`${out(m)}.trim() === "${m} ran" && ${idle(m)}`, 60000);
      await sleep(1500);
    }
    const all = on();
    await newChat("chat S");
    ok("NB-room", all === "m1.ipynb m2.ipynb m3.ipynb run.ipynb" && await onHost(() => on() === "m2.ipynb m3.ipynb run.ipynb") && H.kernels.list({ device: "" }).kernels.find((k) => k.path.endsWith("run.ipynb")).running, "reloaded while a cell runs, and three other notebooks run and left after it: one that waits is closed to make room, not the one that runs", [all, on()]);
    await toChat(R);
    await until(`!!${nb} && ${cell("long")}.classList.contains("running")`, 10000);
    await run("long");
    await until(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 15000);
    await run("after");
    ok("NB-room-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 15000), "…and its variables are there", await ev(out("after")));
  }
  // ---- renamed, or its folder, while a cell runs: the same notebook and kernel, under its new name
  {
    const tab = `(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`, cellsIn = (p) => JSON.parse(readFileSync(p, "utf8")).cells;
    const source = (id, p) => { const s = cellsIn(p).find((c) => c.id === id).source; return Array.isArray(s) ? s.join("") : s; };
    const saved = (id, p) => cellsIn(p).find((c) => c.id === id).outputs.map((o) => [o.text ?? []].flat().join("")).join("").trim();
    const only = () => H.kernels.list({ device: "" }).kernels;
    for (const k of only()) H.kernels.stop({ device: "" }, k.id, true);
    await onHost(() => H.kernels.count() === 0);
    await toChat(A);
    await show();
    await run("first");
    await onHost(() => H.kernels.count() === 1, 20000);
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
    const was = only()[0].id;
    await ev(`(${nb}.__same = true)`);
    await run("ticks");
    await until(`/t2;/.test(${out("ticks")})`, 20000);
    await ev(`(() => { const t = ${cell("long")}.querySelector("textarea"); t.focus(); t.value += "  # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    // (the host has renamed it, and its answer comes late, the cell ending meanwhile: what the pane says all that time)
    const loc = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${JSON.stringify(LOC)})`;
    await ev(`(() => {
      const l = (window.__loc = ${loc}), to = (window.__rename = l.rename).bind(l);
      l.rename = async (...a) => { const r = await to(...a); window.__renamed = true; await new Promise((f) => setTimeout(f, 6000)); window.__told = true; return r; };
      window.__said = new Set(); window.__look = setInterval(() => __said.add([${word("hnb-saved")}, ...[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .file-bar, #artifacts .pane-bar")].map((e) => e.innerText)].join(" | ")), 50);
      return true;
    })()`);
    await rename(row("run.ipynb"), "kept.ipynb");
    const kept = join(home, "proj", "kept.ipynb");
    await until("window.__told === true", 15000);
    ok("NB-rename-late", !(await ev(`[...__said].some((t) => /not saved|deleted|moved elsewhere|changed/i.test(t))`)) && !existsSync(file), "the answer to a rename comes late, the cell ending meanwhile: nothing is written to the old name, or said to be lost", [await ev("[...__said]"), existsSync(file)]);
    await ev(`(clearInterval(__look), __loc.rename = __rename, true)`);
    ok("NB-rename", await seen(`/kept\\.ipynb/.test(${tab}) && ${nb}?.__same === true`) && !(await ev(asked)) && only().length === 1 && only()[0].id === was && only()[0].path === kept, "renamed while a cell runs: the same notebook and kernel, its tab under the new name", [await ev(tab), only(), was]);
    ok("NB-rename-runs", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "…the cell runs on, all its output there", await ev(`[${out("ticks")}, ${cell("ticks")}?.className]`));
    ok("NB-rename-saved", await onHost(() => saved("ticks", kept) === TICKS && /# mine$/.test(source("long", kept))) && !existsSync(file), "…saved to the file under its new name, with what was typed", [existsSync(kept) && [saved("ticks", kept), source("long", kept)], existsSync(file), await ev(`[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .file-bar")].map((e) => e.innerText)`)]);
    await shot("renamed");
    // (its TimeTravel: how many versions, and the first one's cells)
    const tt = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, ttInfo = `(${tt}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`;
    const versions = async () => {
      await press(`document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="timetravel"]')`).catch(() => ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`));
      await until(`/^Version \\d+ of \\d+/.test(${ttInfo})`, 10000);
      const n = +(await ev(ttInfo)).match(/of (\d+)/)[1];
      await ev(`(() => { const s = ${tt}.querySelector("input[type=range]"); s.value = "0"; s.oninput(); return true; })()`);
      await until(`/^Version 1 of/.test(${ttInfo}) && ${tt}.querySelectorAll("textarea").length > 0`, 10000);
      const first = await ev(`[...${tt}.querySelectorAll("textarea")].map((t) => t.value)`);
      await press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);
      return { n, asItWas: first.includes(CODE.long) && !first.some((t) => /# mine/.test(t)) };
    };
    const v1 = await versions();
    ok("NB-rename-versions", v1.n > 1 && v1.asItWas, "…TimeTravel has its versions from before it was renamed", v1);
    // (what's typed and not saved, kept in this browser for after the page is closed)
    const keptAs = `Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).map((k) => JSON.parse(k.slice(k.indexOf(":") + 1))[1].split("/").pop() + (/# mine too/.test(localStorage.getItem(k)) ? "" : " (without it)")).join()`;
    await ev(`(() => { const l = __loc, to = l.writeIfUnchanged; l.writeIfUnchanged = async (...a) => { await new Promise((f) => (window.__write = f)); l.writeIfUnchanged = to; return to.apply(l, a); }; const t = [...${nb}.querySelectorAll(".cell textarea")].find((x) => /# mine$/.test(x.value)); t.focus(); t.value += " too"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    ok("NB-rename-kept", await seen(`${keptAs} === "kept.ipynb" && !!window.__write`), "what's typed then and not saved yet is kept in this browser under the new name", await ev(keptAs));
    await ev(`(window.__write?.(), true)`);
    ok("NB-rename-kept-saved", await onHost(() => /# mine too$/.test(source("long", kept))) && await seen(`${keptAs} === ""`), "…and once it's saved, not kept any more", [source("long", kept), await ev(keptAs)]);
    await run("after");
    ok("NB-rename-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`), "…its variables there", await ev(out("after")));
    await rename(row("proj"), "proj2");
    const moved = join(home, "proj2", "kept.ipynb");
    ok("NB-rename-folder", await onHost(() => only()[0]?.path === moved) && only()[0].id === was && await seen(`${nb}?.__same === true && / proj2|\\/proj2/.test(document.querySelector("#artifacts .pane-host:not([hidden]) .place-where")?.textContent ?? "")`), "its folder renamed: the same again, and where it is now is said", [only(), await ev(`document.querySelector("#artifacts .pane-host:not([hidden])")?.innerText.slice(0, 200)`)]);
    await act();
    ok("NB-rename-activity", await seen(`${books} === 1 && /kept\\.ipynb/.test(${book}.innerText)`), "Activity lists it by its new name", await ev(`document.querySelector(".win")?.innerText`));
    await shut();
    await sleep(1000);
    await reload();
    await opened();
    await run("after");
    ok("NB-rename-reload", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 15000) && only().length === 1 && only()[0].id === was, "the page reloaded then: its kernel and variables are taken back", [only(), was, await ev(out("after"))]);
    // (a rename that's refused: as it was, and what's typed as it's asked is saved)
    await until(`!!${row("proj2")}`, 15000);
    if (!(await ev(`!!${row("kept.ipynb")}`))) await press(row("proj2"));
    await until(`!!${row("kept.ipynb")}`, 10000);
    await ev(`((window.__loc = ${loc}).rename = async () => { window.__refused = true; await new Promise((r) => setTimeout(r, 300)); throw new Error("refused"); }, true)`);
    await rename(row("kept.ipynb"), "no.ipynb");
    await until(`window.__refused === true`, 5000);
    await sleep(600);
    await key("Escape", "Escape", 27);
    await ev(`(delete window.__loc.rename, true)`);
    await ev(`(() => { const t = [...${nb}.querySelectorAll(".cell textarea")].find((x) => /# mine too$/.test(x.value)); t.focus(); t.value += "  # two"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    ok("NB-rename-refused", await onHost(() => /# two$/.test(source("long", moved))) && only()[0]?.id === was, "a rename that's refused: the notebook goes on as it was, and is saved", existsSync(moved) && source("long", moved));
    // (one that no page shows, its folder renamed: opened again, it has its kernel)
    await toChat(C);
    await reload();
    await rename(row("proj2"), "proj");
    await onHost(() => only()[0]?.path === kept);
    await toChat(A);
    await opened();
    await run("after");
    ok("NB-rename-unseen", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 15000) && only().length === 1 && only()[0].id === was, "one that no page shows, its folder renamed: opened again, its kernel and variables are there", [only(), was, await ev(out("after"))]);
    const v2 = await versions();
    ok("NB-rename-unseen-versions", v2.n >= v1.n && v2.asItWas, "…and its versions in TimeTravel", [v1, v2]);
    // (opened again, and its TimeTravel looked at before what is kept of the file here has been read: another page has that)
    await toChat(C);
    await reload();
    const readName = JSON.stringify(`sagebrush-history-read:of::place:${LOC}:/proj/kept.ipynb`);
    await ev(`new Promise((held) => { void navigator.locks.request(${readName}, () => { held(true); return new Promise((f) => (window.__read = f)); }); })`);
    await until(`!!${chats}.find((b) => b.dataset.thread === ${JSON.stringify(A)})`);
    await toChat(A);
    await opened();
    const reads = await seen(`navigator.locks.query().then((l) => l.pending.some((x) => x.name === ${readName}))`);
    await press(`document.querySelector('[data-nb="timetravel"]')`);
    await until(`/^Version \\d+ of \\d+/.test(${ttInfo})`, 10000);
    await ev(`(() => { const s = ${tt}.querySelector("input[type=range]"); s.value = "0"; s.oninput(); return true; })()`);
    const chosen = `/^Version 1 of/.test(${ttInfo}) && [...${tt}.querySelectorAll("textarea")].some((t) => t.value === ${JSON.stringify(CODE.long)})`;
    const before = await ev(chosen);
    await ev(`(window.__read(), navigator.locks.request(${readName}, () => true))`);
    ok("NB-versions-stay", reads && before && !(await seen(`!(${chosen})`, 2000)), "TimeTravel opened while the notebook's history is still being read: the version chosen stays shown", [reads, before, await ev(ttInfo)]);
    await press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);

    // ---- behind another file of a host's new chat as that chat is made there: renamed after, it goes with its name
    const book2 = join(home, "proj", "sent.ipynb"), book3 = join(home, "proj", "m1.ipynb");
    writeFileSync(join(home, "proj", "beside.txt"), "beside it");
    await until(`!!${row("beside.txt")}`, 15000);
    await press(row("beside.txt"));
    await until(`/beside it/.test(document.querySelector("#artifacts .pane-host:not([hidden])")?.innerText ?? "")`, 10000);
    await press(`document.querySelector("#send")`);
    const madeIt = await seen(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(A)}`, 20000);
    await rename(row("kept.ipynb"), "sent.ipynb");
    await onHost(() => only()[0]?.path === book2);
    await sleep(500);
    await press(`[...document.querySelectorAll("#artifacts .tab")].find((t) => /sent\\.ipynb/.test(t.textContent))`);
    await opened();
    await run("after");
    const free = await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")} && !${nb}.closest("[inert]")`, 15000);
    await ev(`(() => { const t = ${cell("first")}.querySelector("textarea"); t.focus(); t.value += "  # sent"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    ok("NB-rename-made", madeIt && free && await onHost(() => /# sent$/.test(source("first", book2))) && !existsSync(kept) && only().length === 1 && only()[0].id === was, "renamed behind another file, once its new chat was made on the host: the same notebook, and saved under its new name", [madeIt, free, only(), existsSync(book2) && source("first", book2)]);

    // ---- renamed to the name of a file whose tab was closed in this chat, and that's gone since: it goes there
    await press(row("m1.ipynb"));
    await until(`!!${nb} && !!${cell("m1")}`, 20000);
    await press(`document.querySelector("#artifacts .tab-wrap.on [data-close]")`);
    await until(`![...document.querySelectorAll("#artifacts .tab")].some((t) => /m1\\.ipynb/.test(t.textContent))`, 10000);
    rmSync(book3);
    await until(`!${row("m1.ipynb")}`, 20000);
    await press(`[...document.querySelectorAll("#artifacts .tab")].find((t) => /sent\\.ipynb/.test(t.textContent))`);
    await until(`!!${nb} && !!${cell("after")}`, 10000);
    await rename(row("sent.ipynb"), "m1.ipynb");
    await onHost(() => only()[0]?.path === book3);
    await seen(`/m1\\.ipynb/.test(${tab})`);
    await run("ticks");
    ok("NB-rename-closed-tab", await onHost(() => saved("ticks", book3) === TICKS, 20000) && !existsSync(book2) && await ev(`[...document.querySelectorAll("#artifacts .tab")].filter((t) => /m1\\.ipynb/.test(t.textContent)).length === 1 && !${nb}.closest("[inert]")`) && only().length === 1 && only()[0].id === was, "renamed to the name of a file whose tab was closed: its own tab goes on, and what it writes is in the file", [only(), existsSync(book3) && saved("ticks", book3), await ev(`document.querySelector("#artifacts")?.innerText.slice(0, 200)`)]);

    // ---- named as another kind of file, or moved to another place, while a cell runs that ends before the answer: the page
    //      goes on, the file as it was saved last is there, and its kernel has ended
    // (a page that hangs never answers)
    const answers = () => Promise.race([ev("new Promise((r) => setTimeout(() => r(true), 50))"), sleep(8000).then(() => false)]);
    const late = (of) => ev(`(() => { const l = ${loc}, to = l[${JSON.stringify(of)}]; window.__told = false; l[${JSON.stringify(of)}] = async function (...a) { l[${JSON.stringify(of)}] = to; const r = await to.apply(l, a); await new Promise((f) => setTimeout(f, 6000)); setTimeout(() => (window.__told = true), 0); return r; }; return true; })()`);
    await run("ticks");
    await until(`/t2;/.test(${out("ticks")}) && !${idle("ticks")}`, 20000);
    await late("rename");
    await rename(row("m1.ipynb"), "m1.txt");
    await until(`window.__told === true`, 15000).catch(() => {});
    ok("NB-rename-kind", await answers() && await seen(`/m1\\.txt/.test(${tab}) && !${nb}`) && /ticks/.test(readFileSync(join(home, "proj", "m1.txt"), "utf8")) && await onHost(() => only().length === 0, 20000), "a running notebook named .txt, its cell ending before the answer: the page goes on, the file is shown as text, its kernel has ended", [await answers(), existsSync(join(home, "proj", "m1.txt")), only()]);
  }
  {
    // ---- one that no page shows, renamed and then named .txt: its kernel ends, and the next notebook of that name has its own
    const at = (n) => join(home, "proj", n), only = () => H.kernels.list({ device: "" }).kernels;
    writeFileSync(at("un1.ipynb"), notebook);
    await until(`!!${row("un1.ipynb")}`, 20000);
    await press(row("un1.ipynb"));
    await until(`/un1\\.ipynb/.test(document.querySelector("#artifacts .tab-wrap.on")?.textContent ?? "") && !!${nb} && !!${cell("first")}`, 20000);
    await run("first");
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 30000);
    const was = only().find((k) => k.path === at("un1.ipynb"))?.id;
    await toChat(C);
    await reload();
    await until(`!!${row("un1.ipynb")}`, 20000);
    await rename(row("un1.ipynb"), "un2.ipynb");
    await onHost(() => only().some((k) => k.path === at("un2.ipynb")));
    const went = only().find((k) => k.path === at("un2.ipynb"))?.id;
    await until(`!!${row("un2.ipynb")}`, 10000);
    await rename(row("un2.ipynb"), "un2.txt");
    const ended = await onHost(() => !only().some((k) => k.id === was), 10000);
    writeFileSync(at("un2.ipynb"), notebook);
    await until(`!!${row("un2.ipynb")}`, 20000);
    await press(row("un2.ipynb"));
    await until(`/un2\\.ipynb/.test(document.querySelector("#artifacts .tab-wrap.on")?.textContent ?? "") && !!${nb} && !!${cell("after")}`, 20000);
    await run("after");
    ok("NB-unseen-kind", !!was && went === was && ended && await seen(`${idle("after")} && /x is 41/.test(${out("after")})`, 30000) && !only().some((k) => k.id === was) && only().filter((k) => k.path === at("un2.ipynb")).length === 1, "one that no page shows, named .txt: its kernel ends, and another notebook of its old name has a kernel of its own", [was, went, ended, only()]);

    // ---- a folder renamed, and the page loaded again before all that has its name in this browser has followed: the next page
    //      finishes it (150 notebooks' TimeTravel; 60 kept chats of half a megabyte each)
    const db = (name, stores, f) => `new Promise((ok, no) => { const r = indexedDB.open(${JSON.stringify(name)}); r.onerror = () => no(r.error); r.onsuccess = () => { const d = r.result, t = d.transaction(${JSON.stringify(stores)}, "readwrite"); let v; t.oncomplete = () => { d.close(); ok(v); }; t.onabort = () => { d.close(); no(t.error); }; const s = (n) => t.objectStore(n), all = (n, then) => { s(n).getAll().onsuccess = (e) => then(e.target.result); }; ${f} }; })`;
    const FOLDER = JSON.stringify(`place:${LOC}:/`), HOST_ID = JSON.stringify(H.transport.keys.id);
    const made = await ev(db("sagebrush-history", ["history"], `for (let i = 0; i < 150; i++) for (let j = 1; j <= 4; j++) s("history").put({ nb: ${FOLDER} + "proj/h" + i + ".ipynb", time: String(j).padStart(20, "0"), text: "v" + j }); v = true;`))
      && await ev(db("sagebrush-host-chats-v1", ["chats", "seen"], `all("seen", (l) => { const by = l.find((x) => x.host === ${HOST_ID}); v = !!by; for (let i = 0; by && i < 60; i++) { const chat = "aaaaaaaaaaaaaa" + String.fromCharCode(97 + Math.floor(i / 20), 97 + (i % 20)), path = "/proj/c" + i + ".ipynb"; s("seen").put({ ...by, chat, at: by.at - 1 }); s("chats").put({ host: by.host, chat, at: by.at - 1, last: 1, turnSeq: 0, json: JSON.stringify({ id: chat, entries: [], pad: "x".repeat(500000), artifacts: [{ id: "loc:${LOC}:" + path, title: "c" + i + ".ipynb", path, location: "${LOC}", kind: "notebook", body: "", turn_id: "" }] }) }); } });`));
    // (loaded again as soon as the move is under way, by the page itself)
    await ev(`(window.__was = true, (function look() { if (localStorage.getItem("sb-files-moved-v1")) location.reload(); else setTimeout(look, 0); })(), true)`);
    await rename(row("proj"), "proj3").catch(() => {});
    await until(`!window.__was && (${loaded})`, 30000);
    await toChat(C);
    const left = async () => [await ev(db("sagebrush-history", ["history"], `v = {}; all("history", (l) => { for (const r of l) { const m = r.nb.startsWith(${FOLDER}) && /^(\\w+)\\/h\\d+\\.ipynb$/.exec(r.nb.slice(${FOLDER}.length)); if (m) v[m[1]] = (v[m[1]] ?? 0) + 1; } });`)),
      await ev(db("sagebrush-host-chats-v1", ["chats"], `v = {}; all("chats", (l) => { for (const r of l) if (r.chat.startsWith("aaaaaaaaaaaaaa")) { const k = JSON.parse(r.json).artifacts[0].path.split("/")[1]; v[k] = (v[k] ?? 0) + 1; } });`))];
    const end = await seen(`!localStorage.getItem("sb-files-moved-v1")`, 30000), now = await left();
    ok("NB-moved-histories", made && now[0].proj3 === 600 && !now[0].proj, "a folder renamed, the page loaded again at once: the TimeTravel of every notebook in it is under its new name", now);
    ok("NB-moved-chats", made && now[1].proj3 === 60 && !now[1].proj, "…every kept chat has the new names", now);
    ok("NB-moved-over", end, "…and nothing is left to finish", await ev(`localStorage.getItem("sb-files-moved-v1")`));
  }
  ok("NB-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 900));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
