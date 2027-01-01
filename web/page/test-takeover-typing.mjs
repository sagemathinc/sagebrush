// ci: web-runner order=488 runner=bun chrome
// A notebook changing tabs (web/page/handover.ts, page/taking-over.ts), with real keys (CDP Input) in headless Chromium,
// cells and a store that only says who writes.  From the first moment until they can be edited, the cells look so, one line
// says so, and no key, paste or cut changes a text or reaches the page; then the newest text is shown, no cell has the focus,
// and after a click typing goes on as in a plain field.  One row for each way in which a tab comes to write.
// With two tabs of the page: web/page/test-focus-takeover.mjs.   CHROME=google-chrome bun web/page/test-takeover-typing.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const page = new URL(".", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-taking-site-")), profile = mkdtempSync(join(tmpdir(), "sb-taking-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [], check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 700))); };
writeFileSync(join(site, "entry.js"), `
import { writerHandover } from ${J(join(page, "handover.ts"))};
import { takingMark } from ${J(join(page, "taking-over.ts"))};
let handover = null;
window.start = (texts, writer) => {
  handover?.dispose();
  document.body.innerHTML = '<input id="title"><div id="cells"></div><textarea id="plain"></textarea>';
  const view = document.querySelector("#cells"), fields = () => [...view.querySelectorAll("textarea")];
  let ro = !writer, pageKeys = 0, inputs = 0, yielded, told = () => {}, shown = false;
  const put = (texts) => view.replaceChildren(...texts.map((t) => { const d = document.createElement("div"); d.className = "cell"; const a = document.createElement("textarea"); a.value = t; a.readOnly = ro; d.append(a); return d; }));
  const setRO = (x) => { ro = x; for (const f of fields()) f.readOnly = x; told(); };
  put(texts);
  view.addEventListener("input", () => inputs++);
  for (const t of ["keydown", "paste", "cut"]) view.addEventListener(t, () => pageKeys++);
  const st = { id: "n" + Math.random(), journaled: true, kind: { lockPrefix: "t:" }, readOnly: writer ? null : "other", writer: !!writer, ready: !!writer, enqueue: async () => {}, yieldLock: async (quiesce) => { await quiesce(); return new Promise((r) => { yielded = r; }); } };
  handover = writerHandover({ view, quiesce: async () => {}, hold: () => setRO(true), follow: () => { handover.bind(st); setRO(!st.writer); }, readOnly: () => ro, busy: () => window.T.busy, onReadOnly: (f) => { if (!shown) window.early = true; told = f; return () => { told = () => {}; }; }, taking: takingMark(view) });
  shown = true; // (its notebook is there only now, as on the notebook page)
  handover.bind(st);
  const end = () => ({ texts: fields().map((f) => f.value), inputs, pageKeys, at: (() => { const f = document.activeElement; return [fields().indexOf(f), f?.selectionStart ?? null, f?.selectionEnd ?? null]; })(),
    marked: view.classList.contains("taking-over"), looks: fields().every((f) => Number(getComputedStyle(f.closest(".cell")).opacity) < 1), note: document.querySelector(".taking-over-note")?.textContent ?? null });
  window.T = { end, sel: (i, s, e = s) => { const f = i < 0 ? document.querySelector("#plain") : fields()[i]; f.focus(); f.setSelectionRange(s, e); },
    granted: () => { st.readOnly = null; st.writer = true; handover.takes(st); return end(); },
    // (taken over, as the page does it: the document read again, its cells made anew; \`late\`: still read-only)
    writes: (texts, late) => { const now = texts ?? fields().map((f) => f.value); st.readOnly = null; st.writer = st.ready = true; put(now); handover.bind(st); if (!late) setRO(false); handover.taken(st); return end(); },
    editable: () => setRO(false), failed: () => { st.readOnly = null; st.writer = false; handover.failed(); return end(); }, other: () => { handover.bind({ ...st, id: "other" }); return end(); }, use: () => { handover.use(); return end(); },
    // (another tab, used now, asks this one, which writes; then it lets go, or keeps it)
    asked: (front) => { const c = (T.c = new BroadcastChannel("t:" + st.id)), at = Date.now() + 1000; c.onmessage = (e) => { if (e.data.t === "who-wants" && e.data.q) c.postMessage({ t: front ? "front" : "want", tab: "x", at, q: e.data.q }); }; c.postMessage({ t: front ? "front" : "want", tab: "x", at }); },
    // (the tab that writes: what it says to a tab in front (nothing, as an older page does; busy; or who-wants, about to
    // let go), and what it is asked)
    peer: (says) => { const c = (T.p = new BroadcastChannel("t:" + st.id)); const asks = (T.asks = []); c.onmessage = (e) => { asks.push(e.data.t); T.who = e.data.tab; if (says && e.data.t === "front" && !e.data.q) c.postMessage({ t: says, tab: "x", to: e.data.tab, q: "1" }); }; return 1; },
    // (another tab in front asks this one: what it answers)
    front: (busy) => { T.busy = busy; const c = new BroadcastChannel("t:" + st.id), got = []; c.onmessage = (e) => got.push([e.data.t, e.data.to ?? null]); c.postMessage({ t: "front", tab: "x", at: Date.now() + 1000 }); return new Promise((r) => setTimeout(() => { c.close(); T.busy = false; r(got); }, 150)); },
    both: () => view.classList.contains("taking-over") && fields().some((f) => !f.readOnly), raw: () => { for (const f of fields()) f.readOnly = false; },
    // (kept after all: looked at as soon as the page has gone on, before anything is painted)
    keeps: async () => { T.c.close(); yielded(false); for (let i = 0; i < 20; i++) await null; return end(); },
    handing: () => !!yielded, lets: (go) => { if (go) { st.writer = st.ready = false; st.readOnly = "other"; } T.c.close(); yielded(go); return new Promise((r) => setTimeout(() => r(end()), 60)); },
    plain: (t, s, e) => { const f = document.querySelector("#plain"); f.value = t; f.focus(); f.setSelectionRange(s, e); }, plainText: () => document.querySelector("#plain").value };
};
window.ready = true;`);
try {
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => (new URL(q.url).pathname === "/all.js" ? new Response(Bun.file(join(site, "all.js")), { headers: { "content-type": "text/javascript" } }) : new Response('<!doctype html><body><script type="module" src="/all.js"></script>', { headers: { "content-type": "text/html" } })) });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { pending.get(m.id)?.(m.result ?? m.error); pending.delete(m.id); } if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  const send = (method, params = {}) => new Promise((ok) => { const id = ++n; pending.set(id, ok); ws.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  const VK = { Backspace: 8, Delete: 46, Enter: 13, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, Tab: 9 }, COMMANDS = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo" };
  /** A key, "Ctrl+x" with the browser's own command for it. */
  const press = async (key) => {
    const ctrl = key.startsWith("Ctrl+"), k = ctrl ? key.slice(5) : key, text = ctrl ? undefined : k === "Enter" ? "\r" : k.length === 1 ? k : undefined;
    const o = { key: k, code: k.length === 1 ? "Key" + k.toUpperCase() : k, modifiers: ctrl ? 2 : 0, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0) };
    await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...o, text, ...(ctrl && COMMANDS[k] ? { commands: [COMMANDS[k]] } : {}) });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...o });
  };
  const keys = async (t) => { for (const k of t) await press(k); };
  const click = async (i, x) => { const p = await ev(`(() => { const b = document.querySelectorAll("#cells textarea")[${i}].getBoundingClientRect(); return [b.left + 4 + ${x}, b.top + 8]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); };
  for (const m of ["Runtime.enable", "Page.enable"]) await send(m);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 400 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(25);
  const start = (...t) => ev(`start(${J(t)})`), sel = (...a) => ev(`T.sel(${a})`), end = () => ev("T.end()"), writes = (...a) => ev(`T.writes(${a.map(J)})`);
  const until = async (e) => { for (let i = 0; i < 200; i++) { if (await ev(e)) return true; await sleep(20); } return false; };
  // (shown, and said, in every cell, with the focus or not)
  const closed = (r) => r.marked && r.looks && r.note === "Changing tabs: this notebook can't be edited for a moment, and what you type now isn't kept.";
  const SAID = "Changing tabs: what you typed just now wasn't kept.", open = (r) => !r.marked && !r.looks && (r.note === null || r.note === SAID);
  // (to another tab of the window, and back)
  const away = async () => {
    await send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const o = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), hidden = await until("document.visibilityState === 'hidden'");
    await send("Page.bringToFront"); await until("document.visibilityState === 'visible' && document.hasFocus()");
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }); await fetch(`http://127.0.0.1:${port}/json/close/${o.id}`);
    return hidden;
  };

  // ---- every way in which a tab comes to write: closed from that moment, through the lock's grant, through the read-only
  // field after it, till it can be edited; then the newest text, no focus, and a click and typing
  await start("x"); await ev(`(() => { const t = document.querySelector("#title"); t.value = "act"; t.focus(); t.select(); })()`); await press("Ctrl+c");
  const all = ["q", "Backspace", "Delete", "Enter", "Tab", "Ctrl+v", "Ctrl+x", "Ctrl+z", "Ctrl+s", "Ctrl+Backspace", "Ctrl+Delete", "ArrowRight", "Home", "r"];
  for (const [how, enter] of Object.entries({
    "a click": () => click(0, 0), "a key": () => press("k"), "a paste": () => press("Ctrl+v"), "its coming to the front": async () => { await ev("T.peer('who-wants')"); await away(); await until("T.end().marked"); }, "an agent's edit": () => ev("T.use()"), "the lock granted unasked": () => ev("T.granted()"),
  })) {
    await start("old text", "b"); await sel(0, 0, 3); const before = await end(); await enter(); const first = await end();
    check(open(before) && closed(first), `${how}: the cells can't be edited from that moment, and say so`, [before, first]);
    await keys(all); await ev("T.granted()"); await keys(all); await writes(["NEWER old text", "b"], true); await sel(0, 0, 5); await keys(all);
    const r = await end(); check(closed(r) && J(r.texts) === J(["NEWER old text", "b"]) && r.inputs === 0 && r.pageKeys === before.pageKeys, `${how}: until the cells can be edited, no key changes a text or reaches the page`, r);
    await ev("T.editable()"); await sleep(60); const o = await end(); check(open(o) && o.at[0] === -1, `${how}: then they can, and none has the focus`, o);
    await keys("z"); await click(0, 30); await press("End"); await keys("Y"); check(J((await end()).texts) === J(["NEWER old textY", "b"]), `${how}: a key before the click goes nowhere; after it, where it was clicked`, await end());
  }
  // ---- brought to the front while the tab that writes runs a cell (or is an older page, which doesn't know the question): it
  // follows, its cells as they were, till it is used
  for (const says of ["", "busy"]) { await start("ab"); await ev(`T.peer("${says}")`); await away(); check(await until("T.asks.includes('front')") && await until("!T.end().marked"), `in front, ${says || "no answer"}: its cells as they were`); await sleep(300); { const r = await end(), asks = await ev("T.asks"); check(open(r) && !asks.includes("want"), "...and nothing asked for but that", [r, asks]); } await click(0, 0); await sleep(50); check(closed(await end()) && (await ev("T.asks")).includes("want"), "...then clicked: asked for", await ev("T.asks")); }
  await ev("start(['mine'], true)"); { const r = [await ev("T.front(true)"), await ev("T.front(false)")]; check(J(r[0]) === J([["busy", "x"]]) && r[1].length && r[1].every(([t]) => t === "who-wants"), "asked by a tab in front: busy while a cell runs, else about to let go", r); }
  // (the answer late, or never done: the tab looked at gives up, and a click asks as ever)
  await start("ab"); await ev("T.peer('')"); await away(); await sleep(2300); await ev("T.asks.length = 0, T.p.postMessage({ t: 'who-wants', q: '2' })"); await sleep(100); check(open(await end()) && !(await ev("T.asks.length")), "an answer after two seconds: nothing asked for", await ev("T.asks"));
  await start("ab"); await ev("T.peer('who-wants')"); await away(); { const shut = await until("T.end().marked"); await sleep(3000); const still = (await end()).marked, gone = (await until("!T.end().marked")) || (await until("!T.end().marked")) || (await until("!T.end().marked")), asks = await ev("T.asks"); check(shut && still && gone && asks.at(-1) === "bye", "about to let go (its saves are slow): waited for; never done: after a while it follows as before", [shut, still, gone, asks.at(-1)]); await click(0, 0); check(closed(await end()), "...and a click asks for it", await end()); }
  // (granted the lock, and not loaded yet: shown as changing tabs till it is, though it's left and come back to, seen without the
  // focus, or told late that the other is busy)
  for (const [what, then] of [["left and come back to", away], ["without the focus for a moment", async () => { await ev("(document.hasFocus = () => false, 1)"); await sleep(300); await ev("delete document.hasFocus"); }], ["busy said late", async () => { await ev("T.p.postMessage({ t: 'busy', tab: 'x', to: T.who })"); await sleep(100); }]]) {
    await start("ab"); await sel(0, 0); await ev("T.peer('who-wants')"); await away(); const shut = await until("T.end().marked"); await ev("T.granted()"); await then(); const r = await end(); await sel(0, 0); await press("k"); const note = (await writes(["ab"])).note;
    check(shut && closed(r) && note === SAID, `in front, the lock granted, then ${what}: still shown as changing tabs, and a key said as not kept`, [shut, r, note]);
  }
  // (followed for now, and then an agent's edit here asks for it: shown again from that step)
  for (const says of ["", "busy"]) { await start("ab"); await sel(0, 0); await ev(`T.peer("${says}")`); await away(); const off = await until("T.asks.includes('front')") && await until("!T.end().marked"), r = await ev("T.use()"); await press("k"); await ev("T.granted()"); const note = (await writes(["ab"])).note; check(off && closed(r) && note === SAID, `${says || "no answer"}, then an agent's edit: shown as changing tabs, and a key said as not kept`, [off, r, note]); }
  // (this tab writes, and a cell runs: kept from a tab looked at, not from one used)
  for (const front of [true, false]) { await ev("start(['mine'], true)"); await ev(`(T.busy = true, T.asked(${front}), 1)`); const gone = await (front ? sleep(900).then(() => ev("T.handing()")) : until("T.handing()")); check(gone === !front, `a cell runs, and another tab ${front ? "in front" : "clicked in"} asks: ${front ? "kept" : "let go"}`, gone); await ev("(T.busy = false, T.c.close(), 1)"); }
  // ---- the tab that lets go: the same look while it does, then it follows quietly; if it keeps the document, its cursor stays
  for (const go of [true, false]) {
    await ev("start(['mine', 'b'], true)"); await sel(0, 1, 3); await ev("T.asked()"); const asked = await until("T.handing()"), r = await end(); await keys("q"); const x = await ev(`T.lets(${go})`);
    check(asked && closed(r) && x.texts[0] === "mine", `letting go${go ? "" : ", and keeping it after all"}: not editable meanwhile, and says so`, [r, x]);
    if (go) check(closed(x), "...typed in meanwhile: it asks for it again", x); else { check(open(x) && J(x.at) === J([0, 1, 3]), "...its cursor where it was", x); await keys("Y"); check((await end()).texts[0] === "mYe", "...and typing goes on", await end()); }
  }
  // (so quick that nothing of it was painted: a key not kept is said for a while after, and the cells can be edited at once)
  for (const typed of [true, false]) {
    await ev("start(['mine', 'b'], true)"); await sel(0, 1, 3); await ev("T.asked()"); await until("T.handing()"); if (typed) await press("q"); else await press("Shift");
    const r = await ev("T.keeps()"), at = Date.now(); await press("Y"); const x = await end(); await sleep(900); const still = (await end()).note, later = typed && (await until("!document.querySelector('.taking-over-note')")), ms = Date.now() - at;
    check(open(r) && x.texts[0] === "mYe", `the document kept at once, ${typed ? "a key refused" : "nothing refused"}: the cells can be edited in the same step`, [r, x]);
    if (typed) check(r.note === SAID && still === SAID && later && ms < 4000, "...and the line says that the key wasn't kept, for a while", [r.note, still, later, ms]); else check(r.note === null, "...and no line stays", r.note);
  }
  await start("ab"); await click(0, 0); await keys("q"); await ev("T.granted()"); { const r = await writes(["ab"]); await click(0, 30); await keys("c"); const x = await end(); check(r.note === SAID && open(x) && x.texts[0] === "abc", "...taken over: the same", [r, x]); }
  // (this page's short timers made late ones, so that a moment between the two would be long enough for a key)
  await ev(`(() => { const f = window.setInterval; window.setInterval = (g, ms, ...a) => f(g, ms < 100 ? 1500 : ms, ...a); window.lateOff = () => { window.setInterval = f; }; })()`);
  await ev("start(['one two three'], true)"); await sel(0, 7); await ev("T.asked()"); await until("T.handing()"); await ev("T.lets(false)"); { const both = await ev("T.both()"); await press("Ctrl+Backspace"); const x = await end(); check(!both && open(x) && x.texts[0] === "one  three", "kept after all: the cells can be edited and don't look closed, from one moment on", [both, x]); }
  await start("one two"); await click(0, 0); await ev("T.granted()"); await writes(["one two three"]); { const both = await ev("T.both()"); await click(0, 30); await press("End"); await press("Ctrl+Backspace"); const x = await end(); check(!both && open(x) && x.texts[0] === "one two ", "...and taken over: the same", [both, x]); }
  await ev("lateOff()");
  // (and were a field open to the browser meanwhile: no edit of its own, whatever makes it)
  await start("one two three", "b"); await click(0, 0); await ev("T.raw()"); await sel(0, 7); for (const k of ["Ctrl+Backspace", "Ctrl+Delete", "Ctrl+v", "Ctrl+x", "q"]) await press(k); await send("Input.insertText", { text: "\u00e9" });
  { const p = await ev(`(() => { const b = document.querySelector("#cells textarea").getBoundingClientRect(); return { x: b.left + 30, y: b.top + 8 }; })()`), data = { items: [{ mimeType: "text/plain", data: "dropped" }], dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await send("Input.dispatchDragEvent", { type, ...p, data }); }
  { const x = await end(); check(closed(x) && x.texts[0] === "one two three" && x.inputs === 0, "no edit by the browser itself meanwhile: a word deleted, an input method's letter, text dropped", x); }
  await ev("start(['mine'], true)"); await ev("T.asked()"); await until("T.handing()"); { const x = await ev("T.lets(true)"); check(open(x), "let go and not used since: it follows, as any other tab", x); }
  // ---- it can't be taken over; another document shown; the person gone to another window
  for (const how of ["failed", "other"]) { await start("ab"); await click(0, 0); await keys("q"); const r = await ev(`T.${how}()`); check(r.texts[0] === "ab" && open(r), `${how === "failed" ? "the takeover failed" : "another document shown"}: the mark gone`, r); }
  await start("ab"); await click(0, 0); { const r = await end(); await ev("document.hasFocus = () => false"); const gone = await until("!document.querySelector('.taking-over')"); await ev("delete document.hasFocus"); check(closed(r) && gone, "the person gone to another window before it came: it follows as before", r); }

  // (an agent's request beside the person's: it stays)
  for (const first of ["click", "use"]) { await start("ab"); if (first === "click") await click(0, 0); await ev("T.use()"); if (first === "use") await click(0, 0); await ev("document.hasFocus = () => false"); await sleep(1300); const r = await end(); await ev("delete document.hasFocus"); check(closed(r), `${first === "click" ? "a click, then an agent's edit" : "an agent's edit, then a click"}, and the person gone to another window: still asked for`, r); }

  // ---- at random: keys, clicks, selections and shortcuts until it writes, then a click and more keys.  Until then no text
  // changes; then the field does what a plain field does
  let seed = Number(process.env.SEED ?? 7);
  const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k, pick = (a) => a[rnd(a.length)], bad = [], ROUNDS = Number(process.env.ROUNDS ?? 120), base = "abcdefghij";
  for (let i = 0; i < ROUNDS; i++) {
    await start(base, "klm");
    const did = [], some = async (k, cell, late) => { for (let j = 0; j < k; j++) { const what = pick(["1", "2", "3", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "Ctrl+a", "Ctrl+x", "Ctrl+s", "sel", "sel", ...(late ? [] : ["Ctrl+z", "Ctrl+v", "Tab", "click"])]); did.push(what); if (what === "sel") await sel(cell, ...[rnd(11), rnd(11)].sort((x, y) => x - y)); else if (what === "click") await click(cell, rnd(80)); else await press(what); } };
    await sel(0, ...[rnd(11), rnd(11)].sort((x, y) => x - y)); await some(1 + rnd(3), 0); if (rnd(2)) await ev("T.granted()"); await some(rnd(4), 0);
    const r = await end(), now = rnd(3) ? base : base.slice(0, 3) + "NEW" + base.slice(3), sure = J(r.texts) === J([base, "klm"]) && r.inputs === 0;
    const w = await writes([now, "klm"]), at = rnd(11);
    const seed0 = seed; await sel(0, at); await some(4, 0, true); const got = (await end()).texts[0]; seed = seed0;
    await ev(`T.plain(${J(now)}, ${at}, ${at})`); await some(4, -1, true); const want = await ev("T.plainText()");
    if (!sure || w.at[0] !== -1 || got !== want) bad.push([did, { sure, got, want }, r, w.at]);
  }
  check(!bad.length, `${ROUNDS} times any keys, clicks and shortcuts: no text changed until it writes; then, clicked, as in a plain field`, [bad.length, bad.slice(0, 2)]);
  check(!(await ev("!!window.early")), "nothing asked of the page's notebook before one is shown");
  check(!errors.length, "no page error", errors);
} catch (e) {
  fails.push("it threw: " + (e?.stack ?? e));
} finally {
  try { ws?.close(); } catch {}
  if (chrome && chrome.exitCode === null) { const gone = new Promise((r) => chrome.once("exit", r)); try { process.kill(-chrome.pid); } catch { chrome.kill(); } await Promise.race([gone, sleep(5000)]); }
  server?.stop(true);
  for (const d of [site, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ${fails.join("\n  ")}` : `ok: a notebook changing tabs, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
