// ci: web-artifacts-hosts.1 order=10 runner=bun chrome
// A notebook of a paired host in the Agents page's next UI, run on that host (page/host-kernel.ts), in headless Chrome
// against the assembled host (host/src/main.ts) and the built sagebrush program (build/cli/pyjs.cjs). A cell runs in the
// notebook's folder on the host, and what it prints is saved to the host's file. Stop interrupts it and keeps its
// variables. A connection that drops while a cell runs loses none of its output and runs nothing twice. A reloaded page
// has its kernel again, with its variables. "Run in this browser" ends the kernel there and runs here, and back again.
// Closing the notebook ends its kernel. A host too old for notebooks, or without the program, is said, and the notebook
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
  long: `import time as t1\nfor i1 in range(600):\n    t1.sleep(0.1)`,
  after: `print("x is", x)`,
  ticks: `import time as t2\nfor i2 in range(30):\n    print("t%d;" % i2, end="", flush=True)\n    t2.sleep(0.1)`,
  where: `import os.path as p3\nprint("sees it:", p3.exists("secret.txt"))`,
  z1: `z = 1`,
  z3: `print("z is", z)`,
  z2: `z = 2`,
  bad: `w = 5\nopen("bad.txt", "a").write("b")\nraise ValueError("half done")`,
  dep: `print("w is", w)`,
  wait: `import os.path as p5, time as t5\nwhile not p5.exists("go" + str(p5.getsize("turn.txt"))): t5.sleep(0.05)`,
  q1: `q = 1`,
  q2: `print("q is", q)`,
  q3: `print("asked")`,
  q4: `print("untouched")`,
  r1: `r = 1`,
  r2: `print("r2 has", r)`,
  r3: `open("r3.txt", "a").write("r")\nprint("r3 has", r)`,
  h1: `h = 1`,
  h2: `open("h.txt", "a").write("h")\nprint("h is", h)`,
};
const file = join(home, "proj", "run.ipynb");
writeFileSync(file, JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1));
// (another: its second cell is prose, whose text is code; and one that another program changes, with one that needs it)
const KINDS = { wait: `import os.path as p6, time as t6\nwhile not p6.exists("go-kinds"): t6.sleep(0.05)`, prose: `open("kinds.txt", "a").write("m")`, e1: `k1 = 1`, e2: `print("k1 is", k1)`, last: `print("the last")` };
const E1_THEIRS = `open("kinds.txt", "a").write("e")\nk1 = 2`;
const kindsFile = join(home, "proj", "kinds.ipynb");
const kinds = (type) => writeFileSync(kindsFile, JSON.stringify({ cells: Object.entries(type === "code" ? { ...KINDS, e1: E1_THEIRS } : KINDS).map(([id, source]) => id === "prose" && type === "markdown" ? { cell_type: type, id, metadata: {}, source } : { cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] }), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1));
kinds("markdown");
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
    // (the page's own workers of the interpreter's script: outside the runner's frame)
    const W = Worker; window.__plain = [];
    window.Worker = class extends W { constructor(u, o) { super(u, o); if (/sagebrush-worker/.test(String(u))) window.__plain.push(String(u)); } };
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

  // ---- Run pressed while another cell runs, and the file changed by another program before its turn: the text nobody
  //      saw isn't run, nor is what needs it, and that's said; the others waiting run
  const unseen = join(home, "proj", "unseen.txt"), sneaky = (k) => `open("unseen.txt", "a").write("x")\n${CODE[k]}`;
  const withText = (t) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(t)})`;
  const wrote = () => { try { return readFileSync(unseen, "utf8"); } catch { return ""; } };
  writeFileSync(join(home, "proj", "turn.txt"), "1");
  await run("r2"); // (with r1 before it, and so r3 after it)
  await until(`${out("r2")}.trim() === "r2 has 1" && ${out("r3")}.trim() === "r3 has 1" && !${nb}.querySelector('.cell.running, .cell.queued')`, 40000);
  const again = () => readFileSync(join(home, "proj", "r3.txt"), "utf8").length, times = again();
  await run("wait");
  await until(`${cell("wait")}.classList.contains("running")`, 20000);
  await run("r1"); // (and r2 and r3 after it)
  await run("q3");
  await run("q2"); // (and q1 before it)
  await run("q4");
  await sleep(1000);
  inFile((l) => l.map((c) => { const k = ["q1", "q3", "r2"].find((x) => isCell(x)(c)); return k ? { ...c, source: sneaky(k) } : c; }));
  // (shown in place, or asked about first: while a cell runs the page may have something unsaved)
  const reload = `[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`, both = `!!${withText(sneaky("q3"))} && !!${withText(sneaky("q1"))} && !!${withText(sneaky("r2"))}`;
  await until(`!!${reload} || (${both})`, 15000);
  if (await ev(`!!${reload}`)) await press(reload);
  await until(both, 15000);
  writeFileSync(join(home, "proj", "go1"), "");
  ok("HN-waiting-others", await seen(`${out("q4")}.trim() === "untouched"`, 20000), "a waiting Run whose cell nobody changed runs", await ev(out("q4")));
  await sleep(1500);
  const says = (t) => ev(`${withText(t)}?.innerText ?? ""`);
  ok("HN-waiting", wrote() === "" && !(await ev(out("q2"))), "a cell whose text another program changed while its Run waited isn't run, nor is one that needs it", [wrote(), await ev(out("q2"))]);
  ok("HN-waiting-after", /not run: changed in the file after you pressed Run/.test(await says(sneaky("r2"))) && (await ev(`${withText(sneaky("r2"))}.classList.contains("stale")`)) && again() === times + 1 && !(await ev(`${cell("r3")}.classList.contains("stale")`)), "…nor one that runs after it as it needs it; another that does, unchanged, is run again", [await says(sneaky("r2")), await ev(`${cell("r3")}.className`), times, again()]);
  ok("HN-waiting-said", /changed in the file after you pressed Run/.test(await says(sneaky("q3"))) && /a cell it needs changed in the file after you pressed Run/.test(await says(CODE.q2)), "…and that's said", [await says(sneaky("q3")), await says(CODE.q2)]);
  await shot("waiting");
  await press(`${withText(sneaky("q3"))}.querySelector('.runb')`);
  ok("HN-waiting-again", await onHost(() => wrote() === "x"), "…till Run is pressed with that text shown", wrote());

  // ---- Stop
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1200); // (a click just after the button became Stop isn't one: stop-guard.js)
  await run("long");
  ok("HN-stop", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 10000), "Stop interrupts the cell", await ev(out("long")));
  await run("after");
  ok("HN-stop-kept", await seen(`${out("after")}.trim() === "x is 41"`, 10000), "…its variables kept", await ev(out("after")));

  // (the connection gone as Stop is pressed: the kernel isn't ended for not answering, and the Stop comes once that's back)
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1200);
  const interrupt = H.kernels.interrupt;
  H.kernels.interrupt = () => new Promise(() => {});
  await ev(`(${cell("long")}.querySelector('.runb').click(), __cut(true), true)`);
  await until(`/reconnecting/.test(${word("hnb-link")})`, 10000);
  await sleep(2500);
  H.kernels.interrupt = interrupt;
  await ev(`__cut(false)`);
  ok("HN-stop-dropped", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 40000), "Stop as the connection drops: the cell stops once it's back", await ev(out("long")));
  await run("after");
  ok("HN-stop-dropped-kept", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 10000) && H.kernels.count() === 1, "…its variables kept", await ev(out("after")));

  // (a host that answers the Stop only after a while, asleep say: the same, though what would end the kernel gets there)
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1200);
  let stops = 0;
  H.kernels.interrupt = async (...a) => { stops++; await sleep(4000); return interrupt.apply(H.kernels, a); };
  const kernelWas = H.kernels.list({ device: "" }).kernels.map((k) => k.id).join();
  await run("long");
  ok("HN-stop-slow", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 20000) && stops === 1, "Stop while the host doesn't answer: the cell stops once it does", [stops, await ev(out("long"))]);
  H.kernels.interrupt = interrupt;
  await run("after");
  ok("HN-stop-slow-kept", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 10000) && H.kernels.list({ device: "" }).kernels.map((k) => k.id).join() === kernelWas, "…its variables kept, in the same kernel", await ev(out("after")));

  // (…and one that answers in time, whose cell takes a second more to stop)
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1200);
  H.kernels.interrupt = async (...a) => { await sleep(1600); setTimeout(() => interrupt.apply(H.kernels, a), 1000); return {}; };
  await run("long");
  ok("HN-stop-late", await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 20000), "Stop answered after a while, the cell stopping a second later: its two seconds are from the answer", await ev(out("long")));
  H.kernels.interrupt = interrupt;
  await run("after");
  ok("HN-stop-late-kept", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 10000) && H.kernels.list({ device: "" }).kernels.map((k) => k.id).join() === kernelWas, "…its variables kept, in the same kernel", await ev(out("after")));

  // ---- the connection dropped while a cell runs
  await run("ticks");
  await until(`/t3;/.test(${out("ticks")})`, 10000);
  await ev(`__cut(true)`);
  ok("HN-drop-said", await seen(`/reconnecting to lab box/.test(${word("hnb-link")})`, 10000), "the connection dropped while a cell runs: said", await ev(word("hnb-link")));
  await shot("away");
  await sleep(3000);
  await ev(`__cut(false)`);
  const ticks = Array.from({ length: 30 }, (_, i) => `t${i};`).join("");
  ok("HN-drop-kept", await seen(`${out("ticks")}.trim() === ${JSON.stringify(ticks)} && ${idle("ticks")}`, 40000), "…back again: all it printed is there, once", await ev(out("ticks")));
  // (run while it's away: it waits, then runs once)
  await ev(`__cut(true)`);
  await until(`/reconnecting/.test(${word("hnb-link")})`, 10000);
  await run("where");
  await sleep(500);
  await ev(`__cut(false)`);
  ok("HN-drop-queued", await seen(`${out("where")}.trim() === "sees it: True"`, 40000), "a cell run while it's away runs when it's back", await ev(out("where")));

  // (away for longer: it takes no typing then, and says so where "Saved" is, nothing else moving; also on a narrow pane)
  for (const [at, width] of [["", 1600], ["-narrow", 390]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(`!!${nb} && /^Saved in lab box$/.test(${word("hnb-saved")})`, 15000);
    // (the result of the cell run last is in the file: written half a second after it ends)
    for (let was = "", since = Date.now(); Date.now() - since < 1500; await sleep(50)) { const now = readFileSync(file, "utf8"); if (now !== was) { was = now; since = Date.now(); } }
    const places = () => ev(`JSON.stringify([document.querySelector("#artifacts .hnb-saved").offsetTop, document.querySelector("#artifacts .hnb-saved").offsetHeight])`), was = await places();
    const locked = `${cell("first")}.querySelector("textarea").readOnly`;
    await ev(`__cut(true)`);
    ok(`HN-away${at}`, (await seen(`/^Read only while lab box is away$/.test(${word("hnb-saved")}) && ${locked}`, 20000)) && (await places()) === was, "its host away: the notebook says it's read only now, in the same place", [await ev(word("hnb-saved")), await ev(locked), was, await places()]);
    ok(`HN-away${at}-nothing`, !(await seen(`/Not saved/.test(document.querySelector("#artifacts").innerText)`, 1500)), "…nothing was typed, so nothing is said not to be saved", await ev(`document.querySelector("#artifacts").innerText.match(/.*Not saved.*/)?.[0] ?? ""`));
    await shot(`away${at}`);
    await ev(`__cut(false)`);
    ok(`HN-away${at}-back`, await seen(`/^Saved in lab box$/.test(${word("hnb-saved")}) && !${locked}`, 40000), "…back: it takes typing again, and says it's saved", [await ev(word("hnb-saved")), await ev(locked)]);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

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
  await until(`/Saved in lab box/.test(${word("hnb-saved")})`); // (and the page knows it: else it keeps the text, and asks)
  await send("Page.navigate", { url: "about:blank" });
  await sleep(500);
  const nbf = JSON.parse(readFileSync(file, "utf8")), at = (k) => nbf.cells.findIndex((c) => [c.source].flat().join("") === CODE[k]);
  nbf.cells.splice(at("z3"), 0, ...nbf.cells.splice(at("z2"), 1));
  writeFileSync(file, JSON.stringify(nbf, null, 1));
  await go(`${origin}/agents/?speed=20`);
  if (!(await seen(`!!${nb} && !!${cell("first")}`, 8000))) await show();
  await seen(`/idle/.test(${word("hnb-kstate")})`, 15000);
  // (both are dimmed till it's known which cells use which: then one of them is)
  ok("HN-order", await seen(`${cell("z3")}.classList.contains("stale") && !${cell("after")}.classList.contains("stale")`, 10000), "a cell that would use another cell's variable now isn't up to date; one that wouldn't is", [await isStale("z3"), await isStale("after")]);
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
  const inFrame = await ev(`[document.querySelectorAll('iframe[sandbox="allow-scripts"][src$="/runner/"]').length, window.__plain.length]`);
  ok("HN-here-frame", inFrame[0] === 1 && inFrame[1] === 0, "…in the runner's frame, no worker of the page's own", inFrame);
  ok("HN-here-only", H.kernels.count() === 0, "…and nothing runs there");
  // (what a cell writes here isn't in the host's folder: said, and where to find it; the cell then fails, without the host's files)
  const runs0 = readFileSync(join(home, "proj", "runs.txt"), "utf8"), note = `(${cell("first")}.querySelector(":scope > .nb-written")?.textContent ?? "")`;
  ok("HN-here-quiet", (await ev(`${nb}.querySelectorAll(".nb-written").length`)) === 0, "a cell that wrote no file, or wrote it on the host, says nothing of files");
  await run("first");
  ok("HN-here-written", await seen(`/^runs\.txt is only in this page, not in lab box: it's gone when the notebook is closed or the page is loaded again\. To keep files, download them from ⋯, Python's files\.$/.test(${note})`, 60000) && readFileSync(join(home, "proj", "runs.txt"), "utf8") === runs0, "…a file it writes here is only in this page: said under the cell, with how to keep it", await ev(note));
  await more("runon");
  await until(`/Runs on lab box/.test(${word("hnb-where")})`);
  await run("after");
  // (what it wrote there, not what the cell shows: that's from before till it runs)
  await onHost(() => readFileSync(join(home, "proj", "runs.txt"), "utf8") !== before1, 60000);
  ok("HN-there-again", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 60000) && readFileSync(join(home, "proj", "runs.txt"), "utf8") === before1 + "+", "Run on lab box: a new kernel there, which runs the cell that makes x again", [await ev(out("after")), before1, readFileSync(join(home, "proj", "runs.txt"), "utf8")]);
  await run("first");
  ok("HN-there-run", await seen(`${out("first")}.trim() === "proj only-on-the-host" && ${idle("first")}`, 20000) && H.kernels.count() === 1, "…which runs its cells", await ev(out("first")));
  ok("HN-there-written", (await ev(`${nb}.querySelectorAll(".nb-written").length`)) === 0, "…and what it wrote is on the host: nothing says any more that it's only in this page", await ev(note));

  // ---- a host too old for notebooks, then one without the program: said, and run here if the person says so
  const restart = async (o, old = false) => {
    const p = H.transport.loopbackPort, reg = VerbTable.prototype.register;
    H.stop();
    if (old) VerbTable.prototype.register = function (v) { if (!v.name.startsWith("kernel.")) return reg.call(this, v); };
    try { H = startHost({ ...hostOpts, port: p, ...o }); } finally { VerbTable.prototype.register = reg; }
  };
  // (the program its release address has: a small one that runs the built sagebrush)
  let there = false, other = "";
  // (a sagebrush there that is another program, or one from before notebooks: it ends at once, and the right one is offered.
  //  There before the host is back: the page asks about notebooks there as soon as it is)
  const wrong = join(home, "old-sagebrush");
  writeFileSync(wrong, "#!/bin/sh\necho 'The sagebrush command.' >&2\nexit 2\n", { mode: 0o755 });
  other = wrong;
  const pin = release(STUB_VERSION);
  await restart({ kernels: { command: () => (other ? [other] : there ? sagebrushCommand(hostOpts.dir, {}, () => null, home) : null), program: { pinned: pin.pinned, url: pin.url } } });
  ok("HN-ended", await seen(`/ended|isn't running/.test(${word("hnb-kstate")} + ${word("hnb-warn")} + ${pane}.innerText) || /error/.test(${word("hnb-kstate")})`, 30000), "the host restarted: its kernel is gone, and that's shown", await ev(word("hnb-kstate")));
  await sleep(1000);
  // (asked in a window in the middle, the cell waiting under it: no error in the cell, nothing moved)
  const dlg = `document.querySelector("dialog.nb-ask[open]")`, dsays = `(${dlg}?.innerText ?? "")`, dbutton = (t) => `[...(${dlg}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.startsWith(${JSON.stringify(t)}))`;
  const top = () => ev(`${cell("first")}.getBoundingClientRect().top`), boxes = () => ev(`[...document.querySelectorAll('#artifacts .hnb-line, #artifacts .hnb-bar, #artifacts .hnb-line > *, #artifacts .sbnb > *')].map((e) => [e.className, Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().height), e.innerText?.slice(0, 40)])`), top0 = await top(), boxes0 = await boxes();
  await run("first");
  ok("HN-wrong-program", await seen(`/Set up notebooks on lab box/.test(${dsays}) && /can't run notebooks/.test(${dsays}) && !!${dbutton("Install and run (")}`, 20000), "a sagebrush there that can't run notebooks: the right one offered, in a window", await ev(`[${dsays}, ${word("hnb-warn")}, ${out("first")}]`));
  ok("HN-ask-quiet", !(await ev(`/rror|Not run/.test(${out("first")})`)) && !(await ev(word("hnb-warn"))) && Math.abs((await top()) - top0) < 1 && !(await ev(idle("first"))), "…the cell waits: no error, nothing moved", [await ev(word("hnb-warn")), await ev(`${cell("first")}?.className`), await ev(out("first")), top0, await top(), boxes0, await boxes()]);
  await press(dbutton("Cancel"));
  ok("HN-ask-cancel", await seen(`!${dlg} && ${idle("first")} && /Not run\\./.test(${out("first")})`, 10000), "Cancel: the cell isn't run, and says so", await ev(out("first")));
  // (another chat shown before the host has said so: no window over that one, and the cell says it when its chat is back)
  writeFileSync(wrong, "#!/bin/sh\nsleep 4\necho 'The sagebrush command.' >&2\nexit 2\n", { mode: 0o755 });
  const chatNow = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const newChat = async (text) => {
    const was = await chatNow();
    await press(`document.querySelector("#new")`);
    if (await seen(`!!document.querySelector(".new-menu")`, 1500)) await press(`[...document.querySelectorAll(".new-menu button")].find((b) => /^In this browser/.test(b.innerText))`);
    await until(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)}`, 5000);
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    return chatNow();
  };
  const mine = await newChat("beside the notebook");
  await show();
  await run("first");
  ok("HN-ask-runs", await seen(`!${idle("first")} && !/Not run/.test(${out("first")})`, 2000), "(a cell that waits for the host)", await ev(`[${cell("first")}?.className, ${out("first")}]`));
  await newChat("another");
  const early = await ev(`!!document.querySelector("dialog[open]")`), late = await seen(`!!document.querySelector("dialog[open]")`, 8000);
  ok("HN-ask-elsewhere", !early && !late, "the program asked for as another chat is shown: no window over that chat", [early, late]);
  await press(`[...document.querySelectorAll("#threads .thread")].find((b) => b.dataset.thread === ${JSON.stringify(mine)})`);
  await until(`!!${nb}`);
  ok("HN-ask-back", await seen(`!${dlg} && ${idle("first")} && /Not run\\./.test(${out("first")})`, 10000), "…and its chat back: the cell wasn't run, and says so", await ev(`[${dsays}, ${out("first")}]`));
  other = "";
  await run("first");
  ok("HN-no-program", await seen(`/needs a small program/.test(${dsays}) && !!${dbutton("Install and run (")} && !!${dbutton("Run in this browser")}`, 20000), "a host without the program: the same window, with Run in this browser", await ev(`[${dsays}, ${out("first")}]`));
  ok("HN-install-asks", H.kernels.install(false).state === "none", "…nothing installed before the person says so");
  await shot("install");
  there = true;
  await press(dbutton("Install and run ("));
  ok("HN-install", await onHost(() => H.kernels.install(false).state === "installed", 30000), "Install and run: the program is on the host", await ev(dsays));
  ok("HN-install-run", await seen(`!${dlg} && ${out("first")}.trim() === "proj only-on-the-host" && ${idle("first")}`, 60000), "…and the cell runs by itself", await ev(`[${dsays}, ${out("first")}]`));
  await restart({}, true);
  await sleep(4000);
  await run("where");
  ok("HN-old", await seen(`/older Sagebrush host.*update it/.test(${dsays}) && !!${dbutton("Run in this browser")}`, 30000), "a host too old for notebooks: said, and Run in this browser offered", await ev(`[${dsays}, ${word("hnb-warn")}, ${out("where")}]`));
  await shot("old");
  // (the cell that waits changed by another program meanwhile: not run here either, till Run is pressed on it)
  const write = (source) => { const j = JSON.parse(readFileSync(file, "utf8")); j.cells.find((c) => c.id === "where").source = source; writeFileSync(file, JSON.stringify(j, null, 1)); };
  const taken = async (text) => { await until(`!!${reload} || !!${withText(text)}`, 15000); if (await ev(`!!${reload}`)) await press(reload); await until(`!!${withText(text)}`, 15000); };
  const changed = CODE.where + "  # changed there";
  write(changed);
  await taken(changed);
  await press(dbutton("Run in this browser"));
  ok("HN-old-changed", await seen(`/not run: changed in the file after you pressed Run/.test(${withText(changed)}?.innerText)`, 20000) && !(await seen(`/sees it: False/.test(${withText(changed)}?.querySelector(".out")?.innerText)`, 3000)), "…a cell changed in the file while it waited isn't run here, and that's said", await ev(`${withText(changed)}?.innerText`));
  await sleep(1000);
  write(CODE.where);
  await taken(CODE.where);
  await run("where");
  ok("HN-old-here", await seen(`${out("where")}.trim() === "sees it: False" && ${idle("where")}`, 60000), "…which runs the cell here", await ev(out("where")));

  // ---- closing the notebook ends its kernel
  await restart({});
  await sleep(4000);
  await more("runon");
  // (a cell that goes on after the Stop was answered: two seconds later its kernel is started anew)
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 60000);
  await sleep(1200);
  const lastWas = H.kernels.list({ device: "" }).kernels.map((k) => k.id).join();
  H.kernels.interrupt = async () => { await sleep(3000); return {}; };
  await run("long");
  ok("HN-stop-hard", await seen(`/the interpreter was restarted/.test(${out("long")}) && !${cell("long")}.classList.contains("running")`, 15000) && await onHost(() => !H.kernels.list({ device: "" }).kernels.some((k) => lastWas.includes(k.id))), "a cell that doesn't stop once the host has answered: its kernel is started anew", await ev(out("long")));
  H.kernels.interrupt = interrupt;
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

  // ---- Run all waiting behind a cell, and meanwhile another program changes a cell in the file, and makes prose a code
  //      cell, its text the same: neither is run, nor is what needs the changed one
  const kind = (k) => withText(KINDS[k]), kindOut = (k) => `(${kind(k)}?.querySelector('.out')?.innerText ?? "")`;
  await press(row("kinds.ipynb"));
  await until(`!!${nb} && !!${kind("last")}`, 20000);
  ok("HN-kind-prose", await ev(`${kind("prose")}?.classList.contains("markdown")`), "(a cell of prose)", await ev(`${nb}.innerText`));
  await press(`${kind("wait")}.querySelector('.runb')`);
  await until(`${kind("wait")}.classList.contains("running")`, 40000);
  await press(`${nb}.closest('.hnb, #artifacts').querySelector('[data-nb="runall"]')`);
  await sleep(1000);
  kinds("code");
  const codeNow = `!!${kind("prose")} && !${kind("prose")}.classList.contains("markdown") && !!${withText(E1_THEIRS)}`;
  await until(`!!${reload} || (${codeNow})`, 15000);
  if (await ev(`!!${reload}`)) await press(reload);
  await until(codeNow, 15000);
  writeFileSync(join(home, "proj", "go-kinds"), "");
  ok("HN-kind-others", await seen(`${kindOut("last")}.trim() === "the last"`, 20000), "Run all runs the cells that were code", await ev(kindOut("last")));
  await sleep(1500);
  const wroteKinds = () => { try { return readFileSync(join(home, "proj", "kinds.txt"), "utf8"); } catch { return ""; } };
  ok("HN-kind", wroteKinds() === "" && /changed in the file after you pressed Run/.test(await ev(`${kind("prose")}.innerText`)), "prose made code in the file while Run all waited isn't run, and that's said", [wroteKinds(), await ev(`${kind("prose")}?.innerText`)]);
  ok("HN-all-changed", !(await ev(kindOut("e2"))) && /not run: changed in the file after you pressed Run/.test(await says(E1_THEIRS)) && /not run: a cell it needs changed in the file after you pressed Run/.test(await says(KINDS.e2)), "…nor is a cell whose text was changed, nor one that needs it", [await says(E1_THEIRS), await says(KINDS.e2)]);
  await press(`${kind("prose")}.querySelector('.runb')`);
  ok("HN-kind-again", await onHost(() => wroteKinds() === "m"), "…till Run is pressed on it as code", wroteKinds());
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
