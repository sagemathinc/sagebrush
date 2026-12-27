// ci: web-runner order=596 chrome
// The CoCalc entry's page in headless Chromium: a reconnect's read of the file, delayed, never loses what is typed
// meanwhile (#15451, #6279). The first read is refused (the sign-in lapsed: the "Can't open" placeholder shown),
// Reconnect is clicked and its code arrives, and the reconnect's read of the file is held. Then, as a person would:
//   (A) "keep this offline note" typed into the refused Markdown cell, its autosave waited for, File → New
//       (Ctrl+Alt+N), the read let go: the note is kept (in the entry's store, or shown), or typing it was blocked,
//       and the new notebook is editable;
//   (B) the same with nothing typed: no edit is made up (the entry's store holds nothing unsaved, nothing said about
//       changes made here);
//   (C) the note typed and autosaved, then Sign out clicked before the read is let go: sign-out keeps it (refused,
//       Download offered), or typing it was blocked;
//   (D) the control: the read let go with nothing else done: the file shown, the reconnect's hold let go.
// The project's files and the hub are the loopback test seam's (__SAGEBRUSH_TEST_COCALC__).
// Build web/dist first (bun web/build.ts), then
//   node web/test-cocalc-entry-reconnect.mjs
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "./test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
let at = "building the entry";
setTimeout(() => { console.log(`FAIL the test did not end within 300 s; it was at: ${at}`); process.exit(1); }, 300_000).unref();

const PID = "6a1d2c3b-0000-4000-8000-000000000002";
const NOTE = "keep this offline note";
const out = mkdtempSync(join(tmpdir(), "sb-entry-reconnect-"));
execFileSync(process.env.BUN ?? "bun", [join(here, "cocalc-entry.mts"), join(here, "dist"), out], { stdio: "inherit" });
const server = spawn("python3", [join(here, "serve.py"), "0"], { env: { ...process.env, SB_DIST: out }, stdio: ["ignore", "pipe", "ignore"] });
const port = await new Promise((r) => server.stdout.once("data", (d) => r(Number(String(d).trim()))));
const base = `http://127.0.0.1:${port}/`;
const profile = mkdtempSync(join(tmpdir(), "sb-entry-reconnect-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
try {
  at = "starting Chrome";
  const cdp = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  const events = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } else if (m.method) for (const f of [...events]) f(m); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  const until = async (expr, ms = 60000, state) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); }
    const seen = state ? await ev(state).catch((e) => `(unreadable: ${e?.message ?? e})`) : undefined;
    throw new Error(`timeout after ${ms / 1000} s: ${expr}${seen === undefined ? "" : `; the page: ${JSON.stringify(seen).slice(0, 600)}`}`);
  };
  // (a leave prompt, as sign-out's reload asks one here, is cancelled: the page stays, to be looked at)
  events.push((m) => { if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: false }); });

  await send("Page.enable");
  // (the hub answers every exchange (the landing code, Reconnect's) for the same project and account; the host refuses
  //  every call (401: the sign-in lapsed) until __T.authed, and holds a read while __T.hold is set; Reconnect's window
  //  is a stand-in, its code posted by the test as CoCalc's page would)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const nb = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: "x = 1", metadata: {}, outputs: [], execution_count: null }] });
    const bytes = new TextEncoder().encode(nb), version = { size: bytes.length, mtime_ns: "1", ino: 1 };
    const T = globalThis.__T = { authed: false, hold: null, reading: false };
    const lapsed = () => Object.assign(new Error("the sign-in lapsed"), { code: 401 });
    globalThis.open = () => ({ closed: false, close() {}, focus() {} });
    globalThis.__SAGEBRUSH_TEST_COCALC__ = {
      fetch: async () => new Response(JSON.stringify({ token: "tok-" + Math.random(), exp: Date.now() + 900000, sid: "sid-r", project: { id: "${PID}", title: "Reconnect test" },
        account: { account_id: "11111111-1111-4111-8111-111111111112", name: "Tester" }, host: { id: "h", connect_url: "https://h.cocalc.ai" }, path: "lab.ipynb" }), { status: 200, headers: { "content-type": "application/json" } }),
      connect: () => ({ close() {},
        versions: async (ps) => { if (!T.authed) throw lapsed(); return ps.map((path) => ({ path, ...version })); },
        read: async () => { if (!T.authed) throw lapsed(); if (T.hold) { T.reading = true; await T.hold; } return { bytes, version, sha256: "s1" }; },
        list: async () => ({ entries: [] }) }),
    };
  })();` });

  const barStatus = "document.querySelector('.sb-trust-status')?.textContent ?? ''";
  const pageState = `({ state: globalThis.__entryStore?.state ?? sagebrush.notebook?.store?.state, reading: __T.reading, cells: sagebrush.notebook?.snapshot().cells.map((c) => c.code), bar: ${barStatus}, status: document.querySelector('#status')?.textContent })`;
  // (the page loaded, its first read refused; Reconnect clicked and its code in; the reconnect's read held)
  const boot = async (code) => {
    at = `loading the page (${code})`;
    // (a page of its own each time: about:blank first, so the landing URL loads the page afresh, never a fragment change)
    await send("Page.navigate", { url: "about:blank" });
    await sleep(300);
    await send("Page.navigate", { url: `${base}#code=${code}&project=${PID}&path=lab.ipynb` });
    await until("window.sagebrush && sagebrush.notebook?.store?.state === 'refused' && document.querySelectorAll('#cells .cell').length > 0", 60000, pageState);
    await ev(`(globalThis.__entryStore = sagebrush.notebook.store, true)`);
    at = `reconnecting (${code})`;
    await until(`[...document.querySelectorAll('.sb-trust-bar button')].some((b) => b.textContent === "Reconnect" && !b.hidden)`, 30000, pageState);
    await ev(`(() => {
      __T.authed = true; __T.hold = new Promise((r) => (__T.release = r));
      [...document.querySelectorAll('.sb-trust-bar button')].find((b) => b.textContent === "Reconnect" && !b.hidden).click();
      setTimeout(() => new BroadcastChannel("sb-cocalc:${PID}").postMessage({ kind: "reauth-code", project: "${PID}", code: "RE-${code}" }), 200);
      return true;
    })()`);
    await until("__T.reading === true", 30000, pageState);
  };
  // ("keep this offline note" typed into the refused Markdown cell, as the browser's own text input does it, and its
  //  autosave waited for: whether it reached the notebook, and whether the editor was read-only when it was typed)
  const typeNote = async () => {
    // (the rendered Markdown cell selected, and Enter pressed to edit it, as a person does)
    await ev(`(() => { const nb = sagebrush.notebook, c = nb.cells()[0]; try { nb.edit(c, "end"); } catch {} return true; })()`);
    await sleep(200);
    for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await sleep(300);
    const lockedAtType = await ev(`(() => { const c = sagebrush.notebook.cells()[0]; const a = document.activeElement; return { ta: c.ta.readOnly, cls: document.querySelector('#cells').classList.contains('readonly'), focus: a?.tagName ?? null }; })()`);
    await send("Input.insertText", { text: " " + NOTE });
    await sleep(1500);
    const took = await ev(`JSON.stringify(sagebrush.notebook.snapshot()).includes(${JSON.stringify(NOTE)})`);
    // (blocked: nothing reached the notebook, its cell read-only as it was typed: the reconnect's hold (the "readonly"
    //  class), or the entry's run-only mode while it can't write (#8579))
    return { took, locked: lockedAtType.ta, lockedAtType };
  };
  const ctrlAltN = async () => {
    for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, modifiers: 3, key: "n", code: "KeyN", windowsVirtualKeyCode: 78, nativeVirtualKeyCode: 78 });
  };
  const newShown = `sagebrush.notebook.store && sagebrush.notebook.store !== __entryStore && !JSON.stringify(sagebrush.notebook.snapshot()).includes("Can't open")`;

  {
    // (A) typed, then File → New, then the read let go
    await boot("RA");
    at = "(A) typing, then File → New";
    const t = await typeNote();
    await ctrlAltN();
    await until(newShown, 30000, pageState);
    await ev("(__T.release(), true)");
    await sleep(1500);
    const v = await ev(`({ kept: JSON.stringify(__entryStore.refusedDoc ?? null).includes(${JSON.stringify(NOTE)}) || JSON.stringify(sagebrush.notebook.snapshot()).includes(${JSON.stringify(NOTE)}),
      editable: !sagebrush.notebook.cells()[0].ta.readOnly && !document.querySelector('#cells').classList.contains('readonly'), newShown: !!(${newShown}) })`);
    ok((t.took ? v.kept : t.locked) && v.editable && v.newShown, `(A) the note typed during the reconnect's held read, then File → New (Ctrl+Alt+N): kept, or typing it blocked; the new notebook editable (${JSON.stringify({ ...t, ...v })})`);
  }
  {
    // (B) nothing typed, File → New, then the read let go: nothing made up as unsaved, nothing said
    await boot("RB");
    at = "(B) File → New, nothing typed";
    await ctrlAltN();
    await until(newShown, 30000, pageState);
    await ev("(__T.release(), true)");
    await sleep(1500);
    const v = await ev(`({ unsynced: __entryStore.unsynced(), refused: JSON.stringify(__entryStore.refusedDoc ?? null).slice(0, 80), status: document.querySelector('#status')?.textContent ?? '' })`);
    ok(!v.unsynced && !/changes made here/.test(v.status), `(B) File → New during the reconnect's held read, nothing typed: the entry's store holds nothing unsaved, and nothing is said about changes (${JSON.stringify(v)})`);
  }
  {
    // (D) the control: the read let go with nothing else done: the file shown, and the reconnect's hold let go
    await boot("RD");
    at = "(D) the read let go";
    await ev("(__T.release(), true)");
    await until(`sagebrush.notebook.store === __entryStore && JSON.stringify(sagebrush.notebook.snapshot()).includes("x = 1")`, 30000, pageState);
    await sleep(300);
    // (the hold let go: the notebook no longer read-only; its cells as the entry's mode sets them (run-only while it
    //  can't write, #8579))
    const v = await ev(`({ state: __entryStore.state, held: document.querySelector('#cells').classList.contains('readonly'), runOnly: sagebrush.notebook.runOnly ?? null })`);
    ok(!v.held && v.state !== "refused", `(D) the reconnect's read let go: the file shown, the reconnect's hold let go (${JSON.stringify(v)})`);
  }
  {
    // (C) typed, then Sign out before the read is let go (last: a sign-out ends the project's sessions in this browser)
    await boot("RC");
    at = "(C) typing, then Sign out";
    await ev(`addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true`);
    const t = await typeNote();
    await ev(`([...document.querySelectorAll('.sb-trust-bar button')].find((b) => b.textContent === "Sign out of Sagebrush" && !b.hidden).click(), true)`);
    await until(`/^(Not signed out|Signed out)/.test(${barStatus})`, 30000, pageState);
    const v = await ev(`({ bar: ${barStatus}.slice(0, 90), download: [...document.querySelectorAll('.sb-trust-bar button')].some((b) => b.textContent === "Download this notebook" && !b.hidden) })`);
    await ev("(__T.release?.(), true)").catch(() => {});
    ok(t.took ? /^Not signed out/.test(v.bar) && v.download : t.locked, `(C) the note typed during the reconnect's held read, then Sign out: kept (sign-out refused, Download offered), or typing it blocked (${JSON.stringify({ ...t, ...v })})`);
  }
} catch (e) {
  ok(false, `${at}: ${e?.message ?? e}`);
} finally {
  chrome.kill("SIGKILL"); server.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); rmSync(out, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: the CoCalc entry's reconnect, ${count} checks`);
process.exit(failures ? 1 : 0);
