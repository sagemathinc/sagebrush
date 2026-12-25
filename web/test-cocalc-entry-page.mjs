// ci: web-runner order=596 chrome
// The per-project CoCalc entry's site in headless Chromium (web/cocalc-entry.mts; plan v3.24 §0, §5, S5): made from
// web/dist into a temporary directory and served with its own _headers (web/serve.py, SB_DIST), the notebook page
//   - is cross-origin isolated (COOP/COEP from the entry's _headers) and says it is the entry (its meta tag);
//   - is sent with frame-ancestors 'none' and X-Frame-Options DENY (a relative SB_DIST too), and the left-out pages
//     aren't there (404);
//   - opens a project notebook through the entry's boot (web/cocalc/entry-boot.js) from a landing URL, the hub and the
//     project's files given by the loopback test seam (__SAGEBRUSH_TEST_COCALC__, honoured on 127.0.0.1 only): the
//     fragment goes, the trust bar names the project, and the notebook's own cell runs Python (the engine and its
//     worker under the entry's headers);
//   - and with the server gone, the service worker serves this page from its cache, with the entry's headers (its record of the
//     page made the entry's), not the site's or none.
// Build web/dist first (bun web/build.ts), then
//   node web/test-cocalc-entry-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, devtoolsTargets, launchChrome } from "./test-port.mjs";
import { runChild } from "./test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (every response's body is read to its end before anything else: a body left unread keeps fetch's parser paused, and a
//  server that then closes the socket, or is killed, under it crashes Node's fetch, assert(!this.paused), at random)
const get = async (url) => { const r = await fetch(url); await r.arrayBuffer(); return r; };
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
let at = "building the entry", build;
// (a cold engine on a shared runner can take minutes to start: the budget covers the waits below, 120 s + 240 s, and the rest;
//  the entry is built by a child awaited, not run synchronously, so this can fire during the build too and stop it, #5715)
setTimeout(() => { console.log(`FAIL the test did not end within 480 s; it was at: ${at}`); build?.kill(); process.exit(1); }, 480_000).unref();

const out = mkdtempSync(join(tmpdir(), "sb-entry-page-"));
await (build = runChild(process.env.BUN ?? "bun", [join(here, "cocalc-entry.mts"), join(here, "dist"), out]));
const server = spawn("python3", [join(here, "serve.py"), "0"], { env: { ...process.env, SB_DIST: out }, stdio: ["ignore", "pipe", "ignore"] });
const port = await new Promise((r) => server.stdout.once("data", (d) => r(Number(String(d).trim()))));
const base = `http://127.0.0.1:${port}/`;
const { chrome, profile, close } = launchChrome("sb-entry-chrome-", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "about:blank"]);
try {
  // the headers, as served
  at = "fetching the page's headers";
  const res = await get(base);
  const csp = res.headers.get("content-security-policy") ?? "";
  ok(/frame-ancestors 'none'/.test(csp) && !/frame-ancestors 'self'/.test(csp) && res.headers.get("x-frame-options") === "DENY", "the page: frame-ancestors 'none', X-Frame-Options DENY");
  ok(res.headers.get("cross-origin-opener-policy") === "same-origin" && res.headers.get("cross-origin-embedder-policy") === "require-corp", "…cross-origin isolation headers");
  for (const p of ["agents/", "s/", "frame/board/", "board/", "space/"]) ok((await get(base + p)).status === 404, `${p}: not served (404)`);
  // (web/serve.py with a relative SB_DIST serves it with its headers too)
  {
    const rel = spawn("python3", [join(here, "serve.py"), "0"], { cwd: dirname(out), env: { ...process.env, SB_DIST: basename(out) }, stdio: ["ignore", "pipe", "ignore"] });
    const relPort = await new Promise((r) => rel.stdout.once("data", (d) => r(Number(String(d).trim()))));
    const r = await get(`http://127.0.0.1:${relPort}/`);
    ok(r.headers.get("x-frame-options") === "DENY" && /frame-ancestors 'none'/.test(r.headers.get("content-security-policy") ?? "") && r.headers.get("x-content-type-options") === "nosniff", "a relative SB_DIST: the same headers");
    rel.kill("SIGKILL");
  }

  at = "starting Chrome";
  const cdp = await devtoolsPort(profile, undefined, { child: chrome });
  const targets = await devtoolsTargets(cdp);
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  const events = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } else if (m.method) for (const f of [...events]) f(m); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  // (on a timeout, `state` is evaluated in the page and its value printed, so a red run says what the page was doing)
  const until = async (expr, ms = 90000, state) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); }
    const seen = state ? await ev(state).catch((e) => `(unreadable: ${e?.message ?? e})`) : undefined;
    throw new Error(`timeout after ${ms / 1000} s: ${expr}${seen === undefined ? "" : `; the page: ${JSON.stringify(seen).slice(0, 600)}`}`);
  };

  at = "loading the page from a landing URL";
  // (the hub's exchange and the project's files, as the test seam gives them: one notebook, lab.ipynb, a Python cell)
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const nb = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } },
      cells: [{ id: "c1", cell_type: "code", source: "print(6 * 7)", metadata: {}, outputs: [], execution_count: null }] });
    const bytes = new TextEncoder().encode(nb), version = { size: bytes.length, mtime_ns: "1", ino: 1 };
    globalThis.__SAGEBRUSH_TEST_COCALC__ = {
      fetch: async (_url, init) => new Response(JSON.stringify({ token: "tok-entry-test", exp: Date.now() + 900000, sid: "sid-t", project: { id: "6a1d2c3b-0000-4000-8000-000000000001", title: "Entry test" },
        account: { account_id: "11111111-1111-4111-8111-111111111111", name: "Tester" }, host: { id: "h", connect_url: "https://h.cocalc.ai" }, path: JSON.parse(init?.body ?? "{}").code === "SECOND" ? "two.ipynb" : "lab.ipynb" }), { status: 200, headers: { "content-type": "application/json" } }),
      connect: () => ({ close() {}, versions: async (ps) => ps.map((path) => ({ path, ...version })), read: async () => ({ bytes, version, sha256: "s1" }), list: async () => ({ entries: [] }) }),
    };
  })();` });
  await send("Page.navigate", { url: `${base}#code=ENTRYTEST&project=6a1d2c3b-0000-4000-8000-000000000001&path=lab.ipynb` });
  const kernelState = "({ uid: sagebrush.kernel?.uid, ready: sagebrush.kernel?.ready, cells: sagebrush.notebook?.cells().length, status: document.querySelector('#status')?.textContent })";
  // (a cold engine start on the runner is what takes the time)
  await until("window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready", 120000, kernelState);
  ok((await ev("globalThis.crossOriginIsolated")) === true, "the page is cross-origin isolated");
  ok((await ev(`document.querySelector('meta[name="sagebrush-entry"]')?.content`)) === "cocalc", "…and says it is the entry");
  ok((await ev("location.hash")) === "" && /Files in CoCalc project Entry test · signed in as Tester\./.test(await ev("document.querySelector('.sb-trust-bar')?.textContent ?? ''")), "the landing fragment gone, the trust bar naming the project");

  // (#6243: a second landing link in this same tab: only the fragment changes, and the page opens that link too. The hub
  //  here names the notebook by the code it is given)
  at = "a second landing link in the same tab";
  await ev(`(globalThis.__firstPage = true, location.hash = "#code=SECOND&project=6a1d2c3b-0000-4000-8000-000000000001&path=two.ipynb", true)`);
  await until("!globalThis.__firstPage && window.sagebrush && sagebrush.notebook?.store?.path === 'two.ipynb' && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready", 120000,
    "({ first: !!globalThis.__firstPage, path: sagebrush.notebook?.store?.path, hash: location.hash.length })");
  ok((await ev("location.hash")) === "", "a second landing link pasted into the open tab opens its notebook, its fragment gone (#6243)");

  at = "running Python";
  // (#6276: the cell's text locked while the entry can't write, and the cell run by its own Run button, a real hover and
  //  click: run-only hides nothing that runs)
  const readOnlyAtRun = await ev("sagebrush.notebook.cells()[0].ta.readOnly");
  const runAt = await ev(`(() => { const b = sagebrush.notebook.cells()[0].el.querySelector(".runb"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: runAt.x, y: runAt.y });
  const runShown = await ev(`getComputedStyle(sagebrush.notebook.cells()[0].el.querySelector(".runb")).visibility === "visible"`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: runAt.x, y: runAt.y, button: "left", clickCount: 1 });
  await until(`/42|Error|Traceback/.test(sagebrush.notebook.cells()[0].out.textContent)`, 240000,
    `({ ...${kernelState}, input: sagebrush.notebook.cells()[0].input?.value ?? null, output: sagebrush.notebook.cells()[0].out.textContent })`);
  ok((await ev("sagebrush.notebook.cells()[0].out.textContent")).trim() === "42" && readOnlyAtRun === true && runAt.w > 0 && runShown, `Python runs under the entry's headers, by the cell's Run button, its text locked here (#6276: ${JSON.stringify({ readOnlyAtRun, runAt, runShown })})`);

  // (#6243: after that run, whose output isn't saved, a link asks before it is opened; stayed, the page is as it was)
  at = "a landing link after a run";
  let staying = true;
  const asks = [], onAsk = (m) => { if (m.method === "Page.javascriptDialogOpening") { asks.push(m.params.type === "confirm" ? m.params.message : m.params.type); void send("Page.handleJavaScriptDialog", { accept: staying === false }); } };
  await send("Page.enable"); events.push(onAsk);
  await ev(`(location.hash = "#code=THIRD&project=6a1d2c3b-0000-4000-8000-000000000001&path=three.ipynb", true)`);
  await until("location.hash === ''", 30000);
  ok(asks.length === 1 && /isn't saved will be lost/.test(asks[0]) && (await ev("sagebrush.notebook.store.path === 'two.ipynb' && sagebrush.notebook.cells()[0].out.textContent.trim()")) === "42", `after a run, a landing link asks first; stayed, the notebook and its output are kept (${JSON.stringify(asks)})`);
  // (accepted, with work the browser itself would ask about: it is opened, and nothing asked twice)
  at = "a landing link accepted after a run";
  staying = false; asks.length = 0;
  await ev(`(globalThis.__firstPage = true, addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), location.hash = "#code=SECOND&project=6a1d2c3b-0000-4000-8000-000000000001&path=two.ipynb", true)`);
  await until("!globalThis.__firstPage && window.sagebrush && sagebrush.notebook?.store?.path === 'two.ipynb' && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready", 120000,
    "({ first: !!globalThis.__firstPage, hash: location.hash.length })");
  events.splice(events.indexOf(onAsk), 1);
  ok(asks.length === 1 && /isn't saved will be lost/.test(asks[0]) && (await ev("location.hash")) === "", `accepted, the link is opened, asked once (${JSON.stringify(asks)})`);

  at = "the service worker's copy";
  // Install caches the shell and activate claims this page. Reloading while
  // registration is pending can cancel it and also loses the landing fragment.
  await until('navigator.serviceWorker.controller?.state === "activated"', 60000,
    `navigator.serviceWorker.getRegistration().then(r => ({ installing: r?.installing?.state, waiting: r?.waiting?.state, active: r?.active?.state, controller: navigator.serviceWorker.controller?.state }))`);
  // (the server stopped: the browser's offline emulation doesn't reach the service worker's own fetches)
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  if (!server.kill("SIGKILL")) throw new Error("the entry server was already gone");
  await stopped;
  const sw = await ev(`(async () => { try { const r = await fetch("./"); return { via: !!navigator.serviceWorker.controller, status: r.status, xfo: r.headers.get("x-frame-options"), csp: r.headers.get("content-security-policy"), meta: (await r.text()).includes('name="sagebrush-entry"') }; } catch (e) { return { error: String(e) }; } })()`);
  ok(sw.via && sw.status === 200 && sw.meta && sw.xfo === "DENY" && /frame-ancestors 'none'/.test(sw.csp ?? ""), `with the server gone, the service worker serves the entry's page with the entry's headers (${JSON.stringify({ ...sw, csp: undefined })})`);

  at = "the notebook read-only while the entry can't write";
  // (#6276: no typing or page controls may reach a refused save. The run's
  // own save can be refused, but only with the original code, title and mode.)
  const editRefused = `((d, b) => d != null && (d.cells?.length !== 1 || d.cells[0].code !== "print(6 * 7)" || /Renamed/.test(d.name ?? "") || d.mode !== b.mode))(sagebrush.notebook.store?.refusedDoc, globalThis.__before)`;
  const typed = await ev(`(() => {
    const nb = sagebrush.notebook, ta = nb.cells()[0].ta; globalThis.__before = nb.snapshot(); const refusedBefore = ${editRefused}; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const inserted = document.execCommand("insertText", false, " # typed");
    const name = document.querySelector("#nbname"), mode = document.querySelector("#mode"), addmd = document.querySelector("#addmd"), title = name.value, lang = nb.mode;
    name.focus(); name.select();
    const renamed = document.execCommand("insertText", false, "Renamed");
    addmd.click();
    return { refusedBefore, runOnly: nb.store?.runOnly ?? null, readOnly: ta.readOnly, cls: document.querySelector("#cells").classList.contains("runonly"), inserted, code: ta.value, model: nb.snapshot().cells[0].code,
      renamed, titleKept: name.value === title, modeOff: mode.disabled, addOff: addmd.disabled, cells: nb.cells().length, langKept: nb.mode === lang };
  })()`);
  await sleep(1000);
  const refusedAfterTyping = await ev(editRefused);
  ok(typed.runOnly === true && typed.readOnly && typed.cls && !typed.inserted && typed.code === "print(6 * 7)" && typed.model === "print(6 * 7)" && !typed.refusedBefore && !refusedAfterTyping, `the notebook opens run-only: typing changes nothing and no save is refused (${JSON.stringify({ ...typed, refusedAfterTyping })})`);
  ok(!typed.renamed && typed.titleKept && typed.modeOff && typed.addOff && typed.cells === 1 && typed.langKept && !refusedAfterTyping, `…nor do the page's controls: the title, the language, + Text cell (${JSON.stringify(typed)})`);

  // (#8579: the page calls setRunOnly again with the same value each time the writer changes: a notebook already
  // run-only is locked and guarded again, every field (a new text cell's too) read-only, nothing typed taken or refused)
  const again = await ev(`(() => {
    const nb = sagebrush.notebook;
    for (const c of nb.cells()) c.ta.readOnly = false;
    nb.setRunOnly(true);
    const ta = nb.cells()[0].ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const inserted = document.execCommand("insertText", false, " # again");
    return { allLocked: nb.cells().every((c) => c.ta.readOnly), inserted, code: ta.value, model: nb.snapshot().cells[0].code };
  })()`);
  await sleep(500);
  const refusedAgain = await ev(editRefused);
  ok(again.allLocked && !again.inserted && again.code === "print(6 * 7)" && again.model === "print(6 * 7)" && !refusedAgain, `…and set run-only again (the same value): every field locked again, nothing typed taken or refused (${JSON.stringify({ ...again, refusedAgain })})`);

  at = "signing out with an edit that can't be saved";
  // (a real click on a trust bar button, found by its text and scrolled into view, so the browser may ask before the
  // page is left)
  const click = async (label) => {
    const at2 = await ev(`(() => { const b = [...document.querySelectorAll('.sb-trust-bar button')].find((x) => x.textContent === ${JSON.stringify(label)} && !x.hidden); if (!b) return null; b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!at2) throw new Error(`no button "${label}"`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at2.x, y: at2.y, button: "left", clickCount: 1 });
  };
  const barStatus = "document.querySelector('.sb-trust-status')?.textContent ?? ''";
  // (an edit that reached the notebook all the same, as the store's own guard behind the read-only editor: the editor
  // unlocked here, so the store, which still can't write, refuses its save)
  await ev("(sagebrush.notebook.setRunOnly(false), true)");
  // (the editor as sign-out flushes it: locked from the click, so nothing typed meanwhile can be lost)
  await ev(`(() => { const nb = sagebrush.notebook, saved = nb.saved; nb.saved = () => { globalThis.__lockedAtFlush = nb.cells()[0].ta.readOnly; return saved(); }; return true; })()`);
  // (an edit typed into the cell, as the browser's own text insertion does it (its input event and all), and Sign out
  // clicked in the same task, so the edit's autosave, half a second later, can't have run first on a slow machine
  // (#6506: a CDP round trip between the typing and the click could take longer): the edit is flushed by sign-out,
  // refused (read-only here), and sign-out refused with the way out offered)
  const beforeAutosave = await ev(`(() => {
    const ta = sagebrush.notebook.cells()[0].ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    if (!document.execCommand("insertText", false, " # kept")) return "no insertText";
    // (this edit's own autosave not run yet: the document a save refused, if any, doesn't hold it.  One may be there
    //  already: the run's output, refused before the edit (#8383))
    const before = !sagebrush.notebook.store?.refusedDoc?.cells?.some((c) => (c.code ?? "").includes("# kept"));
    const b = [...document.querySelectorAll('.sb-trust-bar button')].find((x) => x.textContent === "Sign out of Sagebrush" && !x.hidden);
    if (!b) return "no Sign out button";
    b.click();
    return before;
  })()`);
  await until(`/^Not signed out/.test(${barStatus})`, 30000, barStatus);
  const refusedView = await ev(`({ st: ${barStatus}, dl: [...document.querySelectorAll('.sb-trust-bar button')].some((b) => b.textContent === "Download this notebook" && !b.hidden), discard: [...document.querySelectorAll('.sb-trust-bar button')].some((b) => /^Sign out and discard/.test(b.textContent) && !b.hidden), cells: sagebrush.notebook.snapshot().cells.length, code: sagebrush.notebook.cells()[0].ta.value, hash: location.hash, lockedAtFlush: globalThis.__lockedAtFlush, editableAfter: !sagebrush.notebook.cells()[0].ta.readOnly })`);
  ok(/can't be saved to CoCalc, because it is read-only here\. Download it to keep them, or sign out and discard them/.test(refusedView.st) && refusedView.dl && refusedView.discard && refusedView.cells === 1 && refusedView.code.endsWith("# kept") && beforeAutosave === true && refusedView.lockedAtFlush === true && refusedView.editableAfter, `an edit, Sign out clicked before its autosave: the editor locked, flushed, refused (editing back), read-only said plainly, Download and discard offered, the notebook kept (${JSON.stringify({ beforeAutosave, ...refusedView, st: refusedView.st.slice(0, 50) })})`);

  at = "discarding and signing out with the leave prompt cancelled";
  // (a page that asks before it is left: Sign out and discard, confirmed, the browser's leave prompt cancelled. The
  // sign-out is done, so nothing of the project's notebook is left in the page: view, model (an empty notebook, its one
// blank cell) or unsaved saves)
  const dialogs = [];
  events.push((m) => { if (m.method === "Page.javascriptDialogOpening") { dialogs.push(m.params.type); void send("Page.handleJavaScriptDialog", { accept: false }); } });
  await ev(`addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true`);
  // (TimeTravel open on the edit: another view of the notebook that a confirmed sign-out must clear too)
  await ev(`(document.querySelector("#ttbtn").click(), true)`);
  await until(`document.querySelector("#ttview")?.textContent.includes("# kept")`, 30000, `({ tt: !document.querySelector("#timetravel").hidden, info: document.querySelector("#ttinfo")?.textContent, view: document.querySelector("#ttview")?.textContent.slice(0, 80) })`);
  await click("Sign out and discard what isn't saved");
  await click("Click again to discard: changes not saved to CoCalc are lost");
  await until(`/^Signed out of Sagebrush/.test(${barStatus})`, 30000, barStatus);
  await sleep(1000);
  const view = await ev(`({ main: getComputedStyle(document.querySelector("main")).display, cells: document.querySelectorAll("#cells .cell").length, model: sagebrush.notebook.snapshot().cells.filter((c) => (c.code ?? "") !== "" || (c.outputs ?? []).length).length, left: sagebrush.notebook.leftOutstanding, store: sagebrush.notebook.store === null, name: getComputedStyle(document.querySelector("#nbname")).display, text: document.body.innerText.includes("print(6 * 7)"), anywhere: document.body.textContent.includes("# kept"), tt: document.querySelector("#ttview").childElementCount, ttOpen: !document.querySelector("#timetravel").hidden })`);
  ok(dialogs.includes("beforeunload") && view.main === "none" && view.cells === 0 && view.model === 0 && view.left === 0 && view.store && view.name === "none" && !view.text && !view.anywhere && view.tt === 0 && !view.ttOpen, `discarded and signed out, the leave prompt cancelled: nothing of the project's notebook remains, in the view, the model or TimeTravel (${JSON.stringify({ dialogs, ...view })})`);
} catch (e) {
  ok(false, `${at}: ${e?.message ?? e}`);
} finally {
  server.kill("SIGKILL");
  await close();
  rmSync(out, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: the CoCalc entry's page, ${count} checks`);
process.exit(failures ? 1 : 0);
