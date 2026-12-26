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
//  4. the workspace can't be opened: said, and the page opens at once, not saved and said so;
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
  for (const k of going) check(false, `${k}. not over after 3 min; its last row`, said.findLast((x) => x.startsWith(k + ".")) ?? "none yet");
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
    await this.send("Page.navigate", { url: base });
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
    return { made: made.cells[0].code, first, out: out?.saved ?? out, second, yes: yes?.saved ?? yes, third, no, fourth, never, last };
  })()`);
  check(r.made === "x = 1" && r.first === "x = 1", "2. files set up between a new notebook's reading and its first save: stored", r);
  check(r.out === "saved in this browser" && r.second === "x = 2", "2. …and its next save too", r);
  check(r.yes === "saved in this browser" && r.third === "x = 3", "2. a notebook read before they were set up, unchanged since: its save is stored", r);
  check(typeof r.no === "string" && /set up after/.test(r.no) && r.fourth === "x = 4", "2. …changed by another since: refused, nothing changed", r);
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
const failed = async () => {
  const t = await Tab.open(await visit());
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const O = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-workspace") throw new DOMException("the test's refusal", "UnknownError"); return O.call(this, name, ...a); }; })()` });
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
  const cases = { 1: slow, 2: between, 3: async () => { await together(); await together(true); }, 4: failed, 5: over, 6: waits };
  for (const k of Object.keys(cases)) going.add(k);
  await Promise.all(Object.entries(cases).map(([k, f]) => f().catch((e) => check(false, `${k}. threw`, String(e?.stack ?? e))).finally(() => going.delete(k))));
  check(errors.length === 0, "no page errors", errors);
} finally { await close(); }
end();
