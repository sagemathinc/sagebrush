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
const B = await browser({ plain: true });
// (a selection in the last message, copied and pasted with the browser's own commands)
const LAST = `[...document.querySelectorAll('#log .user .bubble')].at(-1)`;
const command = async (P, c) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: c[0], commands: type === "keyDown" ? [c] : [] }); await sleep(80); };
const pasted = async (P) => {
  await P.ev(`(() => { const d = document.createElement('div'); d.contentEditable = 'true'; d.id = 'x-paste'; d.style.cssText = 'position:fixed;left:0;top:0'; document.body.append(d); d.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); window.__got = { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') }; }); window.__got = null; d.focus(); return true; })()`);
  await command(P, "paste");
  return P.ev(`(document.getElementById('x-paste').remove(), window.__got)`);
};
const copied = async (P, select) => {
  const before = await P.ev(`(() => { const root = ${LAST}, s = getSelection(), $ = (q) => root.querySelector(q); document.activeElement?.blur(); (${select})(root, s, $); window.__sel = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset]; return root.innerHTML; })()`);
  await command(P, "copy");
  const same = await P.ev(`(() => { const s = getSelection(), root = ${LAST}; return JSON.stringify([root.innerHTML === ${JSON.stringify(before)}, [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset].every((x, i) => x === window.__sel[i])]); })()`);
  return { ...(await pasted(P)), same };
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

  // (copied twice at once, the page busy between: the same, and the message is as it was)
  {
    const drawn = `${LAST}.innerHTML`, was = await P.ev(drawn);
    await P.ev(`(getSelection().selectAllChildren(${LAST}), true)`);
    const [a, b] = await P.ev(`(() => { const out = [], f = (e) => out.push(e.clipboardData.getData("text/plain") || String(getSelection())); addEventListener("copy", f); document.execCommand("copy"); document.execCommand("copy"); removeEventListener("copy", f); return out; })()`);
    await sleep(100);
    const now = await P.ev(drawn), sel = await P.ev(`getSelection().toString() !== "" && !getSelection().isCollapsed`);
    ok(a === b && a.includes("\\(") && now === was && sel, "copied twice at once: the same both times, and the message is drawn as before", { a, b, now: now.slice(0, 300), was: was.slice(0, 300) });
  }

  // (…the selection made shorter or longer between, also backwards: what is selected then, in the text and the HTML)
  await said(P, "Take $x+y$ now", 1);
  for (const [name, sel, way, want] of [
    ["shorter, its end in the formula", from(`$('p').firstChild`, 0, `$('p').lastChild`, 0), "backward", "Take $x+y$"],
    ["shorter, its start in the formula", from(`$('p').lastChild`, 4, `$('p').firstChild`, 5), "forward", "$x+y$ now"],
    ["longer", from(`$('p').firstChild`, 0, `$('p').lastChild`, 0), "forward", "Take $x+y$"],
  ]) {
    const was = await P.ev(`${LAST}.innerHTML`);
    await P.ev(`(() => { const root = ${LAST}, s = getSelection(), $ = (q) => root.querySelector(q); (${sel})(root, s, $); document.execCommand('copy'); s.modify('extend', ${JSON.stringify(way)}, 'character'); document.execCommand('copy'); return true; })()`);
    await sleep(100);
    const drawn = await P.ev(`${LAST}.innerHTML`), got = await pasted(P);
    ok(got.text.replace(/\u00a0/g, " ").trim() === want && got.html.includes("$x+y$") && drawn === was, `copied, the selection made ${name}, and copied again at once: ${want}`, got);
  }

  // (dragged with the mouse from or to a place inside an address, either way: all of the address)
  const drag = async (a, b) => {
    const [p, q] = await P.ev(`(() => { const root = ${LAST}; root.scrollIntoView({ block: 'center' }); getSelection().removeAllRanges(); const at = ([where, i]) => { const c = root.querySelector('.sb-chip'), own = (n) => { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let l = null; while (w.nextNode()) if (w.currentNode.data.includes("notes")) l = w.currentNode; return l; }; const text = where === 'chip' ? own(c) : [...root.querySelector('p').childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).at(where === 'first' ? 0 : -1), r = document.createRange(), k = i < 0 ? text.length + i : i; r.setStart(text, k); r.setEnd(text, k + 1); const b = r.getBoundingClientRect(); return [i < 0 ? b.right - 1 : b.left + 1, b.top + b.height / 2]; }; return [at(${JSON.stringify(a)}), at(${JSON.stringify(b)})]; })()`);
    const mouse = (type, [x, y], buttons) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
    await mouse("mousePressed", p, 1);
    for (const f of [0.3, 0.7, 1]) await mouse("mouseMoved", [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], 1);
    await mouse("mouseReleased", q, 0);
    return P.ev(`(() => { const s = getSelection(), c = ${LAST}.querySelector('.sb-chip'); return [s.anchorNode, s.focusNode].map((n) => c.contains(n)); })()`);
  };
  for (const [text, a, b, want] of [["Save $x$ in browser:/notes.md", ["first", 0], ["chip", -3], "Save $x$ in browser:/notes.md"], ["See browser:/notes.md for $y$ there", ["chip", 1], ["last", -1], "browser:/notes.md for $y$ there"]]) for (const back of [false, true]) {
    if (!back) { await said(P, text, 1); await P.until(`!!${LAST}.querySelector('.sb-chip')`, 5000); }
    const inside = await drag(...(back ? [b, a] : [a, b]));
    r = await copied(P, `() => {}`);
    ok(inside.filter(Boolean).length === 1 && r.text.trim() === want && r.html.includes("browser:/notes.md") && kept(r), `dragged ${back ? "backwards" : "forwards"}, ${a[0] === "chip" ? "one end" : "the end"} inside an address: ${want}`, { inside, r, chip: await P.ev(`${LAST}.querySelector('.sb-chip').outerHTML`) });
  }
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { ok(false, "the test ran to its end: " + e); } finally { await B.close(); server.kill(); }
if (failures) { console.log(`FAIL: ${failures}`); process.exit(1); }
console.log("ok: copying formulas");
