// ci: web-artifacts.1 order=23 runner=bun chrome
// A paired host's files in the Agents page's next UI (page/host-files.ts, P4's page side), in headless Chromium
// against the assembled host (host/src/main.ts): with the hosts preview on, the page pairs over loopback from the
// host's link, and the host's home folder is a node of the Files tree beside the chat. Its folders open in place; a
// file opens beside the chat and is edited there, saved only over the version it came from; a change made on the host
// while the person's text isn't saved shows the bar, nothing written over it; the host stopped shows it can't be
// reached, and started again it's shown again by itself; the host's own folder is never shown. In the classic UI, or
// without the preview, no host node.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-files.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostfiles-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-"));
mkdirSync(join(home, "proj", "sub"), { recursive: true });
writeFileSync(join(home, "proj", "notes.md"), "# Notes\n\nfirst");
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
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const row = (name, loc = LOC) => `[...document.querySelectorAll('#side-files-body .lrow[data-location="${loc}"]')].find((r) => r.querySelector('.n')?.textContent === ${JSON.stringify(name)})`;
  const names = (loc = LOC) => ev(`[...document.querySelectorAll('#side-files-body .lrow[data-location="${loc}"]:not([data-trash])')].map((r) => r.querySelector('.n').textContent)`);
  const press = (sel) => ev(`(${sel}.click(), true)`);

  // ---- the next UI and the hosts preview on, then the host's link opened: paired
  // (set on another address of the page: the link's address differs in more than its fragment, so it loads afresh)
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  const { query } = H.transport.pairing();
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  ok("HF-paired", await seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(H.transport.keys.id)})`, 15000), "the page pairs with the host from its link");

  // ---- the host's home folder in the Files tree
  ok("HF-node", await seen(`!!${row("proj/")}`, 15000), "the paired host's home folder is a node of the Files tree beside the chat, without a reload", await names());
  const top = await names();
  ok("HF-top", top.includes("proj/") && top.includes("work/") && !top.some((x) => /sagebrush-host/.test(x)), "its entries: the home folder's, never the host's own folder", top);
  ok("HF-label", await ev(`[...document.querySelectorAll('#side-files-body *')].some((el) => el.children.length === 0 && el.textContent === "lab box")`), "the node is named for the host");
  await press(row("proj/"));
  ok("HF-deep", await seen(`!!${row("notes.md")} && !!${row("sub/")}`), "a host folder opens in place", await names());

  // ---- a file opens beside the chat; edited, saved only over the version it came from
  await press(row("notes.md"));
  ok("HF-open", await seen(`/first/.test(document.querySelector('#artifacts')?.textContent ?? "") && /lab box/.test(document.querySelector('#artifacts .file-path')?.textContent ?? "")`), "a host file opens beside the chat, named with its host");
  const toggle = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => !b.hidden && b.offsetParent !== null)`;
  ok("HF-edit-offered", await ev(`!!${toggle}`), "a connected host's file: ✎ Edit offered");
  await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " plus mine" });
  const file = join(home, "proj", "notes.md");
  const savedOnHost = async (want, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (readFileSync(file, "utf8") === want) return true; await sleep(100); } return false; };
  ok("HF-saved", await savedOnHost("# Notes\n\nfirst plus mine"), "the edit is saved to the host's file", readFileSync(file, "utf8"));

  // ---- a change on the host while the person's text isn't saved: the bar, nothing written over it
  await send("Input.insertText", { text: " again" });
  writeFileSync(file, "# Notes\n\ntheirs");
  ok("HF-conflict-bar", await seen(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 10000), "a change made on the host while the person's text isn't saved: the bar asks");
  await sleep(1500);
  ok("HF-conflict-kept", readFileSync(file, "utf8") === "# Notes\n\ntheirs", "nothing is written over the host's change", readFileSync(file, "utf8"));
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`);
  ok("HF-keep-mine", await savedOnHost("# Notes\n\nfirst plus mine again"), "Keep mine: the person's text written over it, by their choice", readFileSync(file, "utf8"));

  // ---- the host stopped: said; started again: shown again by itself
  const hostPort = H.transport.loopbackPort;
  H.stop();
  ok("HF-offline", await seen(`/lab box can't be reached/.test(document.querySelector('#side-files-body')?.textContent ?? "")`, 10000), "the host stopped: its node says it can't be reached (not its last entries)");
  H = startHost({ ...hostOpts, port: hostPort });
  ok("HF-back", await seen(`!!${row("proj/")}`, 20000), "started again: shown again by itself, without a reload");

  // ---- a host folder's change made on the host is shown
  writeFileSync(join(home, "proj", "made-on-host.txt"), "x");
  ok("HF-watch", await seen(`!!${row("made-on-host.txt")}`, 10000), "a file made on the host appears in its open folder");
  // ---- typed while the host is away: kept and said, saved when it's back
  await press(row("notes.md"));
  await until(`!!document.querySelector('#artifacts textarea.lf-edit') || !!${toggle}`, 5000);
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  const port2 = H.transport.loopbackPort;
  H.stop();
  await until(`/lab box can't be reached/.test(document.querySelector('#side-files-body')?.textContent ?? "")`, 10000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " offline" });
  ok("HF-offline-kept", await seen(`/not connected/.test(document.querySelector('#artifacts .saved')?.textContent ?? "")`, 5000), "typed while the host is away: kept, and said (not connected)", await ev(`document.querySelector('#artifacts .saved')?.textContent`));
  H = startHost({ ...hostOpts, port: port2 });
  ok("HF-offline-saved", await savedOnHost("# Notes\n\nfirst plus mine again offline", 20000), "the host back: the text typed while it was away is saved to it", readFileSync(file, "utf8"));

  // ---- forgotten: the host's node goes, and its connection isn't opened again
  await press(`document.getElementById("sb-hosts-btn")`);
  await until(`!!document.querySelector('.sb-hosts-list .sb-forget')`, 5000);
  await press(`document.querySelector('.sb-hosts-list .sb-forget')`);
  ok("HF-forgotten", await seen(`!document.querySelector('#side-files-body .lrow[data-location="${LOC}"]') && !/lab box/.test(document.querySelector('#side-files-body')?.textContent ?? "")`, 10000), "Forget: the host's node leaves the Files tree");
  await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  ok("HF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- the classic UI: no host node (the record stays)
  exceptions = [];
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await sleep(1500);
  ok("HF-classic", (await ev(`document.querySelectorAll('#side-files-body .lrow[data-location^="machine:"]').length`)) === 0, "the classic UI: no host node in its Files");
  // ---- the next UI without the preview: none either
  await ev(`(localStorage.setItem("sb-ui", "next"), localStorage.removeItem("sb-hosts-preview"), true)`);
  await go(`${origin}/agents/?speed=20`);
  await sleep(1500);
  ok("HF-no-preview", (await ev(`document.body.classList.contains('ui-next') && document.querySelectorAll('#side-files-body .lrow[data-location^="machine:"]').length === 0`)) === true, "the next UI without the hosts preview: no host node");
  ok("HF-no-errors-2", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
