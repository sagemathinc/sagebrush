// ci: none (not run by CI before test discovery, Nov 2 2026: a wiring candidate)
// The notebook as a component (web/notebook), in headless Chromium: the embed
// page (web/embed) runs code; changes made elsewhere (a store's subscribe)
// are applied in place, keeping the caret of the cell being edited and the
// outputs; edits reach the store; and the same notebook open in two tabs of
// the full page stays in step.  Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-notebook-component.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const profile = mkdtempSync(join(tmpdir(), "sb-component-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cdpPort = Number(process.env.CDP_PORT) || 0;
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!cdpPort) cdpPort = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };

// a connection to one tab
async function tab(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
  return { ws, send, ev, until };
}

try {
  const a = await tab(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  // ---- the embed page
  await a.send("Page.navigate", { url: new URL("embed/", base).href });
  await a.until("window.demo && document.querySelectorAll('#nb .cell').length === 3");
  ok(await a.ev("!!document.querySelector('#nb.sbnb .cell.markdown.rendered')"), "the component shows the store's cells, Markdown rendered");
  await a.until("window.demo.kernel.ready");
  await a.ev("demo.nb.run(demo.nb.cells()[1])");
  ok((await a.ev("demo.nb.cells()[1].out.textContent")).includes("274177 * 67280421310721"), "its kernel runs a cell: factor(2^64 + 1)");
  await a.ev("demo.nb.run(demo.nb.cells()[2])");
  ok(await a.ev("!!demo.nb.cells()[2].out.querySelector('figure.plot svg')"), "...and draws a plot");
  // edits reach the store (half a second later)
  await a.ev("demo.nb.setInput(demo.nb.cells()[1], 'factor(2^32 + 1)')");
  await a.until("demo.store.doc.cells[1].code === 'factor(2^32 + 1)'", 3000);
  ok(true, "an edit reaches the store");
  // (the only cell deleted by D D: the empty one there is then goes at Z, unless it has something of its own by now)
  {
    const press = async (key, text = key) => { const e = { key, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }; await a.send("Input.dispatchKeyEvent", { type: "keyDown", text, ...e }); await a.send("Input.dispatchKeyEvent", { type: "keyUp", ...e }); };
    await a.ev("(window.__before = structuredClone(demo.nb.snapshot()), 1)");
    const HOW = {
      "nothing": ["1", 1],
      "a result, its text erased since": ["demo.nb.setInput(x, 'print(42)'), demo.nb.run(x).then(() => (demo.nb.setInput(x, ''), 1))", 2, "x.out.textContent.includes('42')"],
      "an attachment and no text": ["demo.nb.applyEdits({ set: [{ id: x.id, code: '', type: 'markdown' }] }, { run: false }).then(() => (x.attachments = { 'a.png': { 'image/png': 'iVBORw0KGgo=' } }, 1))", 2, "!!x.attachments?.['a.png']"],
      "metadata and no text": ["(x.metadata = { tags: ['mine'] }, 1)", 2, "x.metadata?.tags?.[0] === 'mine'"],
    };
    for (const [how, [set, count, still = "true"]] of Object.entries(HOW)) {
      await a.ev("(demo.nb.flush(), 1)"); await sleep(300);
      await a.ev("(demo.store.push({ ...structuredClone(__before), cells: [{ id: 'sole' + Math.random().toString(36).slice(2), code: 'only' }] }), demo.nb.cells()[0].el.focus(), 1)");
      await press("d"); await press("d");
      await a.ev(`(async () => { const x = window.__x = demo.nb.cells()[0]; await (${set}); x.el.focus(); return 1; })()`);
      await press("z");
      const got = await a.ev(`(() => { const x = __x, l = demo.nb.cells(); return { cells: l.map((c) => c.ta.value), there: l.includes(x), still: ${still} }; })()`);
      ok(got.cells.length === count && got.cells.includes("only") && got.there === (count > 1) && got.still, `...the only cell deleted by D D and back by Z, the empty one instead of it with ${how}: ${count > 1 ? "that stays" : "that goes"}: ${JSON.stringify(got)}`);
    }
    await a.ev("(demo.nb.flush(), 1)"); await sleep(700); await a.ev("(demo.store.push(__before), 1)"); await sleep(700);
  }
  // a change made elsewhere: a new first cell, the second edited, the third deleted
  const r = await a.ev(`(() => {
    const nb = demo.nb, c = nb.cells(), ta = c[1].ta;
    const out = c[1].out.textContent;
    ta.focus(); ta.setSelectionRange(3, 3);
    const doc = nb.snapshot();
    doc.cells = [{ id: "remote1", code: "1 + 1" }, doc.cells[0], { ...doc.cells[1], code: "factor(2^32 + 1)  # from elsewhere" }];
    demo.store.push(doc);
    const now = nb.cells();
    return { n: now.length, first: now[0].ta.value, id0: now[0].id, edited: now[2].ta.value, caret: now[2].ta.selectionStart, focused: document.activeElement === now[2].ta, sameEl: now[2].ta === ta, outKept: now[2].out.textContent === out };
  })()`);
  ok(r.n === 3 && r.first === "1 + 1" && r.id0 === "remote1" && r.edited === "factor(2^32 + 1)  # from elsewhere", "a change from elsewhere adds, edits and deletes cells by id: " + JSON.stringify(r));
  ok(r.sameEl && r.focused && r.caret === 3 && r.outKept, "...in place: the cell being edited keeps its focus, caret and output");
  // (a cell made here and not saved yet, written in as a change comes from elsewhere: the caret stays, wherever it goes)
  const press = async (key, text) => { const e = { key, windowsVirtualKeyCode: { Escape: 27, Enter: 13 }[key] ?? key.toUpperCase().charCodeAt(0) }; await a.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...(text ? { text } : {}), ...e }); await a.send("Input.dispatchKeyEvent", { type: "keyUp", ...e }); };
  for (const [how, above, old] of [["nothing new", false], ["a new cell above it", true], ["a new cell above it, in a browser without moveBefore", true, true]]) for (const md of [false, true]) {
    if (old) await a.ev("(delete Element.prototype.moveBefore, 1)");
    await a.ev("(window.__was = demo.nb.snapshot(), demo.nb.cells()[0].el.focus(), 1)");
    await press("b", "b"); if (md) await press("m", "m"); await press("Enter", "\r");
    await a.until("(() => { const e = document.activeElement; window.__made = demo.nb.cells()[1]; return __made.el.contains(e) && (e.isContentEditable || e.tagName === 'TEXTAREA'); })()");
    for (const c of "new") await press(c, c);
    const on = await a.ev(`(() => { const c = structuredClone(__was.cells); demo.store.push({ ...structuredClone(__was), cells: [c[0], ${above ? '{ id: "remoteN", code: "3 + 3" }, ' : ""}...c.slice(1)] }); return __made.el.contains(document.activeElement); })()`);
    for (const c of "more") await press(c, c);
    await a.until("__made.ta.value === 'newmore'", 3000).catch(() => {});
    const now = await a.ev("demo.nb.cells().slice(0, 3).map((x) => x.ta.value)");
    ok(on && now[1] === "newmore", `...a ${md ? "Markdown" : "code"} cell just made here and written in keeps its caret through a change from elsewhere with ${how}: ${JSON.stringify({ on, now })}`);
    await a.ev("demo.nb.applyEdits({ remove: [__made.id, 'remoteN'] }, { run: false }).then(() => { demo.nb.flush(); return 1; })"); await sleep(300);
  }
  // (a deleted cell that came back by itself, changed elsewhere, and Z: both, each with an id of its own)
  {
    await a.ev("(window.__was = demo.nb.snapshot(), demo.store.push({ ...__was, cells: [{ id: 'one', code: 'first' }, { id: 'two', code: 'second' }] }), demo.nb.cells()[0].el.focus(), 1)");
    await press("d", "d"); await press("d", "d"); await a.ev("(demo.store.push({ ...__was, cells: [{ id: 'one', code: 'changed' }, { id: 'two', code: 'second' }] }), 1)"); await press("z", "z");
    const now = await a.ev("demo.nb.cells().map((c) => [c.id, c.ta.value])");
    ok(now.some((c) => c[1] === "first") && now.some((c) => c[0] === "one" && c[1] === "changed") && new Set(now.map((c) => c[0])).size === now.length, "...a cell deleted here and changed elsewhere, then Z: both are there, with two ids: " + JSON.stringify(now));
    await a.ev("(demo.nb.flush(), demo.store.push(__was), 1)"); await sleep(700); await a.ev("(demo.store.push({ ...demo.nb.snapshot(), cells: __was.cells }), 1)"); await sleep(700);
  }
  // the component's own state after it: no echo back to the store
  await sleep(800);
  ok(await a.ev("demo.store.doc.cells[0].id === 'remote1' && demo.store.doc.cells.length === 3"), "the store and the notebook agree after the change");
  // raw cells and cell metadata (tags, ...) are kept through edits (audit F8)
  const raw = await a.ev(`(async () => {
    const nb = demo.nb, doc = nb.snapshot();
    doc.cells = [{ id: "raw1", type: "raw", code: "\\\\section{Results}", metadata: { raw_mimetype: "text/latex" } },
                 { ...doc.cells[0], metadata: { tags: ["parameters"] } }];
    demo.store.push(doc);
    const [r, c] = nb.cells();
    await nb.run(r);
    nb.setInput(c, "2 + 2");
    nb.flush();
    const s = demo.store.doc.cells;
    return { cls: r.el.classList.contains("raw"), out: r.out.textContent, sel: r.typeSel.value, type: s[0].type, rawMeta: s[0].metadata?.raw_mimetype, tags: s[1].metadata?.tags?.join(), code: s[1].code };
  })()`);
  ok(raw.cls && raw.out === "" && raw.sel === "raw" && raw.type === "raw" && raw.rawMeta === "text/latex" && raw.tags === "parameters" && raw.code === "2 + 2", "raw cells stay raw and are not run; cell metadata survives an edit: " + JSON.stringify(raw));

  // systematic review DOC-F1..F3: loaded outputs survive a save as they were,
  // a failed save is retried, an unsaved local edit survives a remote change
  const rev = await a.ev(`(async () => {
    const nb = demo.nb, st = demo.store, doc = nb.snapshot();
    const outs = [{ output_type: "execute_result", execution_count: 3, data: { "text/plain": "1/7", "application/json": { exact: "1/7" } }, metadata: { precision: "exact" } },
                  { output_type: "error", ename: "ValueError", evalue: "undefined", traceback: ["ValueError: undefined"] }];
    doc.cells = [{ id: "o1", code: "1/7", outputs: outs, n: 3 }, { id: "o2", code: "x = 1" }];
    st.push(doc);
    nb.setMeta({ name: "renamed" });
    nb.flush();
    await new Promise((r) => setTimeout(r, 50));
    const kept = JSON.stringify(st.doc.cells[0].outputs) === JSON.stringify(outs);
    const orig = st.save.bind(st);
    let calls = 0;
    st.save = (d) => (++calls === 1 ? Promise.reject(new Error("disk full")) : orig(d));
    nb.setInput(nb.cells()[1], "x = 2");
    nb.flush();
    await new Promise((r) => setTimeout(r, 50));
    nb.flush();
    await new Promise((r) => setTimeout(r, 50));
    st.save = orig;
    const retried = calls === 2 && st.doc.cells[1].code === "x = 2";
    nb.setInput(nb.cells()[1], "x = 9007199254740993");
    const remote = structuredClone(st.doc);
    remote.cells[0].code = "1/9";
    st.push(remote);
    await new Promise((r) => setTimeout(r, 900));
    const merged = nb.cells()[0].ta.value === "1/9" && nb.cells()[1].ta.value === "x = 9007199254740993" && st.doc.cells[1].code === "x = 9007199254740993";
    return { kept, retried, calls, merged };
  })()`);
  ok(rev.kept && rev.retried && rev.merged, "loaded outputs are saved as they were; a failed save is retried; an unsaved edit survives a remote change: " + JSON.stringify(rev));
  // three-way merges from the synced revision (R2-DOC-F1)
  const m3 = await a.ev(`(async () => {
    const nb = demo.nb, st = demo.store, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    st.push({ ...structuredClone(st.doc), cells: [{ id: "a", code: "x = 1" }, { id: "b", code: "y = 1" }, { id: "c", code: "z = 1" }] });
    await wait(50);
    const codes = () => nb.cells().map((c) => c.ta.value);
    // an unsaved edit survives two unrelated changes from elsewhere
    nb.setInput(nb.cells()[0], "x = 9007199254740993");
    let r = structuredClone(st.doc); r.cells[1].code = "y = 2"; st.push(r);
    r = structuredClone(st.doc); r.cells[2].code = "z = 2"; st.push(r);
    await wait(20);
    const two = codes().join("|") === "x = 9007199254740993|y = 2|z = 2";
    // a cell inserted here survives an unrelated change from elsewhere
    nb.addCell("proof = 1");
    r = structuredClone(st.doc); r.cells[1].code = "y = 3"; st.push(r);
    await wait(20);
    const insert = codes().includes("proof = 1") && codes().includes("y = 3");
    await wait(900);
    const saved = st.doc.cells.map((c) => c.code).join("|");
    // the same cell changed on both sides: theirs, and ours in a copy tagged conflict
    let conflict = null;
    const off = nb.on("conflict", (e) => (conflict = e));
    nb.setInput(nb.cells()[1], "y = 4  # here");
    r = structuredClone(st.doc); r.cells[1].code = "y = 4  # there"; st.push(r);
    await wait(20);
    off();
    const cs = nb.cells();
    const both = cs[1].ta.value === "y = 4  # there" && cs[2].ta.value === "y = 4  # here" && (cs[2].metadata?.tags ?? []).includes("conflict") && !!conflict;
    // a save from a stale revision is refused by the store, merged and saved again
    await wait(900);
    nb.setInput(nb.cells()[0], "x = 5");
    const stale = structuredClone(st.doc); stale.cells.at(-1).code = "last = 1";
    st.doc = { ...stale, rev: st.doc.rev + 1 }; // written elsewhere, not yet heard of here
    nb.flush();
    await wait(900);
    const cas = st.doc.cells[0].code === "x = 5" && st.doc.cells.at(-1).code === "last = 1" && codes()[0] === "x = 5" && codes().at(-1) === "last = 1";
    return { two, insert, saved, both, cas };
  })()`);
  ok(m3.two && m3.insert && m3.saved.includes("proof = 1") && m3.both && m3.cas, "changes from elsewhere merge three ways: local edits and inserts kept, a conflict kept as a copy, a stale save merged and retried: " + JSON.stringify(m3));

  // ---- the full page, in two tabs: the same notebook stays in step
  await a.send("Page.navigate", { url: base });
  await a.until("window.sagebrush && document.querySelectorAll('.cell').length > 0 && document.querySelector('#status').textContent.startsWith('ready')");
  await a.ev("document.querySelector('[data-f=new]').click()");
  await a.until("document.querySelector('#nbname').value === 'Untitled'");
  await sleep(700);
  const t2 = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?` + encodeURIComponent(base), { method: "PUT" })).json();
  const b = await tab(t2.webSocketDebuggerUrl);
  await b.until("window.sagebrush && document.querySelector('#nbname').value === 'Untitled' && document.querySelectorAll('.cell').length === 1");
  await a.ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], 'x = 6 * 7'); nb.addCell('print(x)'); })()");
  await b.until("[...document.querySelectorAll('.cell textarea')].map(t => t.value).join('|') === 'x = 6 * 7|print(x)'", 5000);
  ok(true, "two tabs with the same notebook: edits in one appear in the other");
  await b.ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[1], 'print(x + 1)'); })()");
  await a.until("document.querySelectorAll('.cell textarea')[1]?.value === 'print(x + 1)'", 5000);
  ok(true, "...both ways");
  await b.ev("document.querySelector('#nbname').value = 'Shared work'; document.querySelector('#nbname').dispatchEvent(new Event('input'))");
  await sleep(900);
  ok(await a.ev("sagebrush.notebook.meta.name === 'Shared work' && document.querySelector('#nbname').value === 'Shared work'"), "the notebook's name travels with it");
  // edits to different cells at the same time, in both tabs: both kept, everywhere (R2-DOC-F1)
  await a.ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], 'x = 9007199254740993'); nb.flush(); })()");
  await b.ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[1], 'print(x + 2)'); nb.flush(); })()");
  await sleep(2500);
  const va = await a.ev("[...document.querySelectorAll('.cell textarea')].map(t => t.value).join('|')");
  const vb = await b.ev("[...document.querySelectorAll('.cell textarea')].map(t => t.value).join('|')");
  ok(va === "x = 9007199254740993|print(x + 2)" && vb === va, "concurrent edits in two tabs are both kept, in both: " + JSON.stringify([va, vb]));
  b.ws.close();
  a.ws.close();
} catch (e) {
  console.log("ERROR", e.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
  setTimeout(() => rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }), 500);
}
