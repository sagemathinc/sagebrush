// ci: web-artifacts.4 order=10 runner=bun chrome
// A notebook of a paired host in the Agents page's next UI, run on that host (page/host-kernel.ts), in headless Chrome
// against the assembled host (host/src/main.ts) and the built sagebrush program (build/cli/pyjs.cjs). A cell runs in the
// notebook's folder on the host, and what it prints is saved to the host's file. Stop interrupts it and keeps its
// variables. A connection that drops while a cell runs loses none of its output and runs nothing twice. A reloaded page
// has its kernel again, with its variables. "Run in this browser" ends the kernel there and runs here, and back again.
// Its chat left, it goes on there, and Activity lists it with its host. Closing the notebook ends its kernel. A host too old for notebooks, or without the program, is said, and the notebook
// runs in this browser if the person says so.
//   pnpm run build && SAGEBRUSH_AGENTS=1 bun web/build.ts && node scripts/build-cli.mjs   (in that order: the program holds the page)
//   CHROME=google-chrome bun web/agents/test-agents-host-notebook.mjs      (SB_SAGEBRUSH: another sagebrush command)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { sagebrushCommand } from "../../host/src/kernels/kernels.ts";
import { fakeRelease } from "../../host/test/fake-release.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostnb-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1)
const home = mkdtempSync(join(tmpdir(), "sb-agents-nbhome-"));
mkdirSync(join(home, "proj"));
writeFileSync(join(home, "proj", "secret.txt"), "only-on-the-host");
const CODE = {
  first: `import os\nx = 41\nopen("runs.txt", "a").write("+")\nprint(os.path.basename(os.getcwd()), open("secret.txt").read())`,
  long: `import time as t1\nfor i1 in range(6000):\n    t1.sleep(0.1)`,
  after: `print("x is", x)`,
  ticks: `import time as t2\nfor i2 in range(30):\n    print("t%d;" % i2, end="", flush=True)\n    t2.sleep(0.1)`,
  where: `import os.path as p3\nprint("sees it:", p3.exists("secret.txt"))`,
  z1: `z = 1`,
  z3: `print("z is", z)`,
  z2: `z = 2`,
  bad: `w = 5\nopen("bad.txt", "a").write("b")\nraise ValueError("half done")`,
  dep: `print("w is", w)`,
  h1: `h = 1`,
  h2: `open("h.txt", "a").write("h")\nprint("h is", h)`,
};
const file = join(home, "proj", "run.ipynb");
writeFileSync(file, JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1));
// (four more, of one short cell, that run in this browser: the page keeps so many idle interpreters behind a chat)
const MORE = ["n1", "n2", "n3", "n4"], SHORT = `print("short")`;
for (const f of MORE) writeFileSync(join(home, "proj", `${f}.ipynb`), JSON.stringify({ cells: [{ cell_type: "code", id: "s", metadata: {}, source: SHORT, execution_count: null, outputs: [] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
const STUB_VERSION = "9.8.7";
const RL = await fakeRelease();
const release = (v) => RL.put(v, `#!/bin/sh\n[ "$1" = --version ] && { echo "sagebrush ${v}"; exit 0; }\nexec ${sagebrushCommand("", { SB_SAGEBRUSH: process.env.SB_SAGEBRUSH }, () => null).map((w) => `'${w.replaceAll("'", "'\\''")}'`).join(" ")} "$@"\n`);
let H = startHost({ ...hostOpts, port: 0 });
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
  const onHost = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) { try { if (f()) return true; } catch {} } return false; };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  // (the page's network, cut by __cut(true): its sockets closed, and new ones refused till __cut(false))
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const WS = WebSocket, open = new Set(); let off = false;
    window.WebSocket = class extends WS { constructor(u, p) { super(off ? "ws://127.0.0.1:9/" : u, p); open.add(this); this.addEventListener("close", () => open.delete(this)); } };
    window.__cut = (on) => { off = on; if (on) for (const s of open) s.close(); return true; };
  })()` });
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(300); writeFileSync(join(process.env.SHOTS, `hn-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(loaded); await sleep(300); };
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  // (the notebook shown, and its cells by their code)
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const pane = `${nb}.closest('.hnb, #artifacts')`;
  const cell = (k) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(CODE[k])})`;
  const out = (k) => `(${cell(k)}?.querySelector('.out')?.innerText ?? "")`;
  const run = (k) => press(`${cell(k)}.querySelector('.runb')`);
  const word = (cls) => `(document.querySelector('#artifacts .${cls}:not([hidden])')?.textContent ?? "")`;
  const idle = (k) => `!/running|queued/.test(${cell(k)}?.className ?? "running")`;
  const more = async (nbItem) => { await until(`!!document.querySelector('[data-nb="${nbItem}"]')`, 5000); return press(`document.querySelector('[data-nb="${nbItem}"]')`); };
  const opened = () => until(`!!${nb} && !!${cell("first")}`, 20000);
  const show = async () => { await until(`!!${row("proj")}`, 15000); if (!(await ev(`!!${row("run.ipynb")}`))) await press(row("proj")); await until(`!!${row("run.ipynb")}`, 10000); await press(row("run.ipynb")); await opened(); };

  // ---- paired, the notebook opened: it says where it runs, and no kernel is started by opening it
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await show();
  ok("HN-where", await seen(`/Runs on lab box/.test(${word("hnb-where")})`), "a host's notebook says it runs on that host", await ev(word("hnb-where")));
  ok("HN-not-started", H.kernels.count() === 0, "opening it starts nothing there");

  // ---- a change of the file by another program runs nothing there: what it affects waits for a Run
  const inFile = (f) => { const d = JSON.parse(readFileSync(file, "utf8")); d.cells = f(d.cells); writeFileSync(file, JSON.stringify(d, null, 1)); };
  const isCell = (k) => (c) => [c.source].flat().join("") === CODE[k];
  const whole0 = readFileSync(file, "utf8");
  inFile((l) => l.filter((c) => !isCell("first")(c)));
  await until(`!${cell("first")} && !!${cell("after")}`, 15000);
  await sleep(2500);
  ok("HN-elsewhere", H.kernels.count() === 0 && !(await ev(`!!${nb}.querySelector(".cell.running, .cell.queued")`)) && !(await ev(out("after"))), "nothing run yet, and a cell removed in the file: no kernel starts, and the cells that used it don't run", [H.kernels.count(), await ev(out("after"))]);
  writeFileSync(file, whole0);
  await until(`!!${cell("first")}`, 15000);
  await sleep(1000);
  ok("HN-elsewhere-back", H.kernels.count() === 0, "…nor when it's put back");

  // ---- a cell runs there, in the notebook's folder, and its output is saved to the host's file
  await run("first");
  ok("HN-run", await seen(`${out("first")}.trim() === "proj only-on-the-host"`, 60000), "a cell runs on the host, in the notebook's folder, with its files", await ev(`[${out("first")}, ${word("hnb-warn")}, ${word("hnb-kstate")}]`));
  await shot("run");
  ok("HN-one", H.kernels.count() === 1, "one kernel there", H.kernels.count());
  ok("HN-saved", await onHost(() => /proj only-on-the-host/.test(readFileSync(file, "utf8"))), "its output is saved to the host's file");

  // ---- the same with a kernel running
  const hs = () => { try { return readFileSync(join(home, "proj", "h.txt"), "utf8"); } catch { return ""; } };
  await run("h2"); // (and h1 before it)
  await until(`${out("h2")}.trim() === "h is 1" && ${idle("h2")}`, 20000);
  await onHost(() => /h is 1/.test(readFileSync(file, "utf8")));
  await sleep(500);
  const hs0 = hs();
  inFile((l) => l.filter((c) => !isCell("h1")(c)));
  await until(`!${cell("h1")}`, 15000);
  await sleep(2500);
  ok("HN-elsewhere-ran", hs() === hs0 && (await ev(`${cell("h2")}.classList.contains("stale") && ${out("h2")}.trim() === "h is 1"`)), "a cell that ran removed in the file: what used it isn't run again, only marked as not up to date", [hs0, hs(), await ev(`${cell("h2")}?.className`), await ev(out("h2"))]);
  await run("h2");
  ok("HN-elsewhere-run", await seen(`/NameError/.test(${out("h2")}) && ${idle("h2")}`, 20000) && hs() === hs0 + "h", "…till the person runs it", [hs(), await ev(out("h2"))]);

  // ---- Stop
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1200); // (a click just after the button became Stop isn't one: stop-guard.js)
  await run("long");
  ok("HN-stop", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 10000), "Stop interrupts the cell", await ev(out("long")));
  await run("after");
  ok("HN-stop-kept", await seen(`${out("after")}.trim() === "x is 41"`, 10000), "…its variables kept", await ev(out("after")));

  // ---- the connection dropped while a cell runs
  await run("ticks");
  await until(`/t3;/.test(${out("ticks")})`, 10000);
  await ev(`__cut(true)`);
  ok("HN-drop-said", await seen(`/reconnecting to lab box/.test(${word("hnb-where")})`, 10000), "the connection dropped while a cell runs: said", await ev(word("hnb-where")));
  await shot("away");
  await sleep(3000);
  await ev(`__cut(false)`);
  const ticks = Array.from({ length: 30 }, (_, i) => `t${i};`).join("");
  ok("HN-drop-kept", await seen(`${out("ticks")}.trim() === ${JSON.stringify(ticks)} && ${idle("ticks")}`, 40000), "…back again: all it printed is there, once", await ev(out("ticks")));
  // (run while it's away: it waits, then runs once)
  await ev(`__cut(true)`);
  await until(`/reconnecting/.test(${word("hnb-where")})`, 10000);
  await run("where");
  await sleep(500);
  await ev(`__cut(false)`);
  ok("HN-drop-queued", await seen(`${out("where")}.trim() === "sees it: True"`, 40000), "a cell run while it's away runs when it's back", await ev(out("where")));

  // ---- the page reloaded: the same kernel, with its variables
  const before = JSON.parse(readFileSync(join(hostOpts.dir, "kernels.json"), "utf8"));
  const before1 = readFileSync(join(home, "proj", "runs.txt"), "utf8");
  await onHost(() => /sees it: True/.test(readFileSync(file, "utf8")));
  await send("Page.reload");
  await sleep(500);
  await until(loaded);
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  ok("HN-reload-taken", await seen(`/idle/.test(${word("hnb-kstate")})`, 15000), "the page reloaded: its kernel is taken back by itself", await ev(`[${word("hnb-kstate")}, ${word("hnb-warn")}]`));
  await run("after");
  await until(`${cell("after")}.classList.contains("running") || ${idle("after")}`, 5000);
  await run("where");
  ok("HN-reload-vars", await seen(`${idle("where")} && ${idle("after")} && ${out("after")}.trim() === "x is 41"`, 20000), "…with its variables", await ev(out("after")));
  ok("HN-reload-once", readFileSync(join(home, "proj", "runs.txt"), "utf8") === before1, "…the cell that made them not run again (the notebook is reactive)", readFileSync(join(home, "proj", "runs.txt"), "utf8"));
  const now = JSON.parse(readFileSync(join(hostOpts.dir, "kernels.json"), "utf8"));
  ok("HN-reload-same", H.kernels.count() === 1 && JSON.stringify(now) === JSON.stringify(before), "…the same process there", { before, now });

  // ---- loaded again after its cells were put in another order, and after a cell that failed: only what would run the
  //      same again counts as run
  await run("z3");
  await until(`${out("z3")}.trim() === "z is 1" && ${idle("z3")}`, 20000);
  await run("bad");
  await until(`/half done/.test(${out("bad")}) && ${idle("bad")}`, 20000);
  const isStale = (k) => ev(`${cell(k)}.classList.contains("stale")`);
  ok("HN-order-before", !(await isStale("z3")) && !(await isStale("after")), "(the cells that ran are up to date)");
  await onHost(() => /half done/.test(readFileSync(file, "utf8")));
  await send("Page.navigate", { url: "about:blank" });
  await sleep(500);
  const nbf = JSON.parse(readFileSync(file, "utf8")), at = (k) => nbf.cells.findIndex((c) => [c.source].flat().join("") === CODE[k]);
  nbf.cells.splice(at("z3"), 0, ...nbf.cells.splice(at("z2"), 1));
  writeFileSync(file, JSON.stringify(nbf, null, 1));
  await go(`${origin}/agents/?speed=20`);
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  await seen(`/idle/.test(${word("hnb-kstate")})`, 15000);
  ok("HN-order", await seen(`${cell("z3")}.classList.contains("stale")`, 10000) && !(await isStale("after")), "a cell that would use another cell's variable now isn't up to date; one that wouldn't is", [await isStale("z3"), await isStale("after")]);
  await run("z3");
  ok("HN-order-run", await seen(`${out("z3")}.trim() === "z is 2" && ${idle("z3")}`, 20000), "…and running it gives the new one's value", await ev(out("z3")));
  const bads = readFileSync(join(home, "proj", "bad.txt"), "utf8");
  await run("dep");
  ok("HN-failed", await onHost(() => readFileSync(join(home, "proj", "bad.txt"), "utf8") === bads + "b") && !(await ev(`/w is/.test(${out("dep")})`)), "a cell that failed isn't taken as run after a reload: it runs again before what uses it", readFileSync(join(home, "proj", "bad.txt"), "utf8"));
  await until(`!${nb}.querySelector('.cell.running, .cell.queued')`, 20000);

  // ---- run in this browser, and on the host again
  await more("runon");
  ok("HN-here", await seen(`/Runs in this browser/.test(${word("hnb-where")})`) && await onHost(() => H.kernels.count() === 0), "Run in this browser: the kernel on the host ends", [await ev(word("hnb-where")), H.kernels.count()]);
  await run("where");
  ok("HN-here-run", await seen(`${out("where")}.trim() === "sees it: False"`, 60000), "…a cell runs here, without the host's files", await ev(out("where")));
  ok("HN-here-only", H.kernels.count() === 0, "…and nothing runs there");
  await more("runon");
  await until(`/Runs on lab box/.test(${word("hnb-where")})`);
  await run("after");
  // (what it wrote there, not what the cell shows: that's from before till it runs)
  await onHost(() => readFileSync(join(home, "proj", "runs.txt"), "utf8") !== before1, 60000);
  ok("HN-there-again", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 60000) && readFileSync(join(home, "proj", "runs.txt"), "utf8") === before1 + "+", "Run on lab box: a new kernel there, which runs the cell that makes x again", [await ev(out("after")), before1, readFileSync(join(home, "proj", "runs.txt"), "utf8")]);
  await run("first");
  ok("HN-there-run", await seen(`${out("first")}.trim() === "proj only-on-the-host" && ${idle("first")}`, 20000) && H.kernels.count() === 1, "…which runs its cells", await ev(out("first")));

  // ---- its chat left while a cell runs: it goes on on its host, Activity says where, and it's there again
  const act = async () => { await press(`document.querySelector("#activity-btn")`); await until(`!!document.querySelector(".win")?.offsetParent || !!document.querySelector("dialog.win[open]")`, 10000); };
  const book = `[...document.querySelectorAll(".act-books .act-run")].find((b) => /run\\.ipynb/.test(b.innerText))`, bookButton = (t) => `[...(${book}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(t)})`;
  const chat = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const leave = async () => {
    const was = await chat();
    await press(`document.querySelector("#new")`);
    if (await seen(`!!document.querySelector(".new-menu")`, 1500)) await press(`[...document.querySelectorAll(".new-menu button")].find((b) => /^In this browser/.test(b.innerText))`);
    await until(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)} && !${nb}`, 10000);
  };
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")}) && ${cell("ticks")}.classList.contains("running")`, 20000);
  await leave();
  ok("HN-left", H.kernels.count() === 1, "its chat left while a cell runs: its kernel goes on", H.kernels.count());
  await act();
  ok("HN-left-listed", await seen(`/run\\.ipynb/.test(${book}?.innerText) && /(Running|Idle) on lab box/.test(${book}.innerText)`, 8000), "Activity lists it, on its host", await ev(`document.querySelector(".win")?.innerText`));
  await shot("activity");
  await press(bookButton("Open"));
  await opened();
  ok("HN-left-back", await seen(`${out("ticks")}.trim() === ${JSON.stringify(ticks)} && ${idle("ticks")}`, 20000) && H.kernels.count() === 1, "opened from there: all the cell printed meanwhile, once", await ev(out("ticks")));
  // …loaded again while a cell runs: it's known that one does, though no cell here shows it, so what makes room for
  //  other notebooks never ends it; and Stop reaches it, its variables kept
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 20000);
  await sleep(1200);
  await send("Page.reload");
  await sleep(500);
  await until(loaded);
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  const stopShown = `!!document.querySelector('#artifacts [data-nb="stop"]:not([hidden])')?.offsetParent`;
  ok("HN-earlier", await seen(`/busy/.test(${word("hnb-kstate")}) && ${stopShown}`, 15000) && !(await ev(`!!${nb}.querySelector(".cell.running, .cell.queued")`)), "loaded again while a cell runs: the kernel is said to be busy, and Stop is there", await ev(`[${word("hnb-kstate")}, ${word("hnb-warn")}]`));
  await shot("earlier");
  await leave();
  await ev(`(() => { const k = "sb-host-kernels-v1", v = JSON.parse(localStorage.getItem(k)); for (const f of ${JSON.stringify(MORE)}) v[${JSON.stringify(LOC)} + "\\u0000/proj/" + f + ".ipynb"] = { here: true }; localStorage.setItem(k, JSON.stringify(v)); return true; })()`);
  const short = `[...${nb}.querySelectorAll(".cell")].find((c) => c.querySelector("textarea")?.value === ${JSON.stringify(SHORT)})`;
  for (const f of MORE) {
    if (!(await ev(`!!${row(f + ".ipynb")}`))) { await until(`!!${row("proj")}`, 15000); await press(row("proj")); await until(`!!${row(f + ".ipynb")}`, 10000); }
    await press(row(f + ".ipynb"));
    await until(`document.querySelector('#artifacts .tab.on')?.textContent.includes(${JSON.stringify(f)}) && !!${nb} && !!${short}`, 20000);
    await press(`${short}.querySelector(".runb")`);
    await until(`${short}.querySelector(".out")?.innerText.trim() === "short" && !/running|queued/.test(${short}.className)`, 60000);
  }
  await leave();
  await sleep(1500);
  await act();
  ok("HN-earlier-kept", await seen(`/Running on lab box/.test(${book}?.innerText)`, 8000) && H.kernels.count() === 1, "four other notebooks run and left: the running one isn't ended to make room, and Activity says it runs", [H.kernels.count(), await ev(`document.querySelector(".act-books")?.innerText`)]);
  await press(bookButton("Stop"));
  ok("HN-earlier-stop", await seen(`/Idle on lab box/.test(${book}?.innerText)`, 10000) && H.kernels.count() === 1, "Stop there stops it, and its kernel goes on", [H.kernels.count(), await ev(`${book}?.innerText`)]);
  // (the four shut down: nothing of them is in the page any more)
  const others = `[...document.querySelectorAll(".act-books .act-run")].filter((b) => !/run\\.ipynb/.test(b.innerText))`;
  for (let i = 0; i < 20 && (await ev(`${others}.length`)); i++) { await ev(`([...(${others}[0]?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Shut down")?.click(), true)`); await sleep(300); }
  await until(`!${others}.length`, 5000);
  await press(bookButton("Open"));
  await opened();
  await run("after");
  ok("HN-earlier-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 20000) && H.kernels.count() === 1, "…with its variables", await ev(out("after")));
  await leave();
  await act();
  await until(`!!${bookButton("Shut down")}`, 10000);
  await press(bookButton("Shut down"));
  ok("HN-left-end", await onHost(() => H.kernels.count() === 0) && await seen(`!${book}`, 5000), "Shut down there ends its kernel on the host, and it's no longer listed", [H.kernels.count(), await ev(`document.querySelector(".act-books")?.innerText`)]);
  await press(`document.querySelector('.win [data-key="close"]')`);
  await show();
  await run("first");
  await until(`${idle("first")} && ${out("first")}.trim() === "proj only-on-the-host"`, 60000);
  await onHost(() => H.kernels.count() === 1, 30000);

  // ---- a host too old for notebooks, then one without the program: said, and run here if the person says so
  const restart = async (o, old = false) => {
    const p = H.transport.loopbackPort, reg = VerbTable.prototype.register;
    H.stop();
    if (old) VerbTable.prototype.register = function (v) { if (!v.name.startsWith("kernel.")) return reg.call(this, v); };
    try { H = startHost({ ...hostOpts, port: p, ...o }); } finally { VerbTable.prototype.register = reg; }
  };
  // (the program its release address has: a small one that runs the built sagebrush)
  let there = false;
  const pin = release(STUB_VERSION);
  await restart({ kernels: { command: () => (there ? sagebrushCommand(hostOpts.dir, {}, () => null, home) : null), program: { pinned: pin.pinned, url: pin.url } } });
  ok("HN-ended", await seen(`/ended|isn't running/.test(${word("hnb-kstate")} + ${word("hnb-warn")} + ${pane}.innerText) || /error/.test(${word("hnb-kstate")})`, 30000), "the host restarted: its kernel is gone, and that's shown", await ev(word("hnb-kstate")));
  await act();
  ok("HN-ended-listed", await seen(`!${book}`, 15000), "…and Activity no longer lists it", await ev(`${book}?.innerText`));
  await press(`document.querySelector('.win [data-key="close"]')`);
  await sleep(1000);
  await run("first");
  // (the cell's own answer, not one to a start the page made by itself for the cells the restart ended)
  await until(`/isn.t there yet/.test(${out("first")}) && ${idle("first")}`, 30000);
  ok("HN-no-program", await seen(`/sagebrush program/.test(${word("hnb-warn")})`, 20000), "a host without the program: said, with what to do", await ev(`[${word("hnb-warn")}, ${out("first")}]`));
  const button = (t) => `[...document.querySelectorAll('#artifacts .hnb-warn button')].find((b) => b.textContent.startsWith(${JSON.stringify(t)}))`;
  ok("HN-install-offer", await ev(`!!${button("Install it (")} && !!${button("Run in this browser")}`), "…installing it offered, and running here", await ev(word("hnb-warn")));
  ok("HN-install-asks", H.kernels.install(false).state === "none", "…nothing installed before the person says so");
  await shot("install");
  there = true;
  await press(button("Install it ("));
  await onHost(() => H.kernels.install(false).state === "installed", 30000);
  ok("HN-install", await seen(`!document.querySelector('#artifacts .hnb-warn:not([hidden])')`, 30000) && H.kernels.install(false).state === "installed", "Install it: the program is on the host", await ev(word("hnb-warn")));
  await run("first");
  ok("HN-install-run", await seen(`${out("first")}.trim() === "proj only-on-the-host" && ${idle("first")}`, 60000), "…and cells run there", await ev(out("first")));
  await restart({}, true);
  await sleep(4000);
  await run("first");
  ok("HN-old", await seen(`/older Sagebrush host.*update it/.test(${word("hnb-warn")})`, 30000), "a host too old for notebooks: said", await ev(`[${word("hnb-warn")}, ${out("first")}]`));
  await shot("old");
  const offer = `[...document.querySelectorAll('#artifacts .hnb-warn button')].find((b) => b.textContent === "Run in this browser")`;
  ok("HN-old-offer", await ev(`!!${offer}`), "…and Run in this browser offered");
  await press(offer);
  await run("where");
  ok("HN-old-here", await seen(`${out("where")}.trim() === "sees it: False" && ${idle("where")}`, 60000), "…which runs it here", await ev(out("where")));

  // ---- closing the notebook ends its kernel
  await restart({});
  await sleep(4000);
  await more("runon");
  await run("first");
  await onHost(() => H.kernels.count() === 1, 30000);
  // (the cells that depend on it have run too: with one running, closing asks first)
  await until(`${idle("first")} && ${out("first")}.trim() === "proj only-on-the-host"`, 30000);
  for (let quiet = 0; quiet < 10; await sleep(100)) quiet = (await ev(`!!${nb}.querySelector('.cell.running, .cell.queued')`)) ? 0 : quiet + 1;
  const record = await ev(`JSON.stringify({ ...localStorage })`);
  const close = `document.querySelector('#artifacts .pane-head [data-tab] .tab-x, #artifacts .pane-head .tab-x, #artifacts .pane-head [aria-label^="Close"]')`;
  await press(close);
  ok("HN-close", await onHost(() => H.kernels.count() === 0), "closing the notebook ends its kernel", H.kernels.count());

  // ---- opened while another tab has its kernel, and closed before it's shown (it waits a moment for that kernel): the
  //      file isn't touched. (The other tab: this page's own hold of the kernel's lock, and its record put back)
  const hostKernels = Object.entries(JSON.parse(record)).find(([, v]) => v.includes("run.ipynb") && v.includes('"kernels"'));
  const held = hostKernels && Object.values(JSON.parse(hostKernels[1])).flatMap((k) => k.kernels ?? []).map((k) => k.id);
  ok("HN-held", held?.length === 1, "(this browser's record of its kernel)", hostKernels);
  await until(`!${nb}`, 10000);
  await ev(`Promise.all(${JSON.stringify(held)}.map((id) => new Promise((got) => void navigator.locks.request("sb-host-kernel:" + id, () => (got(true), new Promise(() => {}))))))`);
  const whole = readFileSync(file, "utf8");
  for (const wait of [0, 150, 350]) {
    await ev(`(localStorage.setItem(${JSON.stringify(hostKernels[0])}, ${JSON.stringify(hostKernels[1])}), true)`);
    // (the component is made, empty, and then waits: closed that many ms later)
    const early = await ev(`new Promise((done) => {
      ${row("run.ipynb")}.click();
      const t0 = Date.now(), t = setInterval(() => {
        const n = ${nb};
        if (Date.now() - t0 > 20000) { clearInterval(t); done("never made"); }
        if (!n?.childElementCount) return;
        clearInterval(t);
        setTimeout(() => { const shown = !!${cell("first")}; ${close}.click(); done(shown ? "shown already" : "early"); }, ${wait});
      }, 5);
    })`);
    const gone = await seen(`!${nb}`, 10000);
    await sleep(700);
    ok(`HN-close-early-${wait}`, early === "early" && gone && readFileSync(file, "utf8") === whole, `closed ${wait} ms into the wait for a kernel another tab has: the file is as it was`, { early, gone, file: readFileSync(file, "utf8").slice(0, 200) });
    if (readFileSync(file, "utf8") !== whole) writeFileSync(file, whole);
  }
  await ev(`(localStorage.setItem(${JSON.stringify(hostKernels[0])}, ${JSON.stringify(hostKernels[1])}), true)`);
  await show();
  await sleep(1000);
  ok("HN-close-early-open", readFileSync(file, "utf8") === whole && (await ev(`${nb}.querySelectorAll(".cell").length`)) >= Object.keys(CODE).length - 1, "…and opened again, it's all there");
  ok("HN-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 900));
} finally {
  try { H.stop(); } catch {}
  RL.close();
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
