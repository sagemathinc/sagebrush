// ci: web-artifacts.1 order=51 runner=bun chrome
// Copying a selection with formulas on the Agents page: each formula once, as its TeX, the words around it as they are.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-copy-math.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const url = `http://127.0.0.1:${sitePort}/agents/?ui=next&speed=20&chat`;
const B = await browser();
// (what a copy of the selection from one place to another puts on the clipboard; null: left to the browser)
const copied = (P, range) => P.ev(`(() => {
  const root = [...document.querySelectorAll('#log .user .bubble')].at(-1), r = document.createRange(), s = getSelection();
  (${range})(r, root);
  s.removeAllRanges(); s.addRange(r);
  let got = null;
  const on = (e) => { got = e.defaultPrevented ? { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') } : null; };
  addEventListener('copy', on); document.execCommand('copy'); removeEventListener('copy', on);
  return got;
})()`);
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), true)`);
  await P.navigate(url);
  const said = "So **here** is $e^{-x^2}$ and\n$a<b$.\n\n$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}$$\n\nno formula in this one";
  await P.draft(said);
  await P.ev(`(document.querySelector('#send').click(), true)`);
  await P.until(`document.querySelectorAll('#log .user .katex').length === 3`, 20000);

  const all = await copied(P, `(r, root) => r.selectNodeContents(root)`);
  ok(all?.text.trim() === "So here is $e^{-x^2}$ and $a<b$.\n\n$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}$$\n\nno formula in this one", "the whole message: each formula once, as its TeX", all);
  ok(/<strong>here<\/strong>/.test(all?.html) && !/katex/.test(all?.html) && all.html.includes("$a&lt;b$"), "…as HTML too, its bold kept", all?.html);
  const part = await copied(P, `(r, root) => { const m = root.querySelector('.math.display .katex-html'); r.setStart(m, 0); r.setEnd(m, 1); }`);
  ok(part?.text.trim() === "$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}$$", "a formula selected in part, as with the mouse: all of it", part);
  const over = await copied(P, `(r, root) => { r.setStart(root.querySelector('p').firstChild, 0); const h = root.querySelectorAll('.math')[0].querySelector('.katex-html'); r.setEnd(h, 1); }`);
  ok(over?.text === "So here is $e^{-x^2}$", "words and the formula the selection ends in", over);
  const none = await copied(P, `(r, root) => r.selectNodeContents([...root.querySelectorAll('p')].at(-1))`);
  ok(none === null, "no formula in it: the browser's own copy", none);
  // (and pasted into the message box: the formula again)
  await P.ev(`(() => { const t = document.querySelector('#editor textarea') ?? document.querySelector('#editor .ProseMirror, #editor [contenteditable]'), d = new DataTransfer(); t.focus(); d.setData('text/plain', ${JSON.stringify(part?.text ?? "")}); d.setData('text/html', ${JSON.stringify(part?.html ?? "")}); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
  await P.until(`document.querySelector('#editor').innerHTML.includes('frac')`, 5000).catch(() => {});
  ok(await P.ev(`document.querySelector('#editor').innerHTML.includes('frac')`), "pasted into the message box: its TeX", await P.ev(`document.querySelector('#editor').innerHTML.slice(0, 400)`));
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { ok(false, "the test ran to its end: " + e); } finally { await B.close(); server.kill(); }
if (failures) { console.log(`FAIL: ${failures}`); process.exit(1); }
console.log("ok: copying formulas");
