// ci: web-artifacts.1 order=21 runner=bun chrome
// The LaTeX editor and the Examples gallery are on everywhere a build has them, a dev server on 127.0.0.1 or localhost
// included (William, Nov 2: "include the latex editor everywhere"; Dec 17, 10:3x PM PST: "the latex editor and examples
// are always available. That's it. I have no idea why one would want to hide either ever."): a plain web/build.ts dist
// (no SAGEBRUSH_LATEX_PREVIEW=test), served by web/serve.py, on both hosts:
//   E-editor-<host>: the notebook page installs the editor's hooks (web/latex/boot.ts) and File ▸ New offers a LaTeX
//     document;
//   E-catalog-<host>: /examples/index.json is served, with its examples (web/build.ts builds the gallery into dist);
//   E-gallery-<host>: File ▸ Examples… opens the gallery's panel, a row for each of the catalog's examples.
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
  // (the menu is drawn with the page, the editor's hooks once the person's files have opened: each waited for by itself)
  const hooks = () => settle(`typeof window.__sbTex === 'function'`);

  for (const host of ["127.0.0.1", "localhost"]) {
    const origin = `http://${host}:${port}`;
    await send("Page.navigate", { url: `${origin}/` });
    // (the page up: its File menu drawn, and the editor's hooks installed)
    await settle(`document.readyState === 'complete' && !!document.querySelector('#filemenu [data-item="open"]')`);
    await hooks();
    const ed = await ev(`({ hooks: typeof window.__sbTex === 'function', newLatex: !!document.querySelector('#filemenu [data-item="newLatex"]') })`).catch((e) => ({ error: String(e) }));
    ok(`E-editor-${host}`, ed.hooks === true && ed.newLatex === true, `on ${host}: the LaTeX editor is on (its hooks; File ▸ New ▸ LaTeX document)`, ed);
    const cat = await ev(`fetch('/examples/index.json', { cache: 'no-cache' }).then(async (r) => ({ status: r.status, ...(r.ok ? await r.json().then((j) => ({ n: j?.examples?.length ?? 0, kinds: (j?.examples ?? []).map((e) => e.kind) }), () => ({ n: 0, kinds: [] })) : { n: 0, kinds: [] }) }), (e) => ({ status: String(e) }))`);
    ok(`E-catalog-${host}`, cat.status === 200 && cat.n > 0, `on ${host}: /examples/index.json is served, with its examples`, cat);
    await ev(`(document.querySelector('#filebtn')?.click(), true)`);
    await sleep(200);
    await ev(`(document.querySelector('#filemenu [data-f="examples"]')?.click(), true)`);
    // (its list: a row for each of the catalog's examples, each naming one (data-id): a panel that couldn't load the
    //  catalog shows its error and no row)
    const shown = await settle(`!!document.querySelector('dialog.sb-examples[open]') && document.querySelectorAll('dialog.sb-examples li button[data-id]').length > 0`, 15000);
    // (the rows of the kind its pressed tab shows, all or one: as many as the catalog has)
    const g = await ev(`({ rows: document.querySelectorAll('dialog.sb-examples li button[data-id]').length, kind: document.querySelector('dialog.sb-examples .bar button[data-kind][aria-pressed="true"]')?.dataset.kind ?? null })`).catch(() => ({ rows: 0, kind: null }));
    const want = (cat.kinds ?? []).filter((k) => g.kind === "all" || k === g.kind).length;
    ok(`E-gallery-${host}`, shown && want > 0 && g.rows === want, `on ${host}: File ▸ Examples… opens the gallery, a row for each of the catalog's examples it shows`, { ...g, want, text: await ev(`document.querySelector('dialog.sb-examples')?.innerText.slice(0, 120) ?? document.querySelector('#status')?.textContent ?? null`).catch(() => null) });
    await ev(`(document.querySelector('dialog.sb-examples')?.close(), true)`).catch(() => {});
  }
  // E-agent: the editor's Agent button (pairing) where the notebook page has pairing, a browser's page; none in a phone
  // app (its IPC's global, no desktop marker: web/desktop-app.ts), whose notebook page has none (index.html agentHere)
  {
    const origin = `http://127.0.0.1:${port}`;
    await send("Page.navigate", { url: `${origin}/` });
    await settle(`document.readyState === 'complete' && !!document.querySelector('#filemenu [data-item="newLatex"]')`);
    await hooks();
    await ev(`(document.querySelector('#filemenu [data-item="newLatex"]').click(), true)`);
    const opened = await settle(`/[?&]tex=/.test(location.search) && !!document.querySelector('.tex-page .tex-agent')`, 30000);
    const texUrl = await ev(`location.href`).catch(() => "");
    const shownHere = opened && (await ev(`!document.querySelector('.tex-page button.tex-agent').hidden`).catch(() => false));
    ok("E-agent-browser", shownHere, "in a browser: a LaTeX document's page has the Agent button (the control)", { texUrl });
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__TAURI__ = { core: { invoke: () => new Promise(() => {}) }, event: { listen: async () => () => {} } };" });
    await send("Page.navigate", { url: texUrl });
    const up = await settle(`!!window.__TAURI__ && !!document.querySelector('.tex-page button.tex-agent')`, 30000);
    const phone = await ev(`({ hidden: document.querySelector('.tex-page button.tex-agent')?.hidden ?? null, chunk: performance.getEntriesByType('resource').some((r) => r.name.includes('sagebrush-latex-agent')) })`).catch((e) => ({ error: String(e) }));
    ok("E-agent-phone", up && phone.hidden === true && phone.chunk === false, "in a phone app: no Agent button, and the pairing's chunk isn't fetched", phone);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
