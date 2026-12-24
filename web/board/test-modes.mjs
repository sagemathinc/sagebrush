// ci: web-browser/board-b order=50
// Code items in several languages on one board (codes.ts, doc.ts; William's
// item 16, option A): an item's own `mode`, else the board's; each language
// its own interpreter, made when its first item runs; names shared, and
// reruns, only within a language (a name from another is that language's
// undefined name); a badge only on an item whose language is not the
// board's; the board's language changed: the items without their own move
// to it.  A board in one language has one interpreter, as before.  Serve
// web/dist first (python3 web/serve.py 8765), then
//   node web/board/test-modes.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-modes-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, "--window-size=1280,900", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
};
// (an answer that never comes, the page or the browser gone, fails by name instead of leaving node nothing to wait for)
const send = (method, params = {}, ms = 60000) => new Promise((resolve, reject) => { const id = ++n, timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: no answer within ${ms / 1000} s`)); }, ms); waiting.set(id, (r) => { clearTimeout(timer); resolve(r); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const until = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const B = "window.sagebrush.board";
const outputs = () => ev(`${B}.outputs().then((os) => Object.fromEntries(os.map((o) => [o.id, { state: o.state, output: o.output.trim() }])))`);
const engines = () => ev("document.querySelectorAll('.board-code-engine').length");
const settled = (ids) => until(`${B}.outputs().then((os) => ${JSON.stringify(ids)}.every((id) => { const o = os.find((x) => x.id === id); return o && (o.state === '' || o.state === 'failed' || o.state === 'error'); }))`, 90000);

try {
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  // (a board of one language first: one interpreter)
  await send("Page.navigate", { url: `${base}board/?runner=0&gate=0&fresh=${Math.random()}` });
  if (!(await until(`${B}?.snapshot().items.length > 0`, 60000))) throw new Error("the board did not open");
  await ev(`${B}.load(${JSON.stringify({ title: "One", nodes: [{ id: "p", code: "1 + 1" }] })}).then(() => 1)`);
  check(await settled(["p"]), "(the one-language board ran)");
  check((await engines()) === 1, "a board in one language: one interpreter: " + (await engines()));
  // (its code highlighted once its interpreter is ready: made as its items came, after the code was first drawn, UI-C5A-1)
  check(await until("[...document.querySelectorAll('.board-code-src')].length > 0 && [...document.querySelectorAll('.board-code-src')].every((e) => !!e.querySelector('span'))", 30000), "the code highlighted once its interpreter is ready: " + JSON.stringify(await ev("[...document.querySelectorAll('.board-code-src')].map((e) => e.innerHTML.slice(0, 80))")));

  // three languages: Python (the board's), Sage and MATLAB items
  await send("Page.navigate", { url: `${base}board/?runner=0&gate=0&fresh=${Math.random()}` });
  await until(`${B}?.snapshot().items.length > 0`, 60000);
  const DOC = { title: "Languages", nodes: [
    { id: "a", title: "myval in Python", code: "myval = 6" },
    { id: "b", title: "myval * 7", code: "print(myval * 7)" },
    { id: "s1", title: "y in Sage", mode: "sage", code: "y = factor(12)" },
    { id: "s2", title: "y", mode: "sage", code: "print(y)" },
    { id: "s3", title: "myval in Sage?", mode: "sage", code: "print(myval)" },
    { id: "m1", title: "MATLAB", mode: "matlab", code: "z = 3;\ndisp(z * 2)" },
  ] };
  await ev(`${B}.load(${JSON.stringify(DOC)}).then(() => 1)`);
  check(await settled(["a", "b", "s1", "s2", "s3", "m1"]), "(every item ran: " + JSON.stringify(await outputs()) + ")");
  let o = await outputs();
  check(o.b?.output === "42", "a Python item reads a Python name: " + JSON.stringify(o.b));
  check(o.s2?.output === "2^2 * 3", "a Sage item reads a Sage name, in Sage: " + JSON.stringify(o.s2));
  check(o.m1?.output === "6", "a MATLAB item runs in MATLAB: " + JSON.stringify(o.m1));
  check(o.s3?.state === "failed" && /NameError|not defined/.test(o.s3.output), "a Python name in a Sage item: Sage's undefined name, nothing shared: " + JSON.stringify(o.s3));
  check((await engines()) === 3, "three languages: three interpreters: " + (await engines()));
  // the badge: only on the items in a language not the board's
  // (in id order: the order they are drawn in is the board's, not this test's)
  const badges = await ev("Object.fromEntries([...document.querySelectorAll('.board-lang')].map((b) => [[...window.board.cache].find(([, e]) => e.contains(b))?.[0], b.textContent]).sort(([x], [y]) => (x < y ? -1 : 1)))");
  check(JSON.stringify(badges) === JSON.stringify({ m1: "MATLAB", s1: "Sage", s2: "Sage", s3: "Sage" }), "a language badge on the Sage and MATLAB items only: " + JSON.stringify(badges));
  // a change in one language reruns its dependents there only
  await ev(`${B}.edit((d) => { d.nodes.find((n) => n.id === "s1").code = "y = factor(30)"; }).then(() => 1)`);
  check(await until(`${B}.outputs().then((os) => os.find((x) => x.id === 's2')?.output.trim() === '2 * 3 * 5')`, 60000), "an edit to a Sage item reruns what reads it in Sage: " + JSON.stringify((await outputs()).s2));
  o = await outputs();
  check(o.b?.output === "42", "...and the Python items are as they were");
  // the board's language changed to Sage: its items without their own move to Sage, where x is now shared
  await ev(`${B}.edit((d) => { d.mode = "sage"; }).then(() => 1)`);
  check(await until(`${B}.outputs().then((os) => os.find((x) => x.id === 's3')?.output.trim() === '6')`, 90000), "the board's language now Sage: the Python items run in Sage, and s3 reads their myval: " + JSON.stringify(await outputs()));
  const badges2 = await ev("[...document.querySelectorAll('.board-lang')].map((b) => b.textContent).join()");
  check(badges2 === "MATLAB", "...and only MATLAB is badged now: " + badges2);
  // the document as written: an item's mode kept, the board's too
  const kept = await ev(`(() => { const d = ${B}.snapshot().doc; return [d.mode, d.nodes.find((n) => n.id === 's1').mode, d.nodes.find((n) => n.id === 'a').mode ?? null]; })()`);
  check(JSON.stringify(kept) === JSON.stringify(["sage", "sage", null]), "the document keeps each item's own mode: " + JSON.stringify(kept));
  // a mode that is not a language: left out (the board's)
  const cleaned = await ev(`(() => { ${B}.load({ nodes: [{ id: "q", code: "1", mode: "cobol" }, { id: "r", text: "no code", mode: "sage" }] }); const d = ${B}.snapshot().doc; return [d.nodes[0].mode ?? null, d.nodes[1].mode ?? null]; })()`);
  check(JSON.stringify(cleaned) === "[null,null]", "a mode not a language, or on a note without code, is left out: " + JSON.stringify(cleaned));

  // an item moved to another language: its stored preview (the other
  // language's output) is not shown held as this one's; it runs there (the correctness review)
  const PV = { title: "Preview", nodes: [{ id: "pv", code: "print(2^3)", preview: { at: "2026-10-15T10:00:00Z", ms: 12000, total: 12000, outputs: [{ output_type: "stream", name: "stdout", text: "STALE 1\n" }] } }] };
  await ev(`${B}.load(${JSON.stringify(PV)}).then(() => 1)`);
  check(await until(`${B}.outputs().then((os) => /STALE/.test(os.find((x) => x.id === 'pv')?.output ?? ''))`, 30000), "(an item with a stored preview: shown, held: " + JSON.stringify(await outputs()) + ")");
  await ev(`${B}.edit((d) => { d.nodes[0].mode = "sage"; }).then(() => 1)`);
  check(await until(`${B}.outputs().then((os) => { const o = os.find((x) => x.id === 'pv'); return o?.state === '' && o.output.trim() === '8'; })`, 90000), "moved to Sage: run there (2^3 is 8), not its Python preview held: " + JSON.stringify((await outputs()).pv));

  // the words that name a language name the item's (William): a Magma
  // board's Code tool and a new code item's placeholder say Magma; an item
  // with its own language, written in place, says its own
  await ev(`${B}.load(${JSON.stringify({ title: "Magma", mode: "magma", nodes: [{ id: "n", title: "N", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
  await ev(`${B}.editing(true), 1`);
  await sleep(300);
  const tool = await ev("[...document.querySelectorAll('.board-toolbar [data-tool=code][data-tip]')].map((e) => e.dataset.tip)");
  check(tool.length > 0 && tool.every((t) => /^Add a note with Magma code/.test(t)), "a Magma board: the Code tool says Magma: " + JSON.stringify(tool));
  // (the toolbar's menu, drawn when it opens, on document.body: its Code row too; and as the board's language changes, the correctness review's UI-231-1)
  const menuRow = () => ev("document.querySelector('.board-toolbar-panel [data-tool=code][title]')?.title ?? null");
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  check(/^Add a note with Magma code/.test((await menuRow()) ?? ""), "...and the Code row of the toolbar's menu: " + (await menuRow()));
  await ev(`${B}.edit((d) => { d.mode = "sage"; }).then(() => 1)`);
  check(await until("/^Add a note with Sage code/.test(document.querySelector('.board-toolbar-panel [data-tool=code][title]')?.title ?? '') && /^Add a note with Sage code/.test(document.querySelector('.board-toolbar button[data-tool=code]')?.dataset.tip ?? '')", 5000), "the board's language changed to Sage, the menu open: its row and the button say Sage: " + (await menuRow()));
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  check(/^Add a note with Sage code/.test((await menuRow()) ?? ""), "...and the menu opened again: " + (await menuRow()));
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  // (a code item of the board, empty, written in place: as a new one is)
  await ev(`${B}.editing(false), 1`);
  await ev(`${B}.load(${JSON.stringify({ title: "Magma", mode: "magma", nodes: [{ id: "c", title: "New", code: "", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
  await ev(`${B}.editing(true), 1`);
  await sleep(300);
  await ev("(() => { const r = window.board.clientRect('c'); const x = r.left + 30, y = r.top + 12; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()");
  check(await until("/^Magma \\(Shift\\+Enter runs it/.test(document.querySelector('.board-editing .be-code')?.placeholder ?? '')", 5000), "...and a code item's placeholder, written in place: " + (await ev("document.querySelector('.board-editing .be-code')?.placeholder ?? null")));
  await ev(`${B}.editing(false), 1`);
  await ev(`${B}.load(${JSON.stringify({ title: "Own", nodes: [{ id: "s", title: "In Sage", mode: "sage", code: "", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
  await ev(`${B}.editing(true), 1`);
  await sleep(300);
  await ev("(() => { const r = window.board.clientRect('s'); const x = r.left + 30, y = r.top + 12, el = document.elementFromPoint(x, y); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()");
  check(await until("/^Sage \\(Shift\\+Enter runs it/.test(document.querySelector('.board-editing .be-code')?.placeholder ?? '')", 5000), "an item in Sage on a Python board, written in place: its placeholder says Sage: " + (await ev("document.querySelector('.board-editing .be-code')?.placeholder ?? null")));
  // (an interpreter ready while an item is written: the code items are built again, but not that one, whose fields went
  // from under the person typing; the check above was red now and then for it)
  const typed = await ev("(() => { const f = document.querySelector('.board-editing .be-code'); if (!f) return 'no field'; f.focus(); f.value = '2 + 3'; f.dispatchEvent(new Event('input', { bubbles: true })); window.board.setCode(window.board.code); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(!f.isConnected ? 'its field gone' : document.activeElement !== f ? 'its focus gone' : f.value)))); })()");
  check(typed === "2 + 3", "an interpreter ready while an item is written: its field, what is typed and the focus stay: " + typed);
  await ev(`${B}.editing(false), 1`);
  check(await until(`${B}.snapshot().doc.nodes[0].code === '2 + 3' && !document.querySelector('.board-editing') && document.querySelector('.board-code-src')?.textContent.trim() === '2 + 3' && !!document.querySelector('.board-code-run')`, 5000), "...and, left, it is kept and shown with its code and its Run button: " + (await ev(`JSON.stringify([${B}.snapshot().doc.nodes, !!document.querySelector('.board-editing'), document.querySelector('.board-code-src')?.outerHTML.slice(0, 300), !!document.querySelector('.board-code-run')])`)));
  await ev(`${B}.editing(false), 1`);

  // (the same with a real start, on a page that has just opened: a few characters typed before the Magma interpreter is
  // ready. Its readiness is held until they are typed, so that a fast start can't come first)
  await send("Page.navigate", { url: `${base}board/?runner=0&gate=0&fresh=${Math.random()}` });
  await until(`${B}?.snapshot().items.length > 0`, 60000);
  await ev("(() => { const b = window.board, real = b.setCode.bind(b), held = []; window.__ready = 0; let typed = false; b.setCode = (h) => { if (!typed) held.push(h); else { real(h); window.__ready++; } }; window.__typed = () => { typed = true; for (const h of held.splice(0)) b.setCode(h); }; return 1; })()");
  await ev(`${B}.load(${JSON.stringify({ title: "Starting", mode: "magma", nodes: [{ id: "m", title: "Typed early", code: "", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
  await ev(`${B}.editing(true), 1`);
  await ev("(() => { const r = window.board.clientRect('m'); const x = r.left + 30, y = r.top + 12; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()");
  check(await until("!!document.querySelector('.board-editing .be-code')", 5000), "(an item opened while its interpreter starts)");
  await ev("document.querySelector('.board-editing .be-code')?.focus(), 1");
  await send("Input.insertText", { text: "x := 2;" });
  await ev("window.__typed(), 1");
  check((await until("window.__ready > 0", 90000)) && (await settled(["m"])), "(its interpreter ready, after the typing)");
  await send("Input.insertText", { text: " x;" });
  const early = await ev("document.querySelector('.board-editing .be-code')?.value ?? null");
  check(early === "x := 2; x;", "typed before the interpreter is ready, and on after it: all of it there: " + early);
  await ev(`${B}.editing(false), 1`);
  check(await until(`${B}.outputs().then((os) => os.find((o) => o.id === 'm')?.output.trim() === '2' && ${B}.snapshot().doc.nodes[0].code === 'x := 2; x;' && !!document.querySelector('.board-code-run'))`, 90000), "...and, left, it is kept, runs and has its Run button: " + JSON.stringify(await outputs()));

  // An item written in place while its interpreter, its language or its approval changes (an agent's edit, say): the
  // fields, the caret and the focus stay; what is shown beside them is as it is for any other item.
  const written = (id) => ev(`(() => {
    const el = document.querySelector('.board-editing[data-code="${id}"]'), f = el?.querySelector('.be-code'), out = el && [...el.querySelectorAll('.board-code-out')];
    return el && { code: f.value, caret: [f.selectionStart, f.selectionEnd], focus: document.activeElement === f, says: f.placeholder.split(' (Shift')[0], out: out.map((o) => o.textContent.trim()), dim: out.map((o) => getComputedStyle(o).opacity), stale: el.classList.contains('code-stale'), badge: [...el.querySelectorAll('.board-lang')].map((b) => b.textContent), run: el.querySelectorAll('.board-code-run').length, others: [...document.querySelectorAll('.board-code:not(.board-editing) .board-code-out')].map((o) => getComputedStyle(o).opacity) };
  })()`);
  const write = async (id, caret) => {
    await ev(`${B}.editing(true), 1`);
    await ev(`(() => { const r = window.board.clientRect('${id}'); const x = r.left + 30, y = r.top + 12; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()`);
    if (!(await until("!!document.querySelector('.board-editing .be-code')", 5000))) return;
    await ev(`(() => { const f = document.querySelector('.board-editing .be-code'); f.focus(); f.setSelectionRange(${caret}); return 1; })()`);
  };
  const same = async (id, want) => {
    const t = Date.now();
    let w;
    do { w = await written(id); if (w && Object.entries(want).every(([k, v]) => JSON.stringify(w[k]) === JSON.stringify(v))) return [true, ""]; await sleep(100); } while (Date.now() - t < 30000);
    return [false, JSON.stringify(w)];
  };
  const board = (n) => ({ title: "Approved", nodes: [{ id: "a", title: "A", code: "print(6)", x: 0, y: 0, w: 300 }, { id: "b", title: "B", code: "print(7)", x: 0, y: 200, w: 300 }].slice(0, n) });
  const stays = { caret: [2, 4], focus: true, run: 1 };

  // its language changed: the new interpreter's output only, the badge, and its field names the language
  await send("Page.navigate", { url: `${base}board/?runner=0&gate=0&fresh=${Math.random()}` });
  await until(`${B}?.snapshot().items.length > 0`, 60000);
  await ev(`${B}.load(${JSON.stringify({ title: "Two", nodes: [{ id: "a", title: "A", code: "print(2^3)", x: 0, y: 0, w: 300 }, { id: "b", title: "B", code: "print(7)", x: 0, y: 200, w: 300 }] })}).then(() => 1)`);
  await settled(["a", "b"]);
  await write("a", "2, 4");
  let [ok, got] = await same("a", { ...stays, code: "print(2^3)", out: ["1"], badge: [], says: "Python" });
  check(ok, "(an item written in place, its output below it: " + got + ")");
  await ev(`${B}.edit((d) => { d.nodes[0].mode = "sage"; }).then(() => 1)`);
  [ok, got] = await same("a", { ...stays, code: "print(2^3)", out: ["8"], badge: ["Sage"], says: "Sage" });
  check(ok, "written in place, its language changed to Sage: Sage's output alone (8, not Python's 1 too), the badge, its field says Sage: " + got);
  await ev(`${B}.edit((d) => { delete d.nodes[0].mode; }).then(() => 1)`);
  [ok, got] = await same("a", { ...stays, out: ["1"], badge: [], says: "Python" });
  check(ok, "...and back to the board's: Python's output alone, no badge: " + got);
  await ev(`${B}.editing(false), 1`);

  // the board waiting for approval again (its code runs only once approved here): the output is marked stale, as the others' are
  const approved = async (n) => {
    await send("Page.navigate", { url: `${base}board/?runner=0&fresh=${Math.random()}` });
    await until(`${B}?.snapshot().items.length > 0`, 60000);
    await ev(`${B}.load(${JSON.stringify(board(n))}).then(() => 1)`);
    await until("!!document.querySelector('[data-sbb=runpaused]:not([hidden])') || " + `${B}.outputs().then((os) => os.some((o) => o.output.trim() === '6'))`, 5000);
    await ev("(document.querySelector('[data-sbb=runpaused]:not([hidden])')?.click(), 1)");
    const ran = await until(`${B}.outputs().then((os) => os.map((o) => o.output.trim()).join() === '${n > 1 ? "6,7" : "6"}' && os.every((o) => o.state === ''))`, 90000);
    await write("a", "2, 4");
    const [is, w] = await same("a", { ...stays, code: "print(6)", out: ["6"], dim: ["1"], stale: false });
    check(ran && is, "(approved, run, and written in place: " + w + ")");
  };
  const waits = () => until("!!document.querySelector('[data-sbb=runpaused]:not([hidden])')", 20000);
  // (one item only: another's output, drawn again, would have every state shown again)
  await approved(1);
  // (asked for, taken back, asked for again: the first time the code's analysis is waited for, and what it says redraws the
  // states anyway; later ones have only the board's own redrawing)
  let greyed = "";
  for (let k = 0; k < 4 && !greyed; k++) {
    await ev(`${B}.edit((d) => { d.seed = "1".repeat(64); }).then(() => 1)`);
    check(await waits(), "(another seed: the board waits for approval)");
    const says = await until(`${B}.outputs().then((os) => os.find((o) => o.id === 'a').state === 'stale')`, 10000);
    await sleep(300);
    const w = await written("a");
    if (!says || !w?.stale || w.dim.join() !== "0.55" || w.out.join() !== "6" || w.code !== "print(6)" || w.caret.join() !== "2,4" || !w.focus) greyed = `round ${k + 1}, stale ${says}: ${JSON.stringify(w)}`;
    await ev(`${B}.edit((d) => { delete d.seed; }).then(() => 1)`);
    await until(`!!document.querySelector('[data-sbb=runpaused][hidden]') && ${B}.outputs().then((os) => os.every((o) => o.state === ''))`, 20000);
  }
  check(!greyed, "written in place, the board waiting for approval: its output greyed as stale, each time: " + greyed);

  // both in another language, waiting for approval: neither shows the old interpreter's output
  await approved(2);
  // (first, two items waiting while one is written: the board is still, its items not built again and again)
  await ev("window.__other = document.querySelector('.board-item[data-code=\"b\"]'), 1");
  await ev(`${B}.edit((d) => { d.seed = "1".repeat(64); }).then(() => 1)`);
  check(await waits(), "(another seed: the board of two items waits for approval)");
  await sleep(1000);
  const built = await ev("new Promise((r) => { let n = 0; const o = new MutationObserver((ms) => { for (const m of ms) for (const x of m.addedNodes) if (x.nodeType === 1 && x.matches('.board-item')) n++; }); o.observe(document.querySelector('.board-world'), { childList: true, subtree: true }); setTimeout(() => { o.disconnect(); r(n); }, 1500); })");
  check(built === 0, "written in place, the board waiting: no item built again in 1.5 s: " + built);
  // (and none before the count began: the other item is the same element as before the wait)
  check(await ev("!!window.__other && window.__other.isConnected && window.__other === document.querySelector('.board-item[data-code=\"b\"]')"), "...and the other item is the same element as before the board waited");
  [ok, got] = await same("a", { ...stays, code: "print(6)", out: ["6"], stale: true, dim: ["0.55"], others: ["0.55"] });
  check(ok, "...and both outputs greyed: " + got);
  await ev(`${B}.edit((d) => { delete d.seed; for (const n of d.nodes) n.mode = "sage"; }).then(() => 1)`);
  check(await waits(), "(both in Sage: the board waits for approval)");
  [ok, got] = await same("a", { ...stays, code: "print(6)", out: [], others: [], badge: ["Sage"], says: "Sage" });
  check(ok, "written in place, both items changed to Sage and waiting: the old Python output is gone: " + got);
  await ev(`${B}.editing(false), 1`);

  // the board's own language changed, waiting: % starts a comment in MATLAB and is an operator in Python, in the item being
  // written and in the other
  await send("Page.navigate", { url: `${base}board/?runner=0&fresh=${Math.random()}` });
  await until(`${B}?.snapshot().items.length > 0`, 60000);
  await ev(`${B}.load(${JSON.stringify({ title: "Coloured", mode: "matlab", nodes: [{ id: "a", title: "A", code: "x = 6 % 2", x: 0, y: 0, w: 300 }, { id: "b", title: "B", code: "y = 7 % 3", x: 0, y: 200, w: 300 }] })}).then(() => 1)`);
  await until("!!document.querySelector('[data-sbb=runpaused]:not([hidden])') || " + `${B}.outputs().then((os) => os.every((o) => o.output.trim()))`, 5000);
  await ev("(document.querySelector('[data-sbb=runpaused]:not([hidden])')?.click(), 1)");
  await until(`${B}.outputs().then((os) => os.every((o) => o.output.trim() && o.state === ''))`, 90000);
  await write("a", "2, 4");
  // (the words shown as a comment, in the field's coloured copy and in the other item)
  const comments = () => ev(`JSON.stringify(["a", "b"].map((id) => { const el = document.querySelector('.board-item[data-code="' + id + '"], .board-editing[data-code="' + id + '"]'); return [...el.querySelectorAll("pre .hc")].map((x) => x.textContent); }))`);
  check((await comments()) === '[["% 2"],["% 3"]]', "(a MATLAB board: % starts a comment in both items: " + (await comments()) + ")");
  await ev(`${B}.edit((d) => { d.mode = "python"; }).then(() => 1)`);
  check(await waits(), "(in Python: the board waits for approval)");
  await sleep(1000);
  check((await comments()) === "[[],[]]", "...in Python and waiting: % is an operator, no comment left in the item written or in the other: " + (await comments()));
  await ev(`${B}.editing(false), 1`);

  // a note given its first code while it is written (it has no head yet), run, then changed to Sage, waiting
  await ev(`${B}.load(${JSON.stringify({ title: "Note", nodes: [{ id: "a", title: "A note", text: "its text", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
  await ev(`${B}.editing(true), 1`);
  await ev("(() => { const r = window.board.clientRect('a'); const x = r.left + 30, y = r.top + 12; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()");
  await until("!!document.querySelector('.ip-code')", 5000);
  await ev("document.querySelector('.ip-code')?.click(), document.querySelector('.board-editing .be-code')?.focus(), 1");
  await send("Input.insertText", { text: "print(6)" });
  await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })), 1");
  [ok, got] = await same("a", { code: "print(6)", out: ["6"], focus: true, says: "Python" });
  check(ok, "(code added to a note and run as it is written: " + got + ")");
  await ev(`${B}.edit((d) => { d.nodes[0].mode = "sage"; }).then(() => 1)`);
  check(await waits(), "(changed to Sage: the board waits for approval)");
  [ok, got] = await same("a", { code: "print(6)", out: [], focus: true, says: "Sage" });
  check(ok, "...the old Python output is gone and its field says Sage: " + got);
  await ev(`${B}.editing(false), 1`);

  check(!errors.length, "no errors: " + errors.join(" | "));
} catch (e) {
  fails.push(String(e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f);
process.exit(fails.length ? 1 : 0);
