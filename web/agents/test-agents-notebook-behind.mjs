// ci: web-artifacts.1 order=54 runner=bun chrome
// Notebooks that go on when nobody looks at them, in the Agents page's next UI, in headless Chrome against the assembled
// host: a notebook whose interpreter is started runs on as another chat is shown, and is there again with its variables;
// the same notebook opened beside another chat is that one, not a second; the Activity window lists them, opens them, stops
// a cell and ends an interpreter; a chat deleted ends its notebooks, and of many that only wait the last few stay; a
// notebook's notices move nothing in it.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-notebook-behind.mjs      (SHOTS=dir: pictures)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-nbbehind-profile-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-nbbehind-"));
mkdirSync(join(home, "proj"));
const CODE = {
  first: `x = 41\nprint("made x")`,
  after: `print("x is", x)`,
  ticks: `import time as t2\nfor i2 in range(40):\n    print("t%d;" % i2, end="", flush=True)\n    t2.sleep(0.1)`,
  long: `import time as t1\nfor i1 in range(6000):\n    t1.sleep(0.1)`,
};
const file = join(home, "proj", "run.ipynb"), notebook = JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, nbformat: 4, nbformat_minor: 5 });
for (const f of ["run", "n1", "n2", "n3", "n4", "n5"]) writeFileSync(join(home, "proj", `${f}.ipynb`), notebook);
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
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  // (the notebooks' interpreters that are there now: made, and not ended)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const W = Worker, there = (window.__kernels = new Set());
    window.Worker = class extends W { constructor(u, o) { super(u, o); if (/sagebrush-worker/.test(u)) there.add(this); } terminate() { there.delete(this); super.terminate(); } };
  })()` });
  const kernels = () => ev(`__kernels.size`), left = (n, ms) => seen(`__kernels.size === ${n}`, ms);
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(300); writeFileSync(join(process.env.SHOTS, `nb-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(loaded); await sleep(300); };
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  // (the notebook shown, and its cells by their code)
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const cell = (k) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(CODE[k])})`;
  const out = (k) => `(${cell(k)}?.querySelector('.out')?.innerText ?? "")`;
  const run = (k) => press(`${cell(k)}.querySelector('.runb')`);
  const idle = (k) => `!/running|queued/.test(${cell(k)}?.className ?? "running")`;
  const opened = () => until(`!!${nb} && !!${cell("first")}`, 20000);
  const show = async (name = "run.ipynb") => { await until(`!!${row("proj")}`, 15000); if (!(await ev(`!!${row(name)}`))) await press(row("proj")); await until(`!!${row(name)}`, 10000); await press(row(name)); await opened(); };

  const TICKS = Array.from({ length: 40 }, (_, i) => `t${i};`).join("");
  const chats = `[...document.querySelectorAll("#threads .thread")].filter((b) => b.dataset.thread)`;
  const current = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const toChat = async (id) => { await press(`${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)})`); await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(id)}`, 5000); };
  // (a chat with something in it, so it stays in the list)
  const newChat = async (text) => {
    const was = await current();
    await press(`document.querySelector("#new")`);
    // (with a host paired it asks where)
    if (await seen(`!!document.querySelector(".new-menu")`, 1500)) await press(`[...document.querySelectorAll(".new-menu button")].find((b) => /^In this browser/.test(b.innerText))`);
    await until(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)}`, 5000);
    const id = await current();
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    return id;
  };
  const asked = `!!document.querySelector("dialog[open]")`;
  const act = async () => { await press(`document.querySelector("#activity-btn")`); await until(`!!document.querySelector(".win")?.offsetParent || !!document.querySelector("dialog.win[open]")`, 10000); };
  const book = `document.querySelector(".act-books .act-run")`, books = `document.querySelectorAll(".act-books .act-run").length`;
  const bookButton = (t) => `[...(${book}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(t)})`;
  const shut = () => press(`document.querySelector('.win [data-key="close"]')`);

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await sleep(500);
  const A = await newChat("chat A");

  // ---- a notebook beside chat A (its file a host's, run in this browser) goes on as another chat is shown
  const tabRuns = `/· running/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`;
  await show();
  await run("first");
  await until(`/made x/.test(${out("first")})`, 60000);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")})`, 20000);
  const B = await newChat("chat B");
  ok("NB-leave", !(await ev(asked)) && !(await ev(`!!${nb}`)) && (await kernels()) === 1, "another chat shown while a cell runs: nothing asked, the notebook goes on out of sight", [await ev(asked), await kernels()]);
  await sleep(1500);
  await toChat(A);
  ok("NB-back", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "its chat shown again: the cell ran on, all its output there", await ev(out("ticks")));
  await run("after");
  ok("NB-vars", await seen(`${out("after")}.trim() === "x is 41"`, 10000) && (await kernels()) === 1, "…with its variables, in the same interpreter", await ev(out("after")));

  // ---- the same notebook opened beside chat B: that one, not a second
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await toChat(B);
  await show();
  ok("NB-one", (await kernels()) === 1 && (await ev(`${out("after")}.trim()`)) === "x is 41" && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1, "opened beside another chat: the same notebook, its outputs and interpreter", [await kernels(), await ev(out("after"))]);
  ok("NB-one-tab", await seen(tabRuns, 5000), "…its tab there says that it runs", await ev(`document.querySelector("#artifacts .pane-head")?.innerText`));
  await toChat(A);
  await opened();
  ok("NB-one-back", (await kernels()) === 1 && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1 && await seen(tabRuns, 5000), "…and in the first again");

  // ---- Activity
  const C = await newChat("chat C"); // (one that never had it)
  await act();
  ok("NB-activity", await seen(`${books} === 1 && /run\\.ipynb/.test(${book}.innerText) && /Running in this browser, beside “/.test(${book}.innerText)`, 8000), "Activity lists the notebook that runs behind another chat, with where", await ev(`document.querySelector(".win")?.innerText`));
  await shot("activity");
  await press(bookButton("Stop"));
  ok("NB-activity-stop", await seen(`/Idle in this browser/.test(${book}?.innerText) && !!${bookButton("Shut down")}`, 10000) && (await kernels()) === 1, "Stop there stops the cell, its variables stay", await ev(`${book}?.innerText`));
  await press(bookButton("Open"));
  ok("NB-activity-open", await seen(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(A)} && /KeyboardInterrupt/.test(${out("long")})`, 10000), "Open shows it, beside its chat", [A, await current(), await ev(out("long"))]);
  await run("after");
  ok("NB-activity-kept", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 10000), "…its variables there");
  await toChat(C);
  await act();
  await until(`!!${bookButton("Shut down")}`, 10000);
  await press(bookButton("Shut down"));
  ok("NB-activity-end", await left(0, 5000) && await seen(`${books} === 0`, 5000), "Shut down ends its interpreter, and it's no longer listed", [await kernels(), await ev(`document.querySelector(".win")?.innerText`)]);
  await shut();
  await toChat(A);
  await opened();
  ok("NB-ended", /x is 41/.test(await ev(out("after"))), "…the notebook as it was, its outputs there", await ev(out("after")));

  // ---- a notebook of this browser's own files goes on too, from Home as from a chat
  await until(`!!globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`, 10000);
  await ev(`(async () => { await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/mine.ipynb", new TextEncoder().encode(${JSON.stringify(notebook)})); return true; })()`);
  const mine = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path?.split("/").pop() === "mine.ipynb")`;
  const showMine = async () => { await until(`!!${mine}`, 15000); await press(mine); await until(`/mine/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "") && !!${nb} && !!${cell("first")}`, 20000); };
  await showMine();
  await run("first");
  await until(`/made x/.test(${out("first")})`, 60000);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")})`, 20000);
  await toChat(B);
  await sleep(1000);
  await toChat(A);
  await until(`!!${nb}`, 5000);
  ok("NB-browser", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "a notebook of this browser's files goes on behind another chat", await ev(out("ticks")));
  await run("after");
  ok("NB-browser-vars", await seen(`${out("after")}.trim() === "x is 41"`, 10000) && (await kernels()) === 1, "…with its variables", await ev(out("after")));
  await press(`document.querySelector("#artifacts .tab-wrap.on [data-close]")`);
  ok("NB-tab", await left(0, 10000), "its tab closed: it ends", await kernels());

  // ---- its chat deleted: asked while a cell runs, and it ends
  const del = async (id) => {
    await ev(`(${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })), true)`);
    await until(`!!document.querySelector(".tmenu")`, 5000);
    await press(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete")`);
  };
  const running = `document.querySelector("#close-running")`, listed = (id) => `${chats}.some((b) => b.dataset.thread === ${JSON.stringify(id)})`;
  await toChat(B);
  await show();
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 60000);
  await toChat(C);
  await del(B);
  ok("NB-delete-asks", await seen(`${running}.open`, 5000), "a chat deleted while its notebook runs a cell: asked first");
  await ev(`(${running}.close(""), true)`);
  await sleep(500);
  ok("NB-delete-no", (await kernels()) === 1 && await ev(listed(B)), "…no: the chat stays, and the cell runs on");
  await del(B);
  await until(`${running}.open`, 5000);
  await ev(`(${running}.close("stop"), true)`);
  ok("NB-deleted", await left(0, 10000) && await seen(`!(${listed(B)})`, 5000), "…yes: the chat goes, and its notebook ends", await kernels());

  // ---- of those that only wait, the last few stay
  for (let i = 1; i <= 5; i++) {
    await show(`n${i}.ipynb`);
    await until(`/n${i}/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`, 10000);
    await opened();
    await run("first");
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  }
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await toChat(A);
  await sleep(1500);
  ok("NB-few", (await kernels()) === 5, "four that wait and one that runs a cell all go on", await kernels());
  await act();
  await press(`[...document.querySelectorAll(".act-books .act-run button")].find((b) => b.textContent === "Stop")`);
  await until(`document.querySelectorAll(".act-books .act-dot.on").length === 0`, 10000);
  await shut();
  await toChat(C);
  await sleep(1500); // (what they wrote saved)
  await toChat(A);
  ok("NB-many", await left(4, 10000), "five that only wait: four stay", await kernels());

  // ---- a notebook's notice is on the pane's lower edge: no cell moves as it comes
  await show();
  await sleep(500);
  const top = () => ev(`${cell("first")}.getBoundingClientRect().top`), was = await top(), warn = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-warn:not([hidden])")`;
  writeFileSync(file, "not a notebook now");
  ok("NB-notice", await seen(`/can't be read as a notebook now/.test(${warn}?.textContent ?? "")`, 20000) && (await top()) === was, "what a notebook has to say comes without moving its cells", [was, await top(), await ev(`${warn}?.textContent`)]);
  ok("NB-notice-seen", await ev(`(() => { const w = ${warn}.getBoundingClientRect(), p = document.querySelector("#artifacts .pane-body").getBoundingClientRect(); return w.height > 0 && w.bottom <= p.bottom + 1 && w.top > (p.top + p.bottom) / 2; })()`), "…in sight, at the pane's lower edge");
  await shot("notice");
  // (an edit now, which the file has no place for: asked about on the pane's bar)
  await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.focus(); t.value += " # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const bar = `document.querySelector("#artifacts .pane-bar:not([hidden])")`;
  ok("NB-bar", await seen(`!!${bar}`, 15000) && (await top()) === was, "…nor does the pane's bar, under them", [was, await top(), await ev(`${bar}?.innerText`)]);
  await shot("bar");

  // ---- a chat deleted while the notebook behind it has what can't be saved: it stays, and that's said
  await toChat(C);
  await until(`!!${nb} && !!${cell("after")}`, 10000);
  await H.stop();
  await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.focus(); t.value += " # kept"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await toChat(A);
  await del(C);
  ok("NB-unsaved", await seen(`/wasn't deleted/.test(document.body.innerText)`, 30000) && await ev(listed(C)), "a chat deleted while the notebook behind it has what can't be saved: it stays, and that's said");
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
