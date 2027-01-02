// The pages, the tabs and the hands of the tests of typed text that comes back (test-typed-back.mjs, test-typed-back-more.mjs):
// the built site served as it is, a headless Chrome, and a file of this browser's opened in each of its editors, typed in, and
// its page left in each way.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
// (served as the site serves it, so a page left is kept for the Back button: serve.py's "no-store" would have none kept)
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 120, fetch: async (r) => {
  const u = new URL(r.url), a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  headers.set("cache-control", "no-cache");
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, B = await browser({ args: ["--host-resolver-rules=MAP plain.test 127.0.0.1"] }), REP = Number(process.env.REP ?? 1);
const asked = [];
B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") { asked.push(m.params.type); void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId); } });

const W = "window.__pageFiles.w", KEPT = "sb-host-file-kept:";
const go = async (P, path, ready) => { await P.send("Page.navigate", { url: origin + path }); await P.until(`document.readyState === "complete" && location.pathname === ${J(path.split("?")[0])} && ${ready}`, 30_000); };
const seen = (P, e, ms = 8000) => P.until(e, ms).then(() => true, () => false);
const row = (f) => `document.querySelector('#side-files-body [data-path=${J(f)}]')`;
// (what's there to type in, or to read, of the file shown)
const PANE = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`, FIELD = (page) => (page ? `document.querySelector(".code-page .code-edit textarea")` : `[...(${PANE})?.querySelectorAll('textarea.code-edit, .cm-content, [contenteditable="true"]') ?? []].find((e) => e.getClientRects().length)`);
const TEXT = (page) => (page ? `(document.querySelector(".code-page .code-edit textarea")?.value ?? document.querySelector(".code-page .code-src")?.textContent ?? "")` : `((e) => (e ? e.value ?? e.innerText : (${PANE})?.querySelector(".file-body")?.innerText ?? ""))(${FIELD(false)})`);
const EDIT = (page) => (page ? `document.querySelector(".code-page .code-toggle:not([disabled])")` : `[...(${PANE})?.querySelectorAll(".mode-toggle") ?? []].find((b) => b.getClientRects().length && /Edit/.test(b.textContent))`);

const A = await B.tab(); // (another tab, which looks at the files and writes in them)
await go(A, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
const read = (f) => A.ev(`${W}.read(${J(f)}).then((r) => new TextDecoder().decode(r.content), (e) => "ERR " + e.message)`);
const write = (f, t) => A.ev(`${W}.putFile(${J(f)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
const kept = (f) => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && JSON.parse(k.slice(${KEPT.length}))[1] === ${J(f)}).map((k) => JSON.parse(localStorage.getItem(k)).text)`);
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await f()) return true; return false; };

const open = async (P, f, page) => {
  if (page) { const fid = await A.ev(`${W}.stat(${J(f)}).then((e) => e.fid)`); await go(P, `/?code=${fid}`, `!!document.querySelector(".code-page .code-body :is(.code-src, .code-edit)")`); return; }
  await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
  await P.until(`!!${row(f)}`, 15_000);
  await P.ev(`(${row(f)}.click(), 1)`);
  await P.until(`(${PANE})?.textContent.includes(${J(f.slice(1))})`, 15_000);
};
/** the file opened and "zqzq" typed at its end (`shown`: done once the file is shown, before anything is typed) */
const typeIn = async (P, f, page, shown) => {
  await open(P, f, page);
  await P.send("Page.bringToFront");
  await P.until(`/first/.test(${TEXT(page)})`, 15_000);
  await shown?.();
  if (!(await P.ev(`!!(${FIELD(page)})`))) await P.ev(`(${EDIT(page)}?.click(), 1)`);
  await P.until(`!!(${FIELD(page)})`, 15_000);
  await P.ev(`(() => { const e = ${FIELD(page)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); else { const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); } })()`);
  asked.length = 0;
  for (const c of "zqzq") { const k = { key: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, ...k }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }); }
  if (!(await P.ev(`/zqzq/.test(${TEXT(page)})`))) throw new Error(`not typed in ${f}`);
};
/** the same in the file's own page that is open already */
const typeIn2 = async (P) => {
  await P.send("Page.bringToFront");
  if (!(await P.ev(`!!(${FIELD(true)})`))) await P.ev(`(${EDIT(true)}?.click(), 1)`);
  await P.until(`!!(${FIELD(true)})`, 15_000);
  await P.ev(`(() => { const e = ${FIELD(true)}; e.focus(); e.setSelectionRange(e.value.length, e.value.length); })()`);
  await P.send("Input.insertText", { text: "zqzq" });
};
const HOW = {
  "a link": async (P) => { await P.send("Runtime.evaluate", { expression: `(() => { const a = document.createElement("a"); a.href = "/version.json"; document.body.append(a); a.click(); })()`, userGesture: true }); await P.until(`location.pathname === "/version.json" && document.readyState === "complete"`, 15_000); return P; },
  "a reload": async (P) => { await P.ev(`(window.__was = 1, 1)`); await P.send("Runtime.evaluate", { expression: "location.reload()", userGesture: true }); await P.until(`!window.__was && document.readyState === "complete"`, 30_000); return P; },
  "the tab closed": async (P) => { await P.send("Page.close").catch(() => {}); await sleep(300); return B.tab(); },
};
const EDITORS = { txt: [".txt", false, "a .txt beside a chat"], md: [".md", false, "a .md beside a chat"], py: [".py", false, "a .py beside a chat"], page: [".py", true, "a .py on its own page"], pagemd: [".md", true, "a .md on its own page"] };
/** The same page at an address a browser gives no crypto.subtle: plain http, as one's own server on the network. */
export const plainOrigin = origin.replace("127.0.0.1", "plain.test");
export const end = async () => { await B.close(); site.stop(true); dist.kill(); };
export { sleep, J, B, origin, REP, asked, W, KEPT, go, seen, row, PANE, FIELD, TEXT, EDIT, A, read, write, kept, until, open, typeIn, typeIn2, HOW, EDITORS };
