// ci: web-runner order=488 chrome
// A browser's first visit makes one notebook, stored, and what is typed there is kept, however long the browser takes to set
// up its files (the workspace).  Each order is made by the test, not met by timing; each case in a browser context of its own.
//  1. the workspace's database held until the test lets it go: the page waits for it, says so, takes no typing meanwhile, and then what is
//     typed is stored, and shown after a reload, in the one notebook;
//  2. a notebook's store that loaded before the workspace was set up: a new notebook's first save and its next one are
//     stored, as is one to a notebook that nothing else has changed; one whose record is another by then, or gone, is
//     refused, and nothing is changed;
//  3. two tabs opened at the same moment at a first visit: one notebook, in both; also when what one keeps in localStorage
//     reaches the other only later;
//  4. the workspace can't be opened: said, and the page opens at once, not saved and said so; what was typed is kept over
//     the reload it asks for, as a notebook of its own, once.  Also: over several such pages, each one's text (a code
//     cell, a text cell's editor, the title, beside an output or a picture too large to keep), brought by a page whose
//     workspace comes late; not again by a tab that starts with a copy of the first one's storage.  A page starts and
//     takes typing with the site's storage blocked, and over plain http.  What such a page shows again of a save that was
//     pending stays kept in the browser till the notebook made of it is stored: the tab may be closed first;
//  5. the wait over before the workspace came (the test ends it early): the notebook opens, and what is typed in it
//     once the workspace is there is stored, and shown after a reload, in the one notebook.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/page/test-first-visit-slow.mjs
import { devtoolsPort, launchChrome } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const { profile, close } = launchChrome("sb-first-visit-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", "about:blank"]);
const fails = [], errors = [], said = [], going = new Set();
let checks = 0;
const check = (ok, what, detail) => { checks++; said.push(what); console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + J(detail).slice(0, 700))); if (!ok) fails.push(what); return ok; };

const end = () => { console.log(fails.length ? `FAIL ${fails.length} of ${checks} checks:\n  ${fails.join("\n  ")}` : `ok: a first visit, however slow, ${checks} checks`); process.exit(fails.length ? 1 : 0); };
// (3 min in all, Chrome's start included: past them the cases still going are named, each by its last row said)
setTimeout(() => {
  for (const k of going) check(false, `${k}. not over after 3 min; its last row`, said.findLast((x) => x.startsWith(k[0] + ".")) ?? "none yet");
  if (!going.size) check(false, "3 min over: Chrome didn't start, or didn't end");
  setTimeout(end, 5000);
  void close().catch(() => {}).then(end);
}, 180_000);
const port = await devtoolsPort(profile);
const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  // (a reload while the page still has a save under way: Chrome asks whether to leave, and answers nothing else meanwhile)
  if (m.method === "Page.javascriptDialogOpening" && m.params.type !== "beforeunload") check(false, "the page opened a dialog", m.params);
  if (m.method === "Page.javascriptDialogOpening") void raw("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => {});
  if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails?.exception?.description ?? "").slice(0, 200));
};
// (each thing asked of the browser has 60 s: past that the case ends, naming what it stood at)
const raw = (method, params = {}, sessionId) => {
  const id = ++n, what = `no answer in 60 s: ${method} ${J(params).slice(0, 300)}`, late = new Error(what);
  return new Promise((ok, no) => {
    const over = setTimeout(() => { waiting.delete(id); check(false, what); no(late); }, 60_000);
    waiting.set(id, (r) => { clearTimeout(over); ok(r); });
    ws.send(J({ id, method, params, sessionId }));
  });
};
const NB = "window.sagebrush?.notebook", editable = `!!window.sagebrush?.workspace && document.querySelector("#cells .cell textarea")?.readOnly === false && !!${NB}?.store`;
class Tab {
  static async open(browserContextId) {
    const t = new Tab(), { targetId } = await raw("Target.createTarget", { url: "about:blank", browserContextId });
    t.session = (await raw("Target.attachToTarget", { targetId, flatten: true })).sessionId;
    for (const m of ["Page.enable", "Runtime.enable"]) await t.send(m);
    // (a background tab's page runs as one in front)
    await t.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    return t;
  }
  send(method, params) { return raw(method, params, this.session); }
  async ev(expression) { const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r?.result?.value; }
  async until(expr, ms = 45000) { for (const s = Date.now(); Date.now() - s < ms; await sleep(50)) if (await this.ev(expr).catch(() => false)) return true; return false; }
  /** The page (again).  Back once the one before is gone: Chrome answers as the new one is about to take its place, and what is
   * typed then would still be typed there. */
  async go() {
    await this.ev(`void (window.__before = true)`).catch(() => {});
    // (a page with a text not saved asks whether to leave.  Now and then Chrome closes that question by itself, before the answer
    // here comes, and stays: asked again, five times at most)
    let left;
    for (let i = 0; i < 5; i++) {
      left = await this.send("Page.navigate", { url: base });
      if (left?.errorText !== "net::ERR_ABORTED") break;
      await sleep(100);
    }
    if (left?.errorText) throw new Error(`the page was not left: ${left.errorText}`);
    check(await this.until(`!window.__before`), "(the next page is there)");
  }
  /** Typed at the end of the first cell that takes it (a Welcome begins with text cells, shown, not edited), once one does: a
   * cell can be edited some ms before the page is shown. */
  async type(text) { check(await this.until(`(() => { const t = [...document.querySelectorAll("#cells .cell textarea")].find((t) => (t.focus(), document.activeElement === t)); t?.setSelectionRange(t.value.length, t.value.length); return !!t; })()`, 10000), "(a cell takes typing)"); await this.send("Input.insertText", { text }); }
  /** What this browser has: its stored notebooks (id, name, code), its listed ones, and what this tab shows. */
  has() {
    return this.ev(`(async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const all = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").getAll(); r.onsuccess = () => ok(r.result); });
      db.close();
      return { stored: all.filter((d) => d.cells).map((d) => ({ id: d.id, name: d.name, code: d.cells.map((c) => c.code.slice(0, 40) + "…" + c.code.slice(-40)).join("|") })), listed: (await window.sagebrush.workspace.list("/")).filter((e) => e.kind === "notebook").map((e) => e.path),
        shown: ${NB}.snapshot().cells.map((c) => c.code.slice(-40)).join("|"), id: ${NB}.store.id, said: document.querySelector("#saved").textContent };
    })()`);
  }
  async settled(f, ms = 30000) { let h; for (const s = Date.now(); Date.now() - s < ms; await sleep(100)) if (f((h = await this.has()))) return h; return h; }
}
const visit = async () => (await raw("Target.createBrowserContext")).browserContextId;
const one = (h) => h.stored.length === 1 && h.listed.length === 1;
// (the first opening of the workspace's database is told of its success only when the test says so: __open())
// Told in the page itself, by its clock: `__said`, how long after that opening was asked for the page said it is still setting
// up, and `__free`, what could be typed in before.  (The page gives the opening up after 15 s: here never, the test's say.)
const HOLD = `(() => { const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 15000 ? 1e6 : ms, ...a);
  const look = setInterval(() => {
    if (window.__let) return clearInterval(look);
    const s = document.querySelector("#status"), shown = (e) => e && getComputedStyle(e).visibility !== "hidden" && !e.readOnly;
    if (window.__held && !window.__said && /^Setting up your files…/.test(s?.textContent)) window.__said = Math.round(performance.now() - window.__held);
    for (const e of document.querySelectorAll("#nbname, #cells textarea")) if (shown(e)) window.__free ??= [e.id || "a cell", Math.round(performance.now())];
  }, 20); const O = IDBFactory.prototype.open, d = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess"), add = EventTarget.prototype.addEventListener;
  const go = new Promise((ok) => (window.__open = ok));
  IDBFactory.prototype.open = function (name, ...a) {
    const r = O.call(this, name, ...a);
    if (name !== "sagebrush-workspace" || window.__held) return r;
    window.__held = performance.now();
    const late = (f) => (typeof f === "function" ? (e) => void go.then(() => { window.__let = true; f.call(r, e); }) : f);
    Object.defineProperty(r, "onsuccess", { set: (f) => d.set.call(r, late(f)) });
    r.addEventListener = (t, f, o) => add.call(r, t, t === "success" ? late(f) : f, o);
    return r;
  }; })()`;

const slow = async () => {
  const t = await Tab.open(await visit());
  const { identifier } = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HOLD });
  await t.go();
  const said = await t.until(`!window.__let && /^Setting up your files…/.test(document.querySelector("#status")?.textContent)`);
  const cells = await t.ev(`document.querySelectorAll("#cells .cell").length`);
  const title = await t.ev(`(() => { const i = document.querySelector("#nbname"); i.focus(); return i.readOnly; })()`);
  await t.send("Input.insertText", { text: "typed too early" });
  check(title && !(await t.ev(`document.querySelector("#nbname").value + document.querySelector("#cells").textContent`)).includes("too early"), "1. …and no typing is taken meanwhile", title);
  await t.until(`window.__said`, 5000);
  const now = await t.ev(`({ said: window.__said, free: window.__free ?? null })`);
  check(said && cells === 0, "1. files not set up after 5 s: said, and no notebook opened yet", { said, cells });
  check(now.said >= 4000 && now.said < 8000, "1. …said within 8 s of asking for them, by the page's clock", now);
  check(now.free === null, "1. …and nothing could be typed in from the page's start on", now);
  await t.ev(`__open()`);
  check((await t.until(editable)) && !(await t.ev(`document.querySelector("#nbname").readOnly`)), "1. …then the notebook opens, and its title and cells can be edited");
  check(await t.until(`!/^Setting up your files…/.test(document.querySelector("#status")?.textContent)`), "1. …and it is no longer said");
  await t.type("\ntyped_here = 1");
  let h = await t.settled((h) => one(h) && h.stored[0].code.includes("typed_here"));
  check(one(h) && h.stored[0].code.includes("typed_here"), "1. what is typed there is stored, in the one notebook", h);
  await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await t.go();
  await t.until(`!window.__held && ${editable}`);
  h = await t.settled((h) => one(h) && h.shown.includes("typed_here"));
  check(one(h) && h.shown.includes("typed_here"), "1. …and shown after a reload, in the one notebook", h);
};
const between = async () => {
  const t = await Tab.open(await visit());
  await t.go();
  check(await t.until(editable), "2. a page is open");
  const r = await t.ev(`(async () => {
    const live = ${NB}.store, C = live.constructor, doc = (code) => ({ name: "made", mode: "python", cells: [{ id: "a", code }] });
    const early = (s) => { const read = s.loadRecord; s.loadRecord = async () => { const d = await read.call(s); s.fence = null; s.loadRecord = read; return d; }; return s; };
    const get = (id) => new Promise((ok) => { const g = live.db.transaction("notebooks").objectStore("notebooks").get(id); g.onsuccess = () => ok(g.result?.cells?.[0]?.code ?? null); });
    const s = early(new C(live.db, "first-made-1", doc("x = 1"))), made = await s.load(), first = await get("first-made-1");
    const out = await s.save({ ...doc("x = 2"), baseRev: 1 }), second = await get("first-made-1");
    // (one stored before, unchanged since; one that another has changed since; one deleted since)
    const old = early(new C(live.db, "first-made-1", null)), read = await old.load(), yes = await old.save({ ...doc("x = 3"), baseRev: read.rev }), third = await get("first-made-1");
    const late = early(new C(live.db, "first-made-1", null)), was = await late.load();
    await new C(live.db, "first-made-1", null).save({ ...doc("x = 4"), baseRev: was.rev });
    const no = await late.save({ ...doc("x = 5"), baseRev: was.rev }), fourth = await get("first-made-1");
    const gone = early(new C(live.db, "first-made-1", null)), had = await gone.load();
    await new Promise((ok) => { const x = live.db.transaction("notebooks", "readwrite"); x.objectStore("notebooks").delete("first-made-1"); x.oncomplete = ok; });
    const never = await gone.save({ ...doc("x = 6"), baseRev: had.rev }), last = await get("first-made-1");
    // (one that never had a record, and one there since that says neither its revision nor its time)
    const none = early(new C(live.db, "first-made-2", null));
    await none.loadRecord();
    await new Promise((ok) => { const x = live.db.transaction("notebooks", "readwrite"); x.objectStore("notebooks").put({ id: "first-made-2", ...doc("x = 7") }); x.oncomplete = ok; });
    const mute = await none.save(doc("x = 8")), seventh = await get("first-made-2");
    return { mute, seventh, made: made.cells[0].code, first, out: out?.saved ?? out, second, yes: yes?.saved ?? yes, third, no, fourth, never, last };
  })()`);
  check(r.made === "x = 1" && r.first === "x = 1", "2. files set up between a new notebook's reading and its first save: stored", r);
  check(r.out === "saved in this browser" && r.second === "x = 2", "2. …and its next save too", r);
  check(r.yes === "saved in this browser" && r.third === "x = 3", "2. a notebook read before they were set up, unchanged since: its save is stored", r);
  check(typeof r.no === "string" && /set up after/.test(r.no) && r.fourth === "x = 4", "2. …changed by another since: refused, nothing changed", r);
  check(typeof r.mute === "string" && /set up after/.test(r.mute) && r.seventh === "x = 7", "2. …made since, where there was none: refused, nothing changed", r);
  check(typeof r.never === "string" && /set up after/.test(r.never) && r.last === null, "2. …deleted since: refused, not made again", r);
};
// (a tab reads of the notebook opened last only what was there as it started)
const LATE = `; { const g = Storage.prototype.getItem, K = "sagebrush-current", was = localStorage.getItem(K); Storage.prototype.getItem = function (k) { return k === K ? was : g.call(this, k); }; }`;
const together = async (late = false) => {
  const c = await visit(), tabs = await Promise.all([Tab.open(c), Tab.open(c)]);
  // (each goes on from its workspace's opening at the same moment)
  const at = Date.now() + 5000;
  for (const t of tabs) await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HOLD + `; setTimeout(__open, Math.max(0, ${at} - Date.now()))` + (late ? LATE : "") });
  await Promise.all(tabs.map((t) => t.go()));
  const up = await Promise.all(tabs.map((t) => t.until(`!!window.sagebrush?.workspace && !!${NB}?.store && !!document.querySelector("#cells .cell textarea")`)));
  await sleep(1000);
  const [a, b] = await Promise.all(tabs.map((t) => t.settled(one, 3000)));
  check(up.every(Boolean) && one(a) && one(b) && a.id === b.id, `3. two tabs at a first visit${late ? ", localStorage late" : ""}: one notebook, in both`, { up, a, b });
};
const SOON = `; { const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 60000 ? 0 : ms, ...a); }`;
const REFUSED = `(() => { const O = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-workspace") throw new DOMException("the test's refusal", "UnknownError"); return O.call(this, name, ...a); }; })()`;
const failed = async () => {
  const t = await Tab.open(await visit());
  const { identifier } = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: REFUSED });
  const from = Date.now();
  await t.go();
  const up = await t.until(`document.querySelector("#cells .cell textarea")?.readOnly === false`, 30000), ms = Date.now() - from;
  const now = () => t.ev(`({ status: document.querySelector("#status").textContent, said: document.querySelector("#saved").textContent, page: document.body.innerText })`);
  await t.type("\ntyped_here = 1");
  // (blank from a change to its next save's end, so read as it is said)
  const said = await t.until(`/not saved/.test(document.querySelector("#saved").textContent)`);
  const s = await now();
  check(up && !/Setting up/.test(s.status) && s.page.includes("the test's refusal"), "4. the workspace can't be opened: said, and the notebook opens, not after a minute's wait", { up, ms, status: s.status, page: s.page.slice(0, 300) });
  check(said, "4. …and what is typed is said not to be saved", s.said);
  // (the reload it asks for, the files there now)
  await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  for (const n of ["the next page", "one more reload"]) {
    await t.go();
    await t.until(editable);
    let h = await t.settled((h) => h.stored.length === 2 && h.listed.length === 2);
    await sleep(1500); // (a third, if one is made)
    h = await t.has();
    const copies = h.stored.filter((d) => d.code.includes("typed_here"));
    check(copies.length === 1 && copies[0].name === "Welcome (your changes, not saved there)" && h.listed.length === 2, `4. …and kept as a notebook of its own, once, by ${n}`, h);
  }
};
// (left, and shown again as it was, as the browser's back button may: the page's own two events, for headless Chrome keeps none)
const back = async () => {
  const t = await Tab.open(await visit()), waits = () => t.ev(`JSON.parse(sessionStorage.getItem("sagebrush-typed") ?? "[]").map((k) => [k.id, k.doc.cells.map((c) => c.code).join()])`);
  const leave = () => t.ev(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })), 0`), shown = () => t.ev(`dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), 0`);
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: REFUSED });
  await t.go();
  await t.until(`document.querySelector("#cells .cell textarea")?.readOnly === false`, 30000);
  const type = async (text) => { await t.type("\n" + text); await t.until(`${NB}.snapshot().cells.some((c) => c.code.includes(${J(text)}))`, 5000); };
  await type("first_text = 1");
  await leave();
  const one = await waits();
  await shown();
  const none = await waits();
  await leave();
  const same = await waits();
  await shown();
  await type("second_text = 2");
  await leave();
  const two = await waits();
  check(one.length === 1 && none.length === 0 && J(same) === J(one), "4. a page left, and shown again: what waits is taken back, and is the same if nothing more was typed", { one, none, same });
  check(two.length === 1 && two[0][1].includes("second_text") && two[0][0] !== one[0]?.[0], "4. …with more typed there it is another one, so a page that made the first makes it too", { one, two });
};
// What is typed with its save pending, the page loaded again as the files can't be opened, where it's back, and nothing more
// typed: it stays kept in the browser till the notebook made of it is stored, whatever becomes of the tab.
const pending = async () => {
  const DRAFTS = `Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).length`, HERE = `${NB}.snapshot().cells.some((c) => c.code.includes("typed_here"))`;
  const HELD = `(() => { const P = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...a) { if (/^typed-/.test(v?.id ?? "")) throw new DOMException("the test's refusal", "QuotaExceededError"); return P.call(this, v, ...a); }; })()`;
  await Promise.all([["the tab closed", 1, true], ["two such pages, and the tab closed", 2, true], ["the page loaded again", 1, false], ["two such pages, and loaded again", 2, false], ["the notebook of its own can't be stored, and the tab closed", 1, true, true], ["the notebook of its own can't be stored, and loaded again", 1, false, true], ["such a page, another tab opened beside it, and loaded again", 1, false, false, true], ["two such pages, another tab opened beside them, and loaded again", 2, false, false, true]].map(async ([what, reloads, close, full, other]) => {
    const c = await visit();
    let t = await Tab.open(c);
    await t.go(); await t.until(editable); await t.settled((h) => h.stored.length === 1 && h.listed.length === 1);
    await t.ev(`(() => { const s = ${NB}.store; s.save = () => new Promise(() => {}); return 1; })()`);
    await t.type("\ntyped_here = 1"); await t.until(HERE, 5000);
    const refuse = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: REFUSED });
    let back = true;
    for (let i = 0; i < reloads; i++) { await t.go(); await t.until(`document.querySelector("#cells .cell textarea")?.readOnly === false && /refusal/.test(document.body.innerText)`, 30000); if (!i) back = await t.until(HERE, 8000); else await sleep(1500); }
    // (another tab, whose files open: the text is the first one's still.  It looks for 3 s whether a page that had it is closed)
    const u = other && await Tab.open(c);
    if (u) { await u.go(); await u.until(editable); await sleep(4500); }
    await t.send("Page.removeScriptToEvaluateOnNewDocument", refuse);
    if (full) {
      const no = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HELD });
      await t.go(); await t.until(editable); await sleep(2500);
      await t.send("Page.removeScriptToEvaluateOnNewDocument", no);
    }
    if (close) { const u = await Tab.open(c); await t.send("Page.close").catch(() => {}); await sleep(500); t = u; }
    await t.go(); await t.until(editable);
    const mine = (h) => h.stored.filter((d) => d.code.includes("typed_here"));
    await t.settled((h) => mine(h).length === 1, 10000); await sleep(1500);
    const h = await t.has(), l = mine(h), left = await t.ev(DRAFTS);
    check(back && l.length === 1 && l[0].name === (close ? "Welcome" : "Welcome (your changes, not saved there)") && left === 0, `4. typed with its save pending, the files not to be opened, ${what}: ${close ? "it's back in its notebook" : "it's a notebook of its own"}, once`, { back, left, stored: h.stored.map((d) => [d.name, d.code.split("typed_here").length - 1]) });
    await t.send("Page.close").catch(() => {});
  }));
};
const several = async () => {
  const c = await visit(), t = await Tab.open(c), refuse = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: REFUSED });
  // (and the page shown: hidden, its title takes no focus and its cells no mouse)
  const up = `document.querySelector("#cells .cell textarea")?.readOnly === false && getComputedStyle(document.querySelector("#nbname")).visibility === "visible" && !!window.sagebrush && /couldn't be opened|refusal/.test(document.body.innerText)`;
  const shows = async (text, what) => check(await t.until(`JSON.stringify([${NB}.snapshot().cells.map((c) => c.code), document.querySelector("#nbname").value]).includes(${J(text)})`, 5000), `4. (typed ${what})`);
  const next = async () => { await t.go(); check(await t.until(up, 30000), "4. (the files can't be opened)"); };
  await next();
  await t.type("\nin_code = 1");
  await shows("in_code", "in a code cell");
  await next();
  // (a text cell's editor, by keys)
  const at = await t.ev(`(() => { const r = document.querySelector("#cells .cell .mdout").getBoundingClientRect(); return { x: r.x + 30, y: r.y + 12 }; })()`);
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await t.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
  await t.until(`document.activeElement?.closest?.("#cells")`, 5000);
  for (const text of "lilac") for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: text, ...(type === "keyDown" ? { text } : {}) });
  await shows("lilac", "in a text cell's editor");
  await next();
  await t.ev(`document.querySelector("#nbname").select()`);
  await t.send("Input.insertText", { text: "crocus" });
  await shows("crocus", "as the title");
  // (a notebook with an output, and one with a picture, each too large for the tab's storage)
  for (const [mark, cell] of [["by_output", { id: "o", code: "1", outputs: [{ type: "stream", name: "stdout", text: "x".repeat(5_400_000) }] }], ["by_picture", { id: "p", type: "markdown", code: "a picture", attachments: { "a.png": { "image/png": "A".repeat(5_400_000) } } }]]) {
    await t.ev(`(async () => { const { type, ...rest } = JSON.parse(${J(J(cell)).replace(/x{100,}|A{100,}/, (m) => m[0] + "@")}, (k, v) => (typeof v === "string" && /^[xA]@$/.test(v) ? v[0].repeat(5400000) : v)), db = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); });
      await new Promise((ok, no) => { const x = db.transaction("notebooks", "readwrite"); x.objectStore("notebooks").put({ id: "big-${mark}", name: "${mark}", mode: "python", rev: 1, updated: Date.now(), cells: [{ id: "first", code: "a = 1" }, { ...(type ? { type } : {}), ...rest }] }); x.oncomplete = ok; x.onerror = () => no(x.error); });
      db.close(); localStorage.setItem("sagebrush-current", "big-${mark}"); sessionStorage.removeItem("sagebrush-tab-notebook"); })()`);
    await next();
    check(await t.until(`${NB}.store?.id === "big-${mark}"`, 5000), `4. (${mark}: shown)`);
    await t.type("\n" + mark + " = 1");
    await shows(mark + " = 1", "beside it");
  }
  // (one where nothing is typed; what waits by then, for another tab)
  await next();
  const kept = await t.ev(`sessionStorage.getItem("sagebrush-typed")`);
  check(JSON.parse(kept ?? "[]").length === 5, "4. five pages' texts wait", JSON.parse(kept ?? "[]").map((k) => k.doc.name));
  await t.ev(`localStorage.removeItem("sagebrush-current"); sessionStorage.removeItem("sagebrush-tab-notebook")`); // (a small notebook, up before the workspace)
  await t.send("Page.removeScriptToEvaluateOnNewDocument", refuse);
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HOLD + SOON + "; setTimeout(__open, 8000)" });
  await t.go();
  const early = await t.until(`!window.__let && document.querySelector("#cells .cell textarea")?.readOnly === false`, 20000);
  const all = (h) => ["in_code", "lilac", "by_output = 1", "by_picture = 1"].map((m) => h.stored.filter((d) => /your changes, not saved there/.test(d.name) && d.code.includes(m)).length).concat(h.stored.filter((d) => d.name === "crocus (your changes, not saved there)").length, h.stored.filter((d) => /not saved there/.test(d.name)).length, h.listed.filter((p) => /not saved there/.test(J(p))).length);
  const want = J([1, 1, 1, 1, 1, 5, 5]);
  await t.until(`window.__let && !!window.sagebrush?.workspace`, 20000);
  let h = await t.settled((h) => J(all(h)) === want, 25000);
  check(early && J(all(h)) === want, "4. …and each is a notebook of its own, though the workspace came after the page was up", { early, all: all(h), names: h.stored.map((d) => d.name) });
  check(await t.until(`sessionStorage.getItem("sagebrush-typed") === null`, 10000), "4. …and none waits any more");
  const u = await Tab.open(c);
  await u.go();
  await u.until(editable);
  await u.ev(`sessionStorage.setItem("sagebrush-typed", ${J(kept)})`);
  await u.go();
  check((await u.until(editable)) && (await u.until(`sessionStorage.getItem("sagebrush-typed") === null`, 10000)), "4. a tab that starts with a copy of that storage lets it go");
  await sleep(1000);
  h = await u.has();
  check(J(all(h)) === want, "4. …and makes none of them again", all(h));
  // (one that can't be made: the next one is, and it is itself at the next page)
  const two = ["bad", "good"].map((id) => ({ id, doc: { name: id, mode: "python", cells: [{ id: "a", code: id + " = 1" }] } }));
  const no = await u.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const P = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...a) { if (v?.id === "typed-bad") throw new DOMException("the test's refusal", "UnknownError"); return P.call(this, v, ...a); }; })()` });
  await u.ev(`sessionStorage.setItem("sagebrush-typed", ${J(J(two))})`);
  const has = (id) => (h) => h.stored.some((d) => d.id === "typed-" + id) && h.listed.length === h.stored.length;
  await u.go();
  await u.until(editable);
  h = await u.settled(has("good"));
  const left = await u.until(`JSON.parse(sessionStorage.getItem("sagebrush-typed") ?? "[]").map((k) => k.id).join() === "bad"`, 30000);
  // (the next one is let go once its making is over, which is after it is stored and listed: if that takes so long, what
  // it waits for: the workspace's lock, held or asked for, by this tab or the other)
  const why = left ? null : await u.ev(`navigator.locks.query().then((q) => ({ waits: JSON.parse(sessionStorage.getItem("sagebrush-typed") ?? "[]").map((k) => k.id), held: q.held.map((l) => l.name + " " + l.clientId), asked: q.pending.map((l) => l.name + " " + l.clientId), up: Math.round(performance.now()), said: document.querySelector("#status").textContent }))`).catch(String);
  check(has("good")(h) && !has("bad")(h) && left, "4. one that can't be made waits, and the next one is made", { why, stored: h.stored.map((d) => d.id), listed: h.listed });
  await u.send("Page.removeScriptToEvaluateOnNewDocument", no);
  await u.go();
  await u.until(editable);
  h = await u.settled(has("bad"));
  check(has("bad")(h), "4. …and it is made by the next page", h.stored.map((d) => d.id));
};
const bare = async () => {
  for (const [what, source] of [["the site's storage blocked", `for (const k of ["sessionStorage", "localStorage"]) Object.defineProperty(window, k, { get() { throw new DOMException("blocked (test)", "SecurityError"); } })`], ["plain http's page (no randomUUID, no Web Locks)", `delete Crypto.prototype.randomUUID; Object.defineProperty(Navigator.prototype, "locks", { value: undefined })`]]) {
    const t = await Tab.open(await visit());
    await t.send("Page.addScriptToEvaluateOnNewDocument", { source });
    await t.go();
    check(await t.until(`document.querySelector("#cells .cell textarea")?.readOnly === false`, 30000), `4. ${what}: the page starts`);
    await t.type("\ntyped_here = 1");
    check(await t.until(`${NB}.snapshot().cells.some((c) => c.code.includes("typed_here"))`, 5000), `4. ${what}: …and takes typing`);
  }
};
const over = async () => {
  const t = await Tab.open(await visit());
  // (the page's minute is over at once: it opens the notebook 5 s after its start, the workspace still to come)
  const { identifier } = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HOLD + `; { const T = window.setTimeout; window.setTimeout = (f, ms, ...a) => T(f, ms === 60000 ? 0 : ms, ...a); }` });
  await t.go();
  const early = await t.until(`!window.__let && document.querySelector("#cells .cell textarea")?.readOnly === false`);
  check(early, "5. the wait over first: the notebook opens");
  await t.ev(`__open()`);
  check(await t.until(`window.__let && ${editable}`), "5. …then the workspace is there");
  await t.type("\ntyped_here = 1");
  let h = await t.settled((h) => one(h) && h.stored[0].code.includes("typed_here"));
  check(one(h) && h.stored[0].code.includes("typed_here"), "5. …and what is typed after that is stored, in the one notebook", h);
  await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await t.go();
  await t.until(`!window.__held && ${editable}`);
  h = await t.settled((h) => one(h) && h.shown.includes("typed_here"));
  check(one(h) && h.shown.includes("typed_here"), "5. …and shown after a reload, in the one notebook", h);
};
const waits = async () => {
  // (another tab is making the first visit's notebook: this one, its files set up, waits for it with nothing to type in)
  const t = await Tab.open(await visit());
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `navigator.locks.request("sagebrush-first-notebook", () => new Promise((ok) => (window.__done = ok)))` });
  await t.go();
  const waiting = await t.until(`!!window.sagebrush?.workspace && (async () => (await navigator.locks.query()).pending.some((l) => l.name === "sagebrush-first-notebook"))()`);
  const title = await t.ev(`(() => { const i = document.querySelector("#nbname"); i.focus(); return [i.readOnly, !!${NB}?.store]; })()`);
  await t.send("Input.insertText", { text: "typed too early" });
  await t.ev(`__done()`);
  const up = await t.until(editable), after = await t.ev(`(() => { const i = document.querySelector("#nbname"); return [i.readOnly, i.value]; })()`);
  check(waiting && title[0] && !title[1] && up && !after[0] && !after[1].includes("too early"), "6. a tab that waits for another's first notebook: no title taken before it is there", { waiting, title, up, after });
};
try {
  const cases = { 1: slow, 2: between, 3: async () => { await together(); await together(true); }, 4: failed, "4 (back)": back, "4 (several)": several, "4 (pending)": pending, "4 (bare)": bare, 5: over, 6: waits };
  // (ONLY="4 (pending)": that one)
  for (const k of Object.keys(cases)) if (process.env.ONLY && process.env.ONLY !== k) delete cases[k]; else going.add(k);
  await Promise.all(Object.entries(cases).map(([k, f]) => f().catch((e) => check(false, `${k}. threw`, String(e?.stack ?? e))).finally(() => going.delete(k))));
  const own = errors.filter((e) => !e.includes("the test's refusal"));
  check(own.length === 0, "no page errors", own);
} finally { await close(); }
end();
