// ci: web-artifacts-hosts.1 order=15 runner=bun chrome
// The code of a .tex of a paired host, in the LaTeX editor of the Agents page, run on that host (page/tex-kernel.ts,
// web/latex/there.ts), in headless Chrome against the assembled host (host/src/main.ts) and the built sagebrush program
// (build/cli/pyjs.cjs). It runs only at the person's own Run: nothing is started there when a document is opened, typed in,
// changed on disk, presented or loaded again. A Run is in the document's folder there, its results beside the document, a
// picture it wrote in the preview, its widgets live. Stop ends it and what follows runs. A connection that drops while it
// runs loses nothing. A page loaded again says that its Run was ended, and none goes on. "Runs on NAME" switches to this
// browser and back. A host too old for it: it runs in this browser, and that's said. Closing the document ends its kernel.
//   pnpm run build && SAGEBRUSH_AGENTS=1 bun web/build.ts && node scripts/build-cli.mjs   (in that order: the program holds the page)
//   CHROME=google-chrome bun web/agents/test-agents-host-tex.mjs      (SB_SAGEBRUSH: another sagebrush command;
//     quiet, press, two, frame, run, stop, here, install or old after it: only that part)
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { sagebrushCommand } from "../../host/src/kernels/kernels.ts";
import { fakeRelease } from "../../host/test/fake-release.mjs";
import { MADE_CHANNEL } from "../workspace/agent-made-tex.ts";
import { VerbTable, VerbError } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", join(here, "..", "..", "build", "cli", "pyjs.cjs")]);

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hosttex-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-")), at = (n) => join(home, "proj", n);
mkdirSync(join(home, "proj"), { recursive: true });
const tex = (words) => `\\documentclass{article}\n\\begin{document}\n${words}\n\\end{document}\n`;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const RUN = tex(`\\begin{sagesilent}
import os, base64, helper
f = open("ran.txt", "a"); f.write("r"); f.close()
f = open("made.png", "wb"); f.write(base64.b64decode("${PNG}")); f.close()
\\end{sagesilent}
Helper \\sage{helper.v}, folder \\sage{len(os.path.basename(os.getcwd()))}, power \\sage{2^70}.
\\includegraphics{made.png}
\\begin{sageblock}
@interact
def _(n=slider(1, 9, 1, default=2)):
    print("times", n*1000)
\\end{sageblock}`);
writeFileSync(at("run.tex"), RUN);
writeFileSync(at("helper.py"), "v = 4711\n");
writeFileSync(at("long.tex"), tex(`First \\sage{6*7}.
\\begin{sagesilent}
import os, time
f = open("long.txt", "a"); f.write("l"); f.close()
while not os.path.exists("go"): time.sleep(0.05)
\\end{sagesilent}
Last \\sage{6*8}.`));
writeFileSync(at("whose.tex"), tex("The whose \\sage{6*7}."));
writeFileSync(at("whose2.tex"), tex("The whose \\sage{6*7}."));
writeFileSync(at("whose3.tex"), tex("The whose \\sage{6*7}."));
writeFileSync(at("talk.tex"), "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{One}\nValue \\sage{open('talk.txt', 'a').write('t') + 2^71}\n\\end{frame}\n\\end{document}\n");
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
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
  // (Run's code, as it's fetched: held here while `held` is a list)
  let held = null;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Fetch.requestPaused") (held ? held.push(m.params.requestId) : cdp.send(JSON.stringify({ id: ++n, method: "Fetch.continueRequest", params: { requestId: m.params.requestId } })));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  const there = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (f()) return true; return false; };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  // (the page's network, cut by __cut(true): its sockets closed, and new ones refused till __cut(false); and what it asks of
  //  the pages about running a document by itself)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const WS = WebSocket, open = new Set(); let off = false;
    window.WebSocket = class extends WS { constructor(u, p) { super(off ? "ws://127.0.0.1:9/" : u, p); open.add(this); this.addEventListener("close", () => open.delete(this)); } };
    window.__cut = (on) => { off = on; if (on) for (const s of open) s.close(); return true; };
  })()` });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };

  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const named = (name) => `${shown}?.querySelector('.place-name')?.textContent === ${JSON.stringify(name)}`;
  /** the .tex shown in the pane: its frame's page, and what it was read as */
  const page = `${shown}?.querySelector('iframe.tex-frame')?.contentWindow`, src = `${page}?.document.querySelector('.tex-page .tex-src')`;
  const pair = async () => {
    await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await press(`document.querySelector('dialog[open] .sb-yes')`);
    await until(`!!${row("proj")}`);
    await press(row("proj"));
    await until(`!!${row("run.tex")}`);
  };

  const read = (n) => { try { return readFileSync(at(n), "utf8"); } catch { return ""; } };
  const q = (sel) => `${page}?.document.querySelector(${JSON.stringify(sel)})`;
  const status = `(${q(".tex-status")}?.textContent ?? "")`, where = q(".tex-where"), runB = q(".tex-head .tex-run");
  const text = `(${q(".tex-preview")}?.textContent.replace(/[\\s,\u2009]/g, "") ?? "")`;
  const idle = `${runB}?.hidden === false && ${runB}.textContent === "Run"`;
  const open = async (name, word) => { await press(row(name)); await until(`${named(name)} && ${JSON.stringify(word)} && ${src}?.value.includes(${JSON.stringify(word)}) && !${src}.readOnly && ${idle}`, 30000); };
  // (typed, or the test stops: a text that's read only for a moment takes nothing)
  const type = async (before, words) => { if (!(await typed(before, words))) throw new Error(`"${words}" wasn't typed`); };
  const typed = (before, words) => ev(`(() => { const t = ${src}; t.focus(); const i = t.value.indexOf(${JSON.stringify(before)}); t.setSelectionRange(i, i); return ${page}.document.execCommand("insertText", false, ${JSON.stringify(words)}); })()`);
  const kernels = () => H.kernels.count();
  const quiet = async (id, msg, f) => { await sleep(2500); ok(id, kernels() === 0 && !existsSync(at(f)), msg, [kernels(), read(f), await ev(status).catch(() => null)]); };
  /** a Run pressed, and over */
  const run = async (ms = 90000) => { await press(runB); await sleep(100); return seen(idle, ms); };

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await pair();
  // (another page of this browser, asked whether a document an agent made may run by itself: never of a host's)
  await ev(`(() => { window.__mayRun = 0; const c = new BroadcastChannel(${JSON.stringify(MADE_CHANNEL)}); c.onmessage = (e) => { if (e.data?.t === "tex-may-run") { window.__mayRun++; c.postMessage({ t: "tex-may-run", id: e.data.id, ok: true }); } }; return true; })()`);

  const mine = (n) => H.kernels.list({ id: "", device: "" }).kernels.filter((k) => k.path.endsWith("/" + n));
  // (what a part before wrote there)
  const clean = () => { for (const f of ["ran.txt", "run.tex.results.json"]) rmSync(at(f), { force: true }); };
  /** what's in sight beside the button of whose rights the code has */
  const whose = `(${q(".tex-whose")}?.getClientRects().length ? ${q(".tex-whose")}.textContent : "")`;
  const WHOSE = "This document's code runs as you on lab box and can use your files there.";
  const part = (name) => !process.argv[2] || process.argv[2] === name;
  if (part("quiet")) {
  // ---- only at the person's own Run
  await open("run.tex", "helper");
  ok("TH-where", await seen(`${where}?.hidden === false && ${where}.textContent === "Runs on lab box"`), "a host's .tex says that its code runs on that host", await ev(`${where}?.textContent`));
  await quiet("TH-opened", "opened, and typeset: nothing runs there", "ran.txt");
  await type("Helper", "My ");
  await there(() => read("run.tex").includes("My Helper"));
  await quiet("TH-typed", "typed in, and saved: nothing runs there", "ran.txt");
  writeFileSync(at("run.tex"), RUN.replace("Helper", "Their Helper"));
  await until(`${src}?.value.includes("Their Helper")`, 20000);
  await quiet("TH-changed", "changed on disk: nothing runs there", "ran.txt");
  ok("TH-made", (await ev(`window.__mayRun`)) === 0, "…and it asks no page whether it may run by itself");
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("run.tex")}`);
  await open("run.tex", "Their Helper");
  await quiet("TH-again", "the page loaded again: nothing runs there", "ran.txt");
  await open("talk.tex", "beamer");
  await until(`${q(".tex-present-btn")}?.hidden === false`);
  await press(q(".tex-present-btn"));
  await quiet("TH-present", "presented: nothing runs there", "talk.txt");

  // ---- Shift+Enter while presenting
  await ev(`(${page}.document.activeElement ?? ${page}.document.body).dispatchEvent(new (${page}.KeyboardEvent)("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }))`);
  ok("TH-present-run", (await there(() => read("talk.txt") === "t", 90000)) && (await seen(`[...${page}.document.querySelectorAll(".tex-present, .tex-presenter, .tex-slides, body > *")].some((e) => e.textContent.replace(/[\\s,\u2009]/g, "").includes("2361183241434822606849"))`, 20000)), "Shift+Enter while presenting runs it there, and the slide has the value", [read("talk.txt"), await ev(status)]);
  // (its value gone wrong there: the slide says that the Run failed)
  mkdirSync(join(home, "proj", "was")); renameSync(at("talk.txt"), at("was/talk.txt")); mkdirSync(join(home, "proj", "talk.txt"));
  const shift = `(${page}.document.activeElement ?? ${page}.document.body).dispatchEvent(new (${page}.KeyboardEvent)("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }))`;
  await ev(shift);
  ok("TH-present-failed", await seen(`/1 SageTeX item failed/.test(${q(".tp-count")}?.textContent ?? "")`, 30000), "a Run that fails while presenting is said on the slide", await ev(`[${q(".tp-count")}?.textContent, ${status}]`));
  // (whose rights its code has: owed while the slides cover the page, and said beside the button once they have ended)
  ok("TH-present-whose", (await ev(whose)) === "" && !(await ev(`localStorage.getItem("sb-tex-said") ?? ""`)).includes("talk.tex"), "two Runs while presenting: whose rights its code has isn't counted as said behind the slides", await ev(`[${whose}, localStorage.getItem("sb-tex-said")]`));
  await ev(`${page}.document.dispatchEvent(new (${page}.KeyboardEvent)("keydown", { key: "Escape", bubbles: true }))`);
  ok("TH-present-whose-after", (await seen(`${whose} === ${JSON.stringify(WHOSE)}`)) && (await ev(`localStorage.getItem("sb-tex-said") ?? ""`)).includes("talk.tex"), "…it's said once they have ended", await ev(whose));

  }
  if (part("press")) {
  // ---- Run pressed while its code is still being fetched (the first Run of a page): only what was pressed runs there
  // (asked for again by each page, never taken from the browser's cache: only what's asked for can be held)
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-latex-run.js*" }] });
  const fresh = async () => { held = null; await go(`${origin}/agents/?speed=20`); await until(`!!${row("run.tex")}`); await open("run.tex", "Helper"); held = []; };
  const loading = () => there(() => held.length > 0, 10000);
  const release = async () => { const l = held; held = null; for (const requestId of l) await send("Fetch.continueRequest", { requestId }); };
  const none = () => kernels() === 0 && !existsSync(at("ran.txt"));
  await fresh();
  await press(runB);
  const h1 = await loading();
  await type("Helper", "Another ");
  await release();
  ok("TH-press-text", h1 && (await seen(`/Not run: the document changed after you pressed Run/.test(${status})`)) && (await sleep(2500), none()), "Run pressed, and the text changed before it was sent: nothing runs there, and that's said", [h1, await ev(status), kernels(), read("ran.txt")]);
  await fresh();
  await press(where);
  await press(runB);
  const h2 = await loading();
  await press(where);
  await release();
  ok("TH-press-where", h2 && (await seen(`/^Ran /.test(${status})`, 90000)) && none() && (await ev(`${where}.textContent`)) === "Runs in this browser", "Run pressed in this browser, and the place clicked before it began: it runs here, and nothing there", [h2, await ev(`[${status}, ${where}.textContent]`), kernels(), read("ran.txt")]);
  // (Shift+Enter just after an edit waits for the preview: the place changed meanwhile, or the text)
  const keyed = (then) => ev(`(() => { const t = ${src}, w = ${page}; t.focus(); w.document.execCommand("insertText", false, " "); t.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })); ${then}; return true; })()`);
  await keyed(`${where}.click()`);
  await sleep(4000);
  ok("TH-press-key", none() && (await ev(`${where}.textContent`)) === "Runs on lab box", "Shift+Enter after an edit, and the place changed to the host before the preview was there: nothing runs", [await ev(`[${status}, ${where}.textContent]`), kernels(), read("ran.txt")]);
  await keyed(`w.document.execCommand("insertText", false, "x")`);
  await sleep(4000);
  ok("TH-press-key-text", none(), "…nor with the text changed", [await ev(status), kernels(), read("ran.txt")]);
  await send("Fetch.disable");
  await send("Network.setCacheDisabled", { cacheDisabled: false });
  }
  if (part("frame")) {
  // ---- the editor's own page loaded again, the page around it as it was: nothing of the one before is taken for its own
  const reframe = async () => { await ev(`(() => { const w = ${page}; w.__old = 1; w.location.reload(); return true; })()`); await until(`${page} && !${page}.__old && ${src}?.value.includes("Helper") && ${idle}`, 30000); };
  await open("run.tex", "Helper");
  await press(runB);
  await until(`${runB}.textContent !== "Run"`);
  await seen(`${runB}.textContent === "Running…"`, 5000);
  await press(runB);
  ok("TH-early-stop", await seen(`${idle} && /Stopped while it was starting/.test(${status})`, 15000), "Stop before the program there is ready: it says so", await ev(status));
  const r0 = read("ran.txt").length;
  await reframe();
  ok("TH-frame-run", (await run()) && (await seen(`/^Ran 5 .* on lab box/.test(${status})`)) && read("ran.txt").length === r0 + 1, "loaded again after that: Run runs it, once", [await ev(status), r0, read("ran.txt")]);
  const id = mine("run.tex").map((k) => k.id).join();
  await reframe();
  ok("TH-frame-ended", id !== "" && (await there(() => mine("run.tex").length === 0)), "loaded again after a Run: the kernel of the one before is ended", mine("run.tex"));
  ok("TH-frame-again", (await run()) && read("ran.txt").length === r0 + 2 && mine("run.tex").length === 1 && mine("run.tex")[0].id !== id, "…and the next Run has one of its own", [await ev(status), read("ran.txt"), mine("run.tex")]);
  await press(where);
  await reframe();
  ok("TH-frame-where", await seen(`${where}?.textContent === "Runs in this browser"`), "the place chosen is still chosen", await ev(`${where}?.textContent`));
  await press(where);
  await until(`${where}?.textContent === "Runs on lab box"`);
  }
  if (part("two")) {
  clean();
  // ---- Run pressed on a document of one host, and one of another host opened while its code is still being fetched
  const home2 = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-"));
  mkdirSync(join(home2, "proj2"));
  writeFileSync(join(home2, "proj2", "b.tex"), tex(`Second \\sage{open("b.txt", "a").write("b")}.`));
  const H2 = startHost({ ...hostOpts, dir: join(home2, ".sagebrush-host"), name: "other box", home: home2, work: join(home2, "work"), port: 0 });
  try {
    const LOC2 = `machine:${H2.transport.keys.id}`, row2 = (name) => row(name).replace(JSON.stringify(LOC), JSON.stringify(LOC2));
    await go(`${origin}/agents/?speed=20#${H2.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await press(`document.querySelector('dialog[open] .sb-yes')`);
    await until(`!!${row2("proj2")}`);
    if (!(await ev(`!!${row2("b.tex")}`))) await press(row2("proj2"));
    await until(`!!${row2("b.tex")} && !!${row("run.tex")}`);
    await open("run.tex", "Helper");
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-latex-run.js*" }] });
    held = [];
    await press(runB);
    const h = await there(() => held.length > 0, 10000);
    await press(row2("b.tex"));
    await until(`${named("b.tex")} && ${src}?.value.includes("Second") && ${idle}`, 30000);
    const l = held; held = null;
    for (const requestId of l) await send("Fetch.continueRequest", { requestId });
    await send("Fetch.disable");
    await send("Network.setCacheDisabled", { cacheDisabled: false });
    ok("TH-two", h && (await there(() => read("ran.txt") === "r" && /4711/.test(read("run.tex.results.json")), 60000)), "Run pressed, and a document of another host opened before it began: it runs on its own host, once", [h, read("ran.txt"), read("run.tex.results.json").slice(0, 200)]);
    await sleep(1500);
    ok("TH-two-other", H2.kernels.count() === 0 && !existsSync(join(home2, "proj2", "b.txt")) && !existsSync(join(home2, "proj2", "ran.txt")) && !existsSync(join(home2, "proj2", "b.tex.results.json")) && mine("run.tex").length === 1 && (await ev(`${idle} && ${where}.textContent === "Runs on other box" && !/^Ran/.test(${status})`)), "…and nothing runs on the other host, of either document", [H2.kernels.count(), mine("run.tex"), await ev(`[${where}.textContent, ${status}]`)]);
    await run();
    ok("TH-two-second", readFileSync(join(home2, "proj2", "b.txt"), "utf8") === "b" && !existsSync(at("b.txt")) && read("ran.txt") === "r", "the other document's own Run is on its host", [status]);
    // (a document of this browser's own, one of each host, and back: each runs where it belongs, whichever ran before it)
    const WHO = (words, there) => tex(`${words} \\sage{${there ? 'open("who.txt", "a").write("w") + ' : ""}100 + int(__import__("os").path.exists("who.tex"))}`);
    writeFileSync(at("who.tex"), WHO("Firsthost", true));
    writeFileSync(join(home2, "proj2", "who.tex"), WHO("Secondhost", true));
    await ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/mine.tex", new TextEncoder().encode(${JSON.stringify(WHO("Thisbrowser", false))})).then(() => true)`);
    const rowMine = `document.querySelector('#side-files-body .ft-row[data-place="browser"][data-path="/mine.tex"]')`;
    if (!(await seen(`!!${rowMine}`, 5000))) await press(`document.querySelector('#side-files-body .ft-row.ft-place[data-place="browser"]')`);
    await until(`!!${rowMine} && !!${row("who.tex")} && !!${row2("who.tex")}`);
    const wrote = () => [at("who.txt"), join(home2, "proj2", "who.txt")].map((f) => (existsSync(f) ? readFileSync(f, "utf8").length : 0)).join();
    const PLACES = { browser: [rowMine, "mine.tex", "Thisbrowser", 100, ""], first: [row("who.tex"), "who.tex", "Firsthost", 102, " on lab box"], second: [row2("who.tex"), "who.tex", "Secondhost", 102, " on other box"] };
    for (const [k, which, want] of [[1, "browser", "0,0"], [2, "first", "1,0"], [3, "browser", "1,0"], [4, "second", "1,1"], [5, "first", "2,1"], [6, "second", "2,2"], [7, "browser", "2,2"]]) {
      const [r, name, word, value, on] = PLACES[which];
      await press(r);
      await until(`${named(name)} && ${src}?.value.includes(${JSON.stringify(word)}) && ${idle}`, 30000);
      await run(120000);
      ok(`TH-places-${k}`, (await seen(`/${word}(${value})+$/.test(${text}) && /^Ran 1 .* s${on}$/.test(${status})`)) && wrote() === want, `${{ browser: "this browser's own document", first: "one host's document", second: "another host's document" }[which]}: its code runs there and nowhere else`, [wrote(), await ev(`[${status}, ${text}]`)]);
    }
  } finally { H2.stop(); if (process.env.KEEP !== "1") rmSync(home2, { recursive: true, force: true }); }
  }
  if (part("run")) {
  clean();
  // ---- Run
  await open("run.tex", "Helper");
  ok("TH-run", (await run()) && (await seen(`/Helper(4711)+,?folder4+,?power.*1180591620717411303424/.test(${text})`)), "Run runs it on the host, in the document's folder there, with a module beside it", await ev(`[${status}, ${text}]`));
  ok("TH-run-said", await ev(`/^Ran 5 .* on lab box/.test(${status})`), "…and says where", await ev(status));
  ok("TH-run-there", read("ran.txt") === "r" && kernels() >= 1, "…once, by a kernel there", [read("ran.txt"), kernels()]);
  const saved = () => { try { return JSON.parse(read("run.tex.results.json")); } catch { return null; } };
  ok("TH-saved", saved()?.items?.length === 5 && saved().items.every((x) => x.s === "ok") && saved().deps?.length === 1 && saved().deps[0][0] === "helper.py" && saved().deps[0][1] === createHash("sha256").update("v = 4711\n").digest("hex"), "its results are beside the document, with the module's own hash", saved());
  ok("TH-picture", await seen(`[...${page}.document.querySelectorAll(".tex-preview img")].some((i) => i.naturalWidth === 1)`), "a picture the code wrote there is in the preview", await ev(`[...${page}.document.querySelectorAll(".tex-preview img")].map((i) => [i.src.slice(0, 40), i.naturalWidth])`));
  const slider = q(`.sageinteract[data-live="1"] input[type="range"]`);
  await until(`!!${slider}`);
  await ev(`(() => { const s = ${slider}; s.value = "7"; s.dispatchEvent(new (${page}.Event)("input", { bubbles: true })); s.dispatchEvent(new (${page}.Event)("change", { bubbles: true })); return true; })()`);
  ok("TH-widget", await seen(`/times 7000/.test(${q(".sageinteract")}?.textContent ?? "")`, 15000), "its widget is live: moved, its function runs there", await ev(`${q(".sageinteract")}?.textContent`));

  // ---- the module changed: imported afresh
  writeFileSync(at("helper.py"), "v = 815\n");
  await sleep(1100);
  ok("TH-module", (await run()) && (await seen(`/Helper(815)+,?folder4/.test(${text})`)) && read("ran.txt") === "rr", "the module changed: the next Run has the new one", await ev(`[${status}, ${text}]`));

  // ---- whose rights its code has: said at the document's first Run there, once
  await open("whose.tex", "whose");
  ok("TH-whose-before", (await ev(whose)) === "", "another document opened: nothing is said yet of whose rights its code has", await ev(whose));
  ok("TH-whose", (await run()) && (await ev(whose)) === WHOSE, "its first Run there says it, beside the button", await ev(`[${whose}, ${status}]`));
  ok("TH-whose-once", (await run()) && (await ev(whose)) === "", "…once: the next Run doesn't", await ev(`[${whose}, ${status}]`));
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("whose.tex")}`);
  await open("whose.tex", "whose");
  ok("TH-whose-reload", (await run()) && (await ev(whose)) === "", "…nor one after the page was loaded again", await ev(`[${whose}, ${status}]`));
  // (open in two tabs before either Run: said in the other one, it isn't said here too)
  await open("whose2.tex", "whose");
  await ev(`new Promise((ok) => { const f = document.createElement("iframe"); f.src = "/robots.txt"; f.onload = () => { const s = f.contentWindow.localStorage, l = JSON.parse(s.getItem("sb-tex-said")); s.setItem("sb-tex-said", JSON.stringify([...l, l.find((x) => x.endsWith("whose.tex")).replace("whose.tex", "whose2.tex")])); setTimeout(() => { f.remove(); ok(true); }, 300); }; document.body.append(f); })`);
  ok("TH-whose-tabs", (await run()) && (await ev(whose)) === "", "…nor one that another tab has said it of meanwhile", await ev(`[${whose}, ${status}]`));
  // (said in the other tab while this one is still being opened: between two steps of the page's answer to the document's frame)
  await ev(`(() => { const real = crypto.subtle.digest; crypto.subtle.digest = async function (how, data) {
    const d = await real.call(this, how, data);
    if (!new TextDecoder().decode(data).endsWith("whose3.tex") || crypto.subtle.digest === real) return d;
    crypto.subtle.digest = real;
    const l = JSON.parse(localStorage.getItem("sb-tex-said"));
    localStorage.setItem("sb-tex-said", JSON.stringify([...l, l.find((x) => x.endsWith("whose.tex")).replace("whose.tex", "whose3.tex")]));
    dispatchEvent(new StorageEvent("storage", { key: "sb-tex-said" }));
    window.__whose3 = true;
    return d;
  }; return true; })()`);
  await open("whose3.tex", "whose");
  ok("TH-whose-opening", (await ev("window.__whose3 === true")) && (await run()) && (await ev(whose)) === "", "…nor one that it has said it of while this tab opens it", await ev(`[${whose}, ${status}]`));

  }
  if (part("stop")) {
  // ---- Stop; then a Run again
  await open("long.tex", "long.txt");
  await press(runB);
  await there(() => read("long.txt") === "l", 60000);
  const had = mine("long.tex").map((k) => k.id).join();
  await sleep(500);
  await press(runB);
  ok("TH-stop", (await seen(idle, 15000)) && (await seen(`/42/.test(${text}) && !/48/.test(${text})`)), "Stop: it ends there, and what ran is kept", await ev(`[${status}, ${text}]`));
  ok("TH-stop-kept", had !== "" && mine("long.tex").map((k) => k.id).join() === had, "…the interpreter there goes on, ready for the next", [had, mine("long.tex")]);
  // (the connection drops while it runs, and the code ends meanwhile)
  await press(runB);
  await there(() => read("long.txt") === "ll", 60000);
  await ev(`__cut(true)`);
  ok("TH-cut", await seen(`/reconnecting to lab box/.test(${status})`, 10000), "the host out of reach while it runs: said at once", await ev(status));
  writeFileSync(at("go"), "");
  await sleep(1500);
  await ev(`__cut(false)`);
  ok("TH-cut-back", (await seen(`${idle} && /First42.*Last48/.test(${text})`, 45000)) && read("long.txt") === "ll", "…and back: its results are there, and nothing ran twice", [read("long.txt"), await ev(`[${status}, ${text}]`)]);
  rmSync(at("go"));

  // ---- the page loaded again while it runs
  await press(runB);
  await there(() => read("long.txt") === "lll", 60000);
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("long.tex")}`);
  await press(row("long.tex"));
  ok("TH-reload", await seen(`/loaded again while the code ran.*run it again/.test(${status})`, 30000), "the page loaded again while it ran: it says to run it again", await ev(status));
  ok("TH-reload-ended", await there(() => mine("long.tex").length === 0), "…and that Run doesn't go on there", mine("long.tex"));

  }
  if (part("here")) {
  // ---- in this browser, and back
  await open("run.tex", "Helper");
  await press(where);
  ok("TH-here", await seen(`${where}.textContent === "Runs in this browser" && /in this browser/.test(${runB}.title)`), "a click on it: it runs in this browser", await ev(`[${where}.textContent, ${runB}.title]`));
  const before = read("ran.txt");
  await run(120000);
  ok("TH-here-run", read("ran.txt") === before && mine("run.tex").length === 0, "…and nothing of it on the host", [before, read("ran.txt"), mine("run.tex"), await ev(status)]);
  await press(where);
  ok("TH-back", (await run()) && read("ran.txt") === before + "r", "…and back on the host", [read("ran.txt"), await ev(status)]);
  ok("TH-kernel", mine("run.tex").length === 1, "one kernel there for it", mine("run.tex"));
  await press(`[...document.querySelectorAll("#artifacts .tab-wrap.on [data-close]")].find((t) => t.offsetParent)`);
  ok("TH-closed", await there(() => mine("run.tex").length === 0), "the document closed: its kernel there is ended", mine("run.tex"));

  }
  if (part("install")) {
  clean();
  // ---- a host without the program: asked in a window at the first Run, not before; no: nothing runs; in this browser; yes
  const RL = await fakeRelease();
  const pin = RL.put("9.8.7", `#!/bin/sh\n[ "$1" = --version ] && { echo "sagebrush 9.8.7"; exit 0; }\nexec ${sagebrushCommand("", { SB_SAGEBRUSH: process.env.SB_SAGEBRUSH }, () => null).map((w) => `'${w.replaceAll("'", "'\\''")}'`).join(" ")} "$@"\n`);
  const port0 = H.transport.loopbackPort;
  H.stop();
  let has = false;
  H = startHost({ ...hostOpts, port: port0, kernels: { command: () => (has ? sagebrushCommand(hostOpts.dir, {}, () => null, home) : null), program: { pinned: pin.pinned, url: pin.url } } });
  const dlg = `document.querySelector("dialog.nb-ask[open]")`, dsays = `(${dlg}?.innerText ?? "")`, dbutton = (t) => `[...(${dlg}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.startsWith(${JSON.stringify(t)}))`;
  // (connected again: a file made now is listed)
  writeFileSync(at("new.txt"), "");
  await until(`!!${row("new.txt")}`, 30000);
  await open("run.tex", "Helper");
  ok("TH-ask-not-yet", !(await seen(`!!${dlg}`, 2000)), "opened: nothing is asked");
  const none = read("ran.txt");
  await press(runB);
  ok("TH-ask", await seen(`/Set up Sagebrush on lab box/.test(${dsays}) && /needs a small program/.test(${dsays}) && !!${dbutton("Install and run (")}`, 20000), "Run: the program is asked for, in a window", await ev(`[${dsays}, ${status}]`));
  await press(dbutton("Cancel"));
  ok("TH-ask-no", (await seen(`!${dlg} && ${idle} && /Not run/.test(${status})`)) && read("ran.txt") === none && H.kernels.install(false).state === "none" && !existsSync(at("run.tex.results.json")), "Cancel: nothing is installed, run or saved, and it says so", await ev(status));
  await press(runB);
  await until(`!!${dbutton("Run in this browser")}`);
  await press(dbutton("Run in this browser"));
  ok("TH-ask-here", (await seen(`${idle} && /^Ran /.test(${status}) && ${where}.textContent === "Runs in this browser"`, 120000)) && read("ran.txt") === none, "Run in this browser: it runs here", await ev(`[${status}, ${where}.textContent]`));
  await press(where);
  await press(runB);
  await until(`!!${dbutton("Install and run (")}`);
  has = true;
  await press(dbutton("Install and run ("));
  ok("TH-install", (await seen(`${idle} && /^Ran 5 .* on lab box/.test(${status})`, 60000)) && read("ran.txt") === none + "r", "Install and run: the program is on the host, and the Run goes on by itself, once", [await ev(`[${dsays}, ${status}]`), read("ran.txt"), H.kernels.install(false).state]);
  }
  if (part("old")) {
  // ---- a host from before it ran a document's code
  const p = H.transport.loopbackPort, reg = VerbTable.prototype.register;
  let asked = 0;
  H.stop();
  VerbTable.prototype.register = function (v) {
    if (v.name !== "kernel.start") return reg.call(this, v);
    return reg.call(this, { ...v, handler: (x, ctx) => { if (/\.ipynb$/i.test(x.path)) return v.handler(x, ctx); asked++; throw new VerbError(-32003, "not a notebook: its name ends in .ipynb", { reason: "not_a_notebook" }); } });
  };
  try { H = startHost({ ...hostOpts, port: p }); } finally { VerbTable.prototype.register = reg; }
  writeFileSync(at("old.tex"), tex("Older \\sage{2^72}."));
  await until(`!!${row("old.tex")}`, 30000);
  await open("old.tex", "Older");
  await run(120000);
  ok("TH-old", asked === 1 && (await seen(`/4722366482869645213696/.test(${text})`, 90000)) && (await ev(`/lab box runs an older Sagebrush host/.test(${status}) && /this browser/.test(${status}) && ${where}.textContent === "Runs in this browser"`)), "a host too old for it: it ran in this browser, and that's said", [asked, await ev(`[${status}, ${where}.textContent, ${text}]`)]);

  }

  ok("TH-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
