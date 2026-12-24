// ci: web-artifacts.1 order=51 runner=bun chrome
// Copying a selection with formulas on the Agents page (its next UI), read back by a real paste: each formula once, as its
// TeX, and all around it as the browser copies it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-copy-math.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 1200) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const url = `http://127.0.0.1:${sitePort}/agents/?ui=next&speed=20&chat`;
const B = await browser();
// (a selection in the last message, copied and pasted with the browser's own commands)
const LAST = `[...document.querySelectorAll('#log .user .bubble')].at(-1)`;
const command = async (P, c) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: c[0], commands: type === "keyDown" ? [c] : [] }); await sleep(80); };
const copied = async (P, select) => {
  const before = await P.ev(`(() => { const root = ${LAST}, s = getSelection(), $ = (q) => root.querySelector(q); document.activeElement?.blur(); (${select})(root, s, $); window.__sel = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset]; return root.innerHTML; })()`);
  await command(P, "copy");
  const same = await P.ev(`(() => { const s = getSelection(), root = ${LAST}; return JSON.stringify([root.innerHTML === ${JSON.stringify(before)}, [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset].every((x, i) => x === window.__sel[i])]); })()`);
  await P.ev(`(() => { const d = document.createElement('div'); d.contentEditable = 'true'; d.id = 'x-paste'; d.style.cssText = 'position:fixed;left:0;top:0'; document.body.append(d); d.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); window.__got = { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') }; }); window.__got = null; d.focus(); return true; })()`);
  await command(P, "paste");
  const got = await P.ev(`(document.getElementById('x-paste').remove(), window.__got)`);
  return { ...got, same };
};
const from = (a, i, b, j) => `(root, s, $) => { const [x, y] = [${a}, ${b}]; s.setBaseAndExtent(x, ${i}, y, ${j}); }`;
const all = `(root, s) => s.selectAllChildren(root)`;
const said = async (P, text, n) => {
  const k = await P.ev(`document.querySelectorAll('#log .user').length`);
  await P.draft(text);
  await P.ev(`(document.querySelector('#send').click(), true)`);
  await P.until(`document.querySelectorAll('#log .user').length === ${k + 1} && ${LAST}.querySelectorAll('.katex').length === ${n}`, 20000);
  await P.until(`document.querySelector('#stop').hidden`, 30000);
};
const kept = (r) => r.same === "[true,true]";
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), true)`);
  await P.navigate(url);

  const INT = "$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}$$";
  await said(P, `So **here** is $e^{-x^2}$ and $a<b$.\n\n${INT}\n\nno formula in this one`, 3);
  let r = await copied(P, all);
  ok(r.text.trim().replace(/\n+/g, "\n") === `So here is $e^{-x^2}$ and $a<b$.\n${INT}\nno formula in this one`, "the whole message: each formula once, as its TeX", r);
  ok(/<(strong|b)\b[^>]*>here</.test(r.html) && !/katex/.test(r.html) && r.html.includes("$a&lt;b$"), "…as HTML too, its bold kept", r.html);
  ok(kept(r), "…the message and the selection as they were", r.same);
  r = await copied(P, from(`$('.math.display .katex-html')`, 0, `$('.math.display .katex-html')`, 1));
  ok(r.text.trim() === INT && kept(r), "a formula selected in part, as with the mouse: all of it", r);
  r = await copied(P, from(`$('p').firstChild`, 0, `$('.math .katex-html')`, 1));
  ok(r.text === "So here is $e^{-x^2}$" && kept(r), "words and the formula the selection ends in", r);
  r = await copied(P, `(root, s) => s.selectAllChildren([...root.querySelectorAll('p')].at(-1))`);
  ok(r.text.trim() === "no formula in this one", "no formula in it: the browser's own copy", r);

  await said(P, "Take $x$ now", 1);
  r = await copied(P, from(`$('p').firstChild`, 4, `$('p').lastChild`, 1));
  ok(r.text.replace(/\u00a0/g, " ") === " $x$ " && kept(r), "the blanks selected around a formula stay", r);
  r = await copied(P, from(`$('p').firstChild`, 0, `$('.math')`, 0));
  ok(r.text.replace(/\u00a0/g, " ") === "Take " && !/\$/.test(r.html), "a formula nothing is selected of isn't copied", r);
  r = await copied(P, from(`$('p').lastChild`, 3, `$('p').firstChild`, 1));
  ok(r.text === "ake $x$ no" && kept(r), "selected backwards: the same, and still backwards", r);

  await said(P, "**First $y$ last**\n\n3. apple $a$\n4. pear $b$", 3);
  r = await copied(P, from(`$('strong').firstChild`, 2, `$('strong').lastChild`, 3));
  ok(r.text === "rst $y$ la" && /<(strong|b)\b|font-weight:\s*(bold|[67]00)/.test(r.html), "inside bold words: bold in the HTML", r);
  r = await copied(P, from(`$('ol li').firstChild`, 0, `$('ol li:last-child')`, `$('ol li:last-child').childNodes.length`));
  ok(/<ol[^>]*start="3"/.test(r.html) && /apple \$a\$/.test(r.text) && /pear \$b\$/.test(r.text), "over a list's items: a list, with its numbers", r);

  // (what is copied, sent again, is the same formulas)
  for (const [text, n, want] of [["$$x % note\n+ y$$", 1, "$$x % note\n+ y$$"], ["Value \\(x\\)2 cm", 1, "Value \\(x\\)2 cm"], ["\\(p\\)\\(q\\) and $r$", 3, "\\(p\\)\\(q\\) and $r$"], ["so \\(\\text{if $k$}\\)", 1, "so \\(\\text{if $k$}\\)"]]) {
    await said(P, text, n);
    const tex = () => P.ev(`JSON.stringify([...${LAST}.querySelectorAll('.math')].map((m) => [m.dataset.tex, m.querySelector('.katex-html')?.textContent]))`);
    const was = await tex();
    r = await copied(P, all);
    ok(r.text.trim() === want, `copied: ${JSON.stringify(text)}`, r);
    await said(P, r.text.trim(), n);
    ok((await tex()) === was, "…and sent again, the same formulas", [was, await tex()]);
  }

  // (an address beside it: its name as it is)
  await P.ev(`(() => { const p = ${LAST}.querySelector('p') ?? ${LAST}, c = document.createElement('span'); c.className = 'sb-chip'; c.dataset.addr = 'browser:/a  b.md'; c.textContent = 'a  b.md'; p.prepend(c, ' '); return true; })()`);
  r = await copied(P, all);
  ok(r.text.startsWith("browser:/a  b.md so \\(") && r.html.includes("a  b.md") && kept(r), "an address beside a formula: its text as it is, in the HTML too", r);
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { ok(false, "the test ran to its end: " + e); } finally { await B.close(); server.kill(); }
if (failures) { console.log(`FAIL: ${failures}`); process.exit(1); }
console.log("ok: copying formulas");
