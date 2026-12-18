// ci: web-artifacts.1 order=21 runner=bun chrome
// The LaTeX editor and the Examples gallery are on everywhere a build has them, a dev server on 127.0.0.1 or localhost
// included (William, Nov 2: "include the latex editor everywhere"; Dec 17, 10:3x PM PST: "the latex editor and examples
// are always available. That's it. I have no idea why one would want to hide either ever."): a plain web/build.ts dist
// (no SAGEBRUSH_LATEX_PREVIEW=test), served by web/serve.py, on both hosts:
//   E-editor-<host>: the notebook page installs the editor's hooks (web/latex/boot.ts) and File ▸ New offers a LaTeX
//     document;
//   E-catalog-<host>: /examples/index.json is served, with its examples (web/build.ts builds the gallery into dist);
//   E-gallery-<host>: File ▸ Examples… opens the gallery's panel, with its examples.
// On a build from before (the host list, no catalog in dist) every row fails on both hosts.
//   bun web/build.ts && CHROME=google-chrome bun web/latex/test-latex-everywhere.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-latex-everywhere-"));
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
  cdp.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id)); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  // (a wait that rides out the page being replaced: its evaluations fail meanwhile)
  const settle = async (expr, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
  await send("Runtime.enable");
  await send("Page.enable");

  for (const host of ["127.0.0.1", "localhost"]) {
    const origin = `http://${host}:${port}`;
    await send("Page.navigate", { url: `${origin}/` });
    // (the page up: its File menu drawn, and the editor's hooks installed where it is on)
    await settle(`document.readyState === 'complete' && !!document.querySelector('#filemenu [data-item="open"]')`);
    await sleep(500);
    const ed = await ev(`({ hooks: typeof window.__sbTex === 'function', newLatex: !!document.querySelector('#filemenu [data-item="newLatex"]') })`).catch((e) => ({ error: String(e) }));
    ok(`E-editor-${host}`, ed.hooks === true && ed.newLatex === true, `on ${host}: the LaTeX editor is on (its hooks; File ▸ New ▸ LaTeX document)`, ed);
    const cat = await ev(`fetch('/examples/index.json', { cache: 'no-cache' }).then(async (r) => ({ status: r.status, n: r.ok ? ((await r.json().catch(() => null))?.examples?.length ?? 0) : 0 }), (e) => ({ status: String(e) }))`);
    ok(`E-catalog-${host}`, cat.status === 200 && cat.n > 0, `on ${host}: /examples/index.json is served, with its examples`, cat);
    await ev(`(document.querySelector('#filebtn')?.click(), true)`);
    await sleep(200);
    await ev(`(document.querySelector('#filemenu [data-f="examples"]')?.click(), true)`);
    const shown = await settle(`!!document.querySelector('dialog.sb-examples[open]') && document.querySelector('dialog.sb-examples').innerText.length > 40`, 15000);
    ok(`E-gallery-${host}`, shown, `on ${host}: File ▸ Examples… opens the gallery, with its examples`, await ev(`document.querySelector('dialog.sb-examples')?.innerText.slice(0, 120) ?? document.querySelector('#status')?.textContent ?? null`).catch(() => null));
    await ev(`(document.querySelector('dialog.sb-examples')?.close(), true)`).catch(() => {});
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
