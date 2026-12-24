// ci: web-runner order=596 chrome
// Sign-out across a CoCalc project's tabs, in real Chromium tabs of the per-project entry (#6461, after #6351): the
// entry's site made from web/dist and served with its own headers, several tabs of one browser sharing the origin's
// BroadcastChannel and localStorage as a person's tabs do. Each case has its control:
//   1. the broadcast and the record: the signing-out tab posts "signed-out" only once the record is in localStorage
//      (seen on the sender, where the order is deterministic: another renderer may see the write a moment later); a
//      clean tab hears it, is signed out and its notebook taken away. Control: a tab of another project stays signed in.
//   2. unsaved edits in another tab: kept, the editor locked, Download and the discarding sign-out offered.
//      Control: the clean tab of case 1, torn down.
//   3. a sleeping tab (frozen by the browser): sign-out can't delete the history under it, so it is refused, said
//      why, within the wait, never left hanging; once the tab wakes, it is done, and the woken tab signed out too.
//      A tab that wakes well inside the wait (1.5 s): the first attempt is done, never refused early.
//      A discarded tab restored with its older session: not reopened. Control: a landing after the sign-out opens.
//   4. the reload after sign-out waits for the model's reset 5 s at most: with the navigation lease never given back
//      (the page's trashTest seam), it still reloads, after about 5 s. Control: unhindered, at once.
// The hub and the project's files come from the loopback test seam (__SAGEBRUSH_TEST_COCALC__, 127.0.0.1 only), each
// tab's project taken from its landing fragment. Build web/dist first (bun web/build.ts), then
//   node web/test-cocalc-entry-tabs.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "./test-port.mjs";
import { runChild } from "./test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
let at = "building the entry", build;
// (the entry is built by a child awaited, not run synchronously, so this can fire during the build too and stop it, #5715)
setTimeout(() => { console.log(`FAIL the test did not end within 420 s; it was at: ${at}`); build?.kill(); process.exit(1); }, 420_000).unref();

const out = mkdtempSync(join(tmpdir(), "sb-entry-tabs-"));
await (build = runChild(process.env.BUN ?? "bun", [join(here, "cocalc-entry.mts"), join(here, "dist"), out]));
const server = spawn("python3", [join(here, "serve.py"), "0"], { env: { ...process.env, SB_DIST: out }, stdio: ["ignore", "pipe", "ignore"] });
const port = await new Promise((r) => server.stdout.once("data", (d) => r(Number(String(d).trim()))));
const base = `http://127.0.0.1:${port}/`;
const profile = mkdtempSync(join(tmpdir(), "sb-entry-tabs-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cleanup = async () => {
  chrome.kill("SIGKILL"); server.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); rmSync(out, { recursive: true, force: true });
};
// (Chrome that can't start: a failed run, the server stopped and the temporary directories removed)
chrome.on("error", async (e) => { ok(false, `starting Chrome: ${e?.message ?? e}`); await cleanup(); process.exit(1); });

// (the seam: the hub's exchange answers for the project the landing fragment names, a fresh token each time; the
//  project's one notebook, lab.ipynb, a markdown cell and a code cell)
const SEAM = `(() => {
  const project = new URLSearchParams(location.hash.slice(1)).get("project") ?? "none";
  const nb = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } },
    cells: [{ id: "c1", cell_type: "code", source: "40+2", metadata: {}, outputs: [], execution_count: null }] });
  const bytes = new TextEncoder().encode(nb), version = { size: bytes.length, mtime_ns: "1", ino: 1 };
  // (the test's own view of the channel: on the sender, what the record was as "signed-out" was posted; on a
  //  receiver, that it was heard)
  const post = BroadcastChannel.prototype.postMessage;
  BroadcastChannel.prototype.postMessage = function (m) {
    if (m?.kind === "signed-out") sessionStorage.setItem("test-record-at-post", String(localStorage.getItem("sb-cocalc-signed-out:" + project + ":11111111-1111-4111-8111-111111111111")));
    return post.call(this, m);
  };
  new BroadcastChannel("sb-cocalc:" + project).onmessage = (e) => { if (e.data?.kind === "signed-out") sessionStorage.setItem("test-heard", "1"); };
  globalThis.__SAGEBRUSH_TEST_COCALC__ = {
    fetch: async () => new Response(JSON.stringify({ token: "tok-" + Math.random().toString(36).slice(2), exp: Date.now() + 900000, sid: "sid-" + project,
      project: { id: project, title: "Tabs " + project.slice(-2) }, account: { account_id: "11111111-1111-4111-8111-111111111111", name: "Tester" },
      host: { id: "h", connect_url: "https://h.cocalc.ai" }, path: "lab.ipynb" }), { status: 200, headers: { "content-type": "application/json" } }),
    connect: () => ({ close() {}, versions: async (ps) => ps.map((path) => ({ path, ...version })), read: async () => ({ bytes, version, sha256: "s1" }), list: async () => ({ entries: [] }) }),
  };
})();`;
const P = (n) => `6a1d2c3b-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

let cdp;
// (one tab: its own DevTools connection, the seam installed before any page script, landed on `project`)
async function openTab(project) {
  const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map(), events = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } else if (m.method) for (const f of [...events]) f(m); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 60000, what = expr) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } throw new Error(`timeout after ${ms / 1000} s: ${what}`); };
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: SEAM });
  // (any leave prompt is cancelled: what the page keeps or drops is the sign-out's doing, never a reload's)
  events.push((m) => { if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: false }); });
  await send("Page.navigate", { url: `${base}#code=TABS&project=${project}&path=lab.ipynb` });
  await until("/Files in CoCalc project/.test(document.querySelector('.sb-trust-bar')?.textContent ?? '') && document.querySelectorAll('#cells .cell').length > 0", 120000, `the entry opened in a tab of ${project}`);
  // (the button clicked through the page: several tabs share one headless window, where synthesized input reaches
  //  only one; none of these cases needs a user gesture)
  const click = async (label) => {
    const found = await ev(`(() => { const b = [...document.querySelectorAll('.sb-trust-bar button')].find((x) => x.textContent === ${JSON.stringify(label)} && !x.hidden); if (!b) return false; b.click(); return true; })()`);
    if (!found) throw new Error(`no button "${label}"`);
  };
  const status = () => ev("document.querySelector('.sb-trust-status')?.textContent ?? ''");
  // (a signed-out tab with nothing unsaved reloads: counted from here on)
  let loads = 0;
  events.push((m) => { if (m.method === "Page.loadEventFired") loads++; });
  const reloaded = async (ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms && !loads) await sleep(100); await sleep(500); return loads > 0; };
  // (after a reload: the page holds no session and shows no notebook)
  const empty = async () => ev(`({ session: sessionStorage.getItem("sb-cocalc-session"), cells: document.querySelectorAll("#cells .cell").length, status: document.querySelector("#status")?.textContent ?? "" })`);
  return { ev, send, until, events, click, status, reloaded, empty, id: t.id, close: async () => { try { ws.close(); await fetch(`http://127.0.0.1:${cdp}/json/close/${t.id}`); } catch {} } };
}
const STATUS = "document.querySelector('.sb-trust-status')?.textContent ?? ''";
const RECORD = (p) => `localStorage.getItem("sb-cocalc-signed-out:${p}:11111111-1111-4111-8111-111111111111")`;

try {
  at = "starting Chrome";
  cdp = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${cdp}/json/version`)).json(); break; } catch { await sleep(100); } }

  // ---- cases 1 and 2: three tabs of project 1 (A signs out; B clean; E with an edit), one of project 2 (control)
  at = "cases 1 and 2: opening four tabs";
  const A = await openTab(P(1)), B = await openTab(P(1)), E = await openTab(P(1)), D = await openTab(P(2));
  // (E types an edit, the read-only project refusing its save: unsaved. The notebook opens read-only while the entry
  // can't write (#6276), so its editor is unlocked first, standing for an edit that reached the notebook all the same)
  await E.ev(`(() => { sagebrush.notebook.setRunOnly(false); const ta = sagebrush.notebook.cells()[0].ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await E.send("Page.bringToFront");
  await E.send("Input.insertText", { text: " # mine" });
  at = "cases 1 and 2: A signs out";
  await A.click("Sign out of Sagebrush");
  ok(await A.reloaded(30000) && Number(await A.ev(RECORD(P(1)))) > 0, "1. A signs out: the record in localStorage, its page reloaded");
  const atPost = await A.ev(`sessionStorage.getItem("test-record-at-post")`);
  ok(atPost !== null && atPost !== "null" && Number(atPost) > 0, `1. A posted "signed-out" only once the record was in localStorage (${atPost})`);
  const bReloaded = await B.reloaded();
  const b = { heard: await B.ev(`sessionStorage.getItem("test-heard")`), ...(await B.empty()) };
  ok(b.heard === "1" && bReloaded && b.session === null && b.cells === 0, `1. B, clean: heard it, signed out too, its notebook taken away (reloaded with no session: ${JSON.stringify(b)})`);
  await E.until(`/^Signed out of Sagebrush in another tab of this project\\. This notebook has changes not saved/.test(${STATUS})`, 15000, "E told, with its unsaved edit");
  const e = await E.ev(`(() => { const bs = [...document.querySelectorAll('.sb-trust-bar button')]; const shown = (t) => bs.some((x) => x.textContent === t && !x.hidden); const ta = sagebrush.notebook.cells()[0].ta; return { code: ta.value, locked: ta.readOnly, main: getComputedStyle(document.querySelector("main")).display, dl: shown("Download this notebook"), discard: shown("Sign out and discard what isn't saved") }; })()`);
  ok(e.code.endsWith("# mine") && e.locked && e.main !== "none" && e.dl && e.discard, `2. E, with an unsaved edit: kept, the editor locked, Download and the discarding sign-out offered (${JSON.stringify(e)})`);
  const d = await D.ev(`({ status: ${STATUS}, rec: ${RECORD(P(2))}, cells: document.querySelectorAll("#cells .cell").length })`);
  ok(!/^Signed out/.test(d.status) && d.rec === null && d.cells > 0 && !(await D.reloaded(500)), `1. control: a tab of another project stays signed in (${JSON.stringify(d)})`);
  for (const t of [A, B, E, D]) await t.close();

  // ---- case 3: a sleeping tab and a discarded one (project 3)
  at = "case 3: opening three tabs";
  const A3 = await openTab(P(3)), S = await openTab(P(3)), R = await openTab(P(3));
  // (S asleep: frozen by the browser, holding its connections without answering. Sign-out can't delete this
  //  computer's history under it, so it is refused, said why, in bounded time, never left hanging (#6461's finding))
  await S.send("Page.setWebLifecycleState", { state: "frozen" });
  const t0 = Date.now();
  await A3.click("Sign out of Sagebrush");
  await A3.until(`/^Not signed out/.test(${STATUS})`, 15000, "A3's sign-out refused while S sleeps");
  const refused = { ms: Date.now() - t0, status: await A3.status(), rec: await A3.ev(RECORD(P(3))) };
  ok(refused.ms < 10000 && /history isn't deleted yet \(another Sagebrush tab of this project may still have it open\)\. This computer's drafts were cleared\. Its history will finish deleting once no other tab has it open/.test(refused.status) && refused.rec === null, `3. a tab asleep through the sign-out: refused within the wait, said why, nothing recorded (${JSON.stringify(refused)})`);
  // (R's session as a discarded tab keeps it, to come back with)
  const rSession = await R.ev(`sessionStorage.getItem("sb-cocalc-session")`);
  // (S wakes: it lets the history go; the sign-out, tried again, is done, and S, awake, hears it)
  await S.send("Page.setWebLifecycleState", { state: "active" });
  await sleep(500);
  await A3.click("Sign out of Sagebrush");
  ok(await A3.reloaded(30000) && Number(await A3.ev(RECORD(P(3)))) > 0, "3. once it wakes, the sign-out tried again is done: the record kept");
  const sReloaded = await S.reloaded();
  const sAfter = await S.empty();
  ok(sReloaded && sAfter.session === null && sAfter.cells === 0, `3. the tab that slept, awake: signed out too, its notebook taken away (${JSON.stringify(sAfter)})`);
  // (R, signed out by the broadcast, then restored as a discarded tab is, with its old session, and loaded again)
  await R.reloaded();
  await R.ev(`(sessionStorage.setItem("sb-cocalc-session", ${JSON.stringify(rSession)}), true)`);
  await R.send("Page.reload");
  await sleep(2000);
  const r = await R.empty();
  ok(rSession !== null && r.session === null && r.cells === 0 && /signed out of Sagebrush in another tab/.test(r.status), `3. a discarded tab restored with its older session: not reopened, said why, the session removed (${JSON.stringify(r)})`);
  const N = await openTab(P(3));
  ok(!/^Signed out/.test(await N.status()) && (await N.ev("document.querySelectorAll('#cells .cell').length")) > 0, "3. control: a landing after the sign-out opens the project");
  for (const t of [A3, S, R, N]) await t.close();

  // (a tab asleep as sign-out begins and awake 1.5 s later, well inside the wait: the first attempt is done)
  at = "case 3: a tab that wakes inside the wait";
  const A6 = await openTab(P(6)), S6 = await openTab(P(6));
  await S6.send("Page.setWebLifecycleState", { state: "frozen" });
  await A6.click("Sign out of Sagebrush");
  await sleep(1500);
  await S6.send("Page.setWebLifecycleState", { state: "active" });
  ok(await A6.reloaded(30000) && Number(await A6.ev(RECORD(P(6)))) > 0, "3. a tab that wakes 1.5 s into the sign-out: the first attempt done, not refused early");
  for (const t of [A6, S6]) await t.close();

  // ---- case 4: the reload after sign-out, bounded at 5 s (project 4 hindered, project 5 not)
  at = "case 4: the reload bound";
  const reloadAfter = async (t, hinder) => {
    if (hinder) await t.ev(`(sagebrush.trashTest.pause = (w) => w === "leased" ? new Promise(() => {}) : Promise.resolve(), true)`);
    let loaded = 0;
    t.events.push((m) => { if (m.method === "Page.loadEventFired" && !loaded) loaded = Date.now(); });
    const t0 = Date.now();
    await t.click("Sign out of Sagebrush");
    for (let i = 0; i < 150 && !loaded; i++) await sleep(100);
    return loaded ? loaded - t0 : null;
  };
  const L = await openTab(P(4));
  const hindered = await reloadAfter(L, true);
  ok(hindered !== null && hindered >= 4500 && hindered <= 9000, `4. the navigation lease never given back: the page still reloads, after about 5 s (${hindered} ms)`);
  const L2 = await openTab(P(5));
  const free = await reloadAfter(L2, false);
  ok(free !== null && free < 3000, `4. control: unhindered, it reloads at once (${free} ms)`);
  for (const t of [L, L2]) await t.close();
} catch (e) {
  ok(false, `${at}: ${e?.message ?? e}`);
} finally {
  await cleanup();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: sign-out across the entry's tabs, ${count} checks`);
process.exit(failures ? 1 : 0);
