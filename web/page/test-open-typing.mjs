// ci: web-runner order=487 chrome
// What is typed as a notebook is opened is never lost, and sync's switch survives an open meanwhile.  Each moment is held
// by the test (the save's saveHold, the next read's start), not met by timing.  With sync's journal off, then on:
//  1. typed, and the same notebook opened again (its row clicked) before that is saved: shown and stored after;
//  2. typed, and another notebook opened before it is saved: stored in the first, no copy made, nothing in the second;
//  2b. typed, its save begun and held, typed again, and another notebook, or the same one, opened: both are stored;
//  3. typed while another notebook, or the same one, is being read: the text isn't taken (the cells are read-only), or
//     it is stored; the notebook opened takes typing at once;
//  4. an open that fails shows the notebook before it again, editable, with what was typed in it; when that fails too, or
//     it was the same notebook, what is on screen is read-only, and the page says so and offers to try again or to keep
//     it as a new notebook, and goes on saying so;
//  4c. an open that overtakes another and fails shows the notebook before both; and one asked for while a failed open
//      shows the notebook before it again wins;
//  4d. the same with the save refused as the notebook was left: it is shown with what was typed (its title too), typing
//      on goes to the same notebook and no copy is made; so too by "Try again", and merged with a change made elsewhere.
// With the journal on:
//  4e. a reload that fails as the page takes over writing leaves the bar and its buttons, and no writer lock held;
//  4b. a save refused after its notebook was left is said, naming it; closing the page then asks first; and it is kept as
//      a copy by the next saved(), after which closing doesn't ask;
//  4f. a refusal said as the next notebook is shown stays under the title until what was refused is saved or kept, for
//      each notebook left by itself;
//  4g. text shown again after a refusal, while another tab writes the notebook: said, and stored once this one can;
//      left before that: kept as a copy;
//  4h. a takeover held before it leaves the page, another open failing meanwhile: the notebook goes on being saved;
//  4h. (journal off) a notebook left and opened again while its save is out, and that save refused then: it is sent again
//     by itself, and closing the page asks first until it has landed;
//  5. the switch's reopen overtaken by an open, and an open met by the switch's reopen: both end with the notebook asked
//     for shown and editable, and the reopen says it succeeded (else the page stays read-only until a reload); and the
//     reopen doesn't wait for an open that was overtaken, nor for its own read once overtaken; it leaves the
//     notebook shown on the page, typed in meanwhile, and a notebook asked for before the journal was on, and
//     shown after, is saved through it;
//  6. a notebook opened while the switch holds the notebook can't be changed until that lets go, its title, language and settings neither; and the page says why.
// And 7, with both: the Figures choice taken back in another tab is taken back here, and an edit doesn't bring it back;
// 8: a title stored just after its notebook was opened again isn't replaced by the older one that opening had read;
// 9: a refusal that lands after the notebook was told of another save doesn't stand until the next edit;
// 10: nor does one from before the notebook was told, by another tab's save, of what it had;
// 11: a refused text that a later one follows isn't sent after it, nor kept as a copy, through a failed open too;
// 12: a notebook kept as a new one, whose open failed, is never opened without its text, nor once the page has gone to another;
// 13: a copy kept, then deleted for good, isn't made again by an open of its id;
// 14: a replacement taken back, its save refused, is no stored text: what was typed stays said as not saved;
// 15: an older refused text goes with the later one that another tab stored, through a failed open too;
// 16: what another tab stored as an open failed is not said to be unsaved.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/page/test-open-typing.mjs
import { devtoolsPort, launchChrome } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const { profile, close } = launchChrome("sb-open-typing-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", "about:blank"]);
const port = await devtoolsPort(profile);
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + J(detail).slice(0, 500))); if (!ok) fails.push(what); return ok; };

const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page");
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map(), errors = [], dialogs = [];
let leave = true; // (whether the page may be left when it asks)
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails?.exception?.description ?? "").slice(0, 200));
  if (m.method === "Page.javascriptDialogOpening") { dialogs.push(m.params.type); void send("Page.handleJavaScriptDialog", { accept: leave }); }
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r?.result?.value; };
const until = async (expr, ms = 10000) => { for (const s = Date.now(); Date.now() - s < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
for (const m of ["Page.enable", "Runtime.enable"]) await send(m);

const S = "window.sagebrush", NB = `${S}.notebook`, W = `${S}.workspace`;
const go = async () => { await send("Page.navigate", { url: base }); await sleep(300); return until(`!!(${S}?.workspace && ${NB}?.store && document.querySelector("#cells .cell textarea"))`, 45000); };
// (sync's journal on as Workspace.activateJournal leaves it: the fence in phase "journal", in all three databases)
const journalOn = () => ev(`(async () => {
  const F = "__sagebrush-workspace__", open = (n) => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const db = await open("sagebrush");
  const f0 = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").get(F); r.onsuccess = () => ok(r.result); });
  if (!f0) return false;
  const f = { ...f0, phase: "journal", journal: 1 };
  await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"); t.objectStore("notebooks").put(f); t.oncomplete = ok; });
  db.close();
  const { id: _id, ...fence } = f;
  for (const n of ["sagebrush-history", "sagebrush-board-history"]) {
    if (!(await indexedDB.databases()).some((d) => d.name === n)) continue;
    const h = await open(n);
    if (h.objectStoreNames.contains("history")) await new Promise((ok) => { const t = h.transaction("history", "readwrite"), st = t.objectStore("history"), g = st.get([F, ""]); g.onsuccess = () => st.put({ ...(g.result ?? {}), nb: F, time: "", fence }); t.oncomplete = ok; });
    h.close();
  }
  return true;
})()`);
let made = 0;
/** A new notebook of one code cell, `x = 0`: its id. */
const create = async () => { const p = `/typed-${++made}.ipynb`; await ev(`${W}.create(${J(p)}, { content: { cells: [{ cell_type: "code", source: "x = 0", metadata: {}, outputs: [] }] } }).then(() => 1)`); return ev(`${W}.stat(${J(p)}).then((e) => e.ref)`); };
const open = async (id) => { await ev(`${S}.open(${J(id)}).then(() => 1, () => 0)`); return until(`${NB}.store?.id === ${J(id)} && ${editable}`); };
const editable = `document.querySelector("#cells .cell textarea")?.readOnly === false`;
/** Types `text` at the end of the first cell, as a person does: into the focused field, by the browser's own input. */
const type = async (text) => { await ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`); await send("Input.insertText", { text }); return ev(`document.querySelector("#cells .cell textarea").value.includes(${J(text)})`); };
const stored = (id) => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(id)}); g.onsuccess = () => { r.result.close(); ok((g.result?.cells ?? []).map((c) => c.code).join("|")); }; }; })`);
const shown = () => ev(`${NB}.snapshot().cells.map((c) => c.code).join("|")`);
const has = async (f, text, ms = 6000) => { for (const s = Date.now(); Date.now() - s < ms; await sleep(50)) if ((await f()).includes(text)) return true; return false; };
const count = () => ev(`${W}.list("/").then((l) => l.length)`);
/** The next read of a notebook to open held at its start (its store's load, after the open's detach), until `free()`. */
const hold = () => ev(`(() => { window.__reached = false; const P = Object.getPrototypeOf(${NB}.store), own = Object.hasOwn(P, "load"), load = P.load; P.load = async function (...a) { if (own) P.load = load; else delete P.load; window.__reached = true; await new Promise((r) => { window.__free = r; }); return load.apply(this, a); }; })()`);
const reached = () => until("window.__reached === true");
const free = () => ev("window.__free()");

try {
  check(await go(), "the page is open");
  for (const on of [false, true]) {
    const how = on ? "journal on" : "journal off", say = (ok, what, d) => check(ok, `[${how}] ${what}`, d);
    if (on) say((await journalOn()) && (await go()) && (await ev(`!!${NB}.store.journaled`)), "the page saves through the journal");
    if (!on) {
      // 4h. left and opened again while its save is out, and that save refused then: sent again by itself, and the page
      // asks before closing until that has landed (a journal's store shows what it has queued itself; this comes first,
      // as a case below turns the journal on)
      const a = await create(), b = await create();
      await open(a);
      await ev(`(() => { const s = ${NB}.store; s.save = async () => { await new Promise((r) => { window.__say = r; }); return "not saved: the test's refusal"; }; })()`);
      const took = await type(" + 16"), out = await until("!!window.__say");
      const again = (await open(b)) && (await open(a)) && (await shown()).includes("+ 16");
      await ev(`(() => { const s = ${NB}.store, save = s.save; window.__sent = 0; s.save = async (...x) => { window.__sent++; await new Promise((r) => { window.__let = r; }); s.save = save; return save.apply(s, x); }; })()`);
      await ev("window.__say()");
      say(took && out && again && (await until("window.__sent === 1")), "its save refused once it was opened again: sent again by itself", { took, out, again, sent: await ev("window.__sent") });
      leave = false;
      dialogs.length = 0;
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 2, y: 2, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 2, y: 2, button: "left", clickCount: 1 });
      await send("Page.navigate", { url: "about:blank" });
      await sleep(300);
      say(J(dialogs) === J(["beforeunload"]) && (await ev(`!!${S}`)) && !(await stored(a)).includes("+ 16"), "…closing the page before that has landed asks first", { dialogs, stored: await stored(a) });
      await ev("window.__let?.()");
      say(await has(() => stored(a), "x = 0 + 16"), "…and it is stored", await stored(a));
      await sleep(300);
      dialogs.length = 0;
      leave = true;
      say((await go()) && !dialogs.length, "…closing the page then asks no more", dialogs);
    }
    for (const same of [true, false]) {
      // 1, 2. typed, and an open before it is saved; the journal's save held between its start and its first write
      const a = await create(), b = same ? a : await create();
      await open(a);
      const files = await count();
      await ev(`(() => { const s = window.__old = ${NB}.store; if (s.journaled) s.saveHold = new Promise((r) => { window.__save = () => { s.saveHold = null; r(); }; }); })()`);
      const took = await type(" + 1");
      await ev(`${S}.open(${J(b)}).then(() => 1)`);
      await until(`${NB}.store && ${NB}.store !== window.__old`);
      await sleep(300);
      await ev("window.__save?.()");
      const what = same ? "typed, and the same notebook opened again at once" : "typed, and another notebook opened at once";
      say(took && (await has(() => stored(a), "x = 0 + 1")), `${what}: it is stored`, { took, stored: await stored(a) });
      say(await has(shown, same ? "x = 0 + 1" : "x = 0") && (same || !(await shown()).includes("+ 1")), `${what}: ${same ? "it is shown" : "the other is shown as it was"}`, await shown());
      say((await count()) === files, `${what}: no copy made`);
      say((await until(editable)) && (await type(" + 2")) && (await has(() => stored(b), "+ 2")), `${what}: the notebook shown then takes typing, and keeps it`);
    }
    for (const same of [true, false]) {
      // 2b. a save under way (the journal's held before its first write, a plain store's before it starts), one queued
      const a = await create(), b = same ? a : await create();
      await open(a);
      const files = await count();
      await ev(`(() => { const s = window.__old = ${NB}.store, held = new Promise((r) => { window.__save = r; }), save = s.save; window.__saves = 0;
        if (s.journaled) s.saveHold = held;
        s.save = function (...x) { window.__saves++; return s.journaled || window.__saves > 1 ? save.apply(s, x) : held.then(() => save.apply(s, x)); }; })()`);
      const first = await type(" + 1"), begun = await until("window.__saves === 1");
      const second = await type(" + 2");
      await ev(`${S}.open(${J(b)}).then(() => 1)`);
      const opened = await until(`${NB}.store && ${NB}.store !== window.__old`), waited = await ev("window.__saves === 1");
      await sleep(300);
      await ev("window.__old.saveHold = null, window.__save()");
      const what = `typed, being saved, typed again, and ${same ? "the same" : "another"} notebook opened`;
      say(first && begun && second && opened && waited && (await has(() => stored(a), "x = 0 + 1 + 2")), `${what}: all of it is stored`, { first, begun, second, opened, waited, stored: await stored(a) });
      say((await has(shown, same ? "+ 1 + 2" : "x = 0")) && (same || !(await shown()).includes("+ 1")) && (await count()) === files, `${what}: ${same ? "it is shown" : "the other is shown as it was"}, no copy made`, await shown());
      say((await until(editable)) && (await type(" + 3")) && (await has(() => stored(b), same ? "+ 1 + 2 + 3" : "+ 3")) && (await stored(a)).includes("+ 1 + 2"), `${what}: the notebook shown then takes typing, and keeps it`, [await stored(a), await stored(b)]);
    }
    for (const same of [false, true]) {
      // 3. typed between the detach and the read's end
      const a = await create(), b = same ? a : await create();
      await open(a);
      await hold();
      const opening = ev(`${S}.open(${J(b)}).then(() => 1)`);
      await reached();
      const took = await type(" + 3");
      await sleep(700);
      await free();
      await opening;
      const what = `typed while ${same ? "the same" : "another"} notebook is being read`;
      say(!took || (await has(() => stored(a), "+ 3", 3000)), `${what}: not taken, or kept`, { took, stored: await stored(a) });
      say((await until(`${NB}.store?.id === ${J(b)} && ${editable}`)) && (await type(" + 4")) && (await has(() => stored(b), "+ 4")), `${what}: the notebook then shown takes typing, and keeps it`);
    }
    {
      // 4. an open that fails after the detach: `times` times, the page's own openings after it counted
      const failing = (id, times) => ev(`(() => { let left = ${times}; const T = ${S}.shareTest; T.beforeAttach = () => { if (left-- > 0) throw new Error("the test's failed read"); T.beforeAttach = null; }; return ${S}.open(${J(id)}).then(() => false, () => true); })()`);
      const bar = () => ev(`(() => { const b = document.querySelector("#writerbar"); return b.hidden ? "" : b.textContent; })()`);
      const failBar = async () => /couldn't be opened/.test(await bar()); // (what else it says stays until another notebook is shown)
      const press = (label) => ev(`[...document.querySelectorAll("#writerbar button")].find((b) => b.textContent === ${J(label)})?.click()`);
      const locked = async () => !(await ev(editable)) && (await ev(`document.querySelector("#nbname")?.readOnly`)) === true && !(await type(" + 9"));
      const a = await create(), b = await create();
      await open(a);
      await ev(`window.__plain = ${NB}.store`);
      const took = await type(" + 5");
      const failed = await failing(b, 1);
      say(took && failed && (await until(`${NB}.store?.id === ${J(a)} && ${editable}`)) && (await shown()).includes("+ 5") && !(await bar()), "an open that fails: the notebook before it is shown again, editable, with what was typed", { took, failed, shown: await shown(), bar: await bar() });
      say((await type(" + 6")) && (await has(() => stored(a), "+ 5 + 6")), "…and takes typing, and keeps it", await stored(a));
      const twice = await failing(b, 99);
      say(twice && (await locked()) && /couldn't be opened/.test(await bar()) && (await shown()).includes("+ 5 + 6"), "an open that fails, and the one before it too: what is left is read-only, its title too, and the page says so", { twice, bar: await bar(), shown: await shown() });
      await press("Try again");
      await sleep(500);
      say((await locked()) && /couldn't be opened/.test(await bar()), "…tried again, failing still: the same", await bar());
      await ev(`${S}.shareTest.beforeAttach = null`);
      await press("Try again");
      say((await until(`${NB}.store?.id === ${J(a)} && ${editable}`)) && !(await failBar()) && (await type(" + 7")) && (await has(() => stored(a), "+ 7")), "…tried again: the notebook is open, takes typing, and keeps it", { bar: await bar(), stored: await stored(a) });
      const same = await failing(a, 1);
      say(same && (await locked()) && /couldn't be opened/.test(await bar()), "the same notebook opened again, and failing: read-only, and said", { same, bar: await bar() });
      // (kept as a new notebook, and that failing too: no writer lock is left held for it, and trying again has its text)
      const locks = () => ev(`navigator.locks.query().then((q) => [...q.held, ...q.pending].filter((l) => l.name.includes("writer")).length)`);
      const was = await locks();
      await ev(`(() => { const P = Object.getPrototypeOf(window.__plain), own = Object.hasOwn(P, "load"), load = P.load; window.__kept = false; P.load = async function (...x) { if (own) P.load = load; else delete P.load; await load.apply(this, x); window.__kept = true; throw new Error("the test's failed read"); }; })()`);
      await press("Keep it as a new notebook");
      await until("window.__kept");
      await sleep(300);
      say((await locks()) <= was && (await locked()) && /couldn't be opened/.test(await bar()), "…kept as a new notebook, failing: read-only, said, and nothing left locked for it", { was, now: await locks(), bar: await bar() });
      await press("Try again");
      say((await until(`${NB}.store && ${NB}.store.id !== ${J(a)} && ${NB}.store.id !== ${J(b)} && ${editable}`)) && !(await failBar()) && (await shown()).includes("+ 7") && (await type(" + 8")) && (await has(async () => stored(await ev(`${NB}.store.id`)), "+ 7 + 8")), "…kept as a new notebook: its text there, editable and stored", { bar: await bar(), shown: await shown() });
      say((await open(a)) && (await type(" + 10")) && (await has(() => stored(a), "+ 7 + 10")), "…and the one it was opens, takes typing, and keeps it", await stored(a));
      // 4c. an open overtaken by one that fails
      const c = await create();
      await open(a);
      await hold();
      const slow = ev(`${S}.open(${J(b)}).then(() => 1, () => 0)`);
      await reached();
      await failing(c, 1);
      const back = await until(`${NB}.store?.id === ${J(a)} && ${editable}`, 4000);
      await free();
      await slow;
      say(back && (await ev(`${NB}.store?.id === ${J(a)}`)) && (await type(" + 11")) && (await has(() => stored(a), "+ 11")), "an open that fails having overtaken another: the notebook before both is shown again, takes typing, and keeps it", { back, bar: await bar() });
      // (the way back held before it leaves the page, while another notebook is asked for)
      await open(a);
      await ev(`(() => { const T = ${S}.shareTest; let n = 0; window.__back = false; T.beforeLeave = () => (++n === 2 ? (T.beforeLeave = null, window.__back = true, new Promise((r) => { window.__go = r; })) : undefined); })()`);
      const fails1 = failing(b, 1);
      const held = await until("window.__back", 4000);
      await ev(`Promise.race([${S}.open(${J(c)}), new Promise((r) => { setTimeout(r, 5000); })]).then(() => 1)`);
      await ev(`(${S}.shareTest.beforeLeave = null, window.__go?.())`);
      await fails1;
      await sleep(200);
      say(held && (await ev(`${NB}.store?.id === ${J(c)} && ${editable}`)) && (await type(" + 12")) && (await has(() => stored(c), "+ 12")), "a notebook asked for while a failed open goes back to the one before: the one asked for is shown, takes typing, and keeps it", { held, c: await ev(`${NB}.store?.id === ${J(c)}`) });
      // 4d. the save made as the notebook is left refused `times` times, and the open failing
      const refuse = (times) => ev(`(() => { let n = ${times}; const s = ${NB}.store, save = s.save; s.save = async function (...x) { if (n-- > 0) { await new Promise((r) => { setTimeout(r, 30); }); return "not saved: the test's refusal"; } return save.apply(s, x); }; })()`);
      const title = (name) => ev(`(() => { const t = document.querySelector("#nbname"); t.value = ${J(name)}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      const name = (id) => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(id)}); g.onsuccess = () => { r.result.close(); ok(g.result?.name); }; }; })`);
      const unsaved = () => ev(`document.querySelector("#unsaved")?.textContent ?? ""`);
      const settled = async () => { await ev(`${NB}.saved().then(() => 1, () => 0)`); return ev(`${NB}.leftOutstanding === 0`); };
      for (const times of [1, 2]) {
        const d = await create(), e = await create();
        await open(d);
        const files = await count();
        await refuse(times);
        await title(`Named ${on} ${times}`);
        const took = await type(" + 43");
        const failed = await failing(e, 1);
        const back = (await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await shown()) === "x = 0 + 43" && (await ev(`document.querySelector("#nbname").value`)) === `Named ${on} ${times}`;
        await settled(); // (the second refusal, of the save that follows)
        const on2 = (await type(" + 44")) && (await has(() => stored(d), "x = 0 + 43 + 44"));
        say(took && failed && back && on2 && (await settled()) && (await count()) === files, `an open that fails, the save of the notebook before it refused (${times}): shown with what was typed, typing on keeps it all there, no copy made`, { took, failed, back, on2, shown: await shown(), stored: await stored(d), files: [files, await count()], title: await ev(`document.querySelector("#nbname").value`) });
      }
      for (const same of [false, true]) {
        const d = await create(), e = same ? d : await create();
        await open(d);
        const files = await count();
        await refuse(1);
        const took = await type(" + 43");
        await failing(e, 99);
        const stuck = (await locked()) && (await failBar());
        const held = await ev(`navigator.locks.query().then((q) => [...q.held, ...q.pending].filter((l) => l.name.endsWith(${J(d)}) && l.name.includes("writer")).length)`);
        await ev(`${S}.shareTest.beforeAttach = null`);
        await press("Try again");
        const back = (await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await shown()) === "x = 0 + 43";
        const on2 = (await type(" + 44")) && (await has(() => stored(d), "x = 0 + 43 + 44"));
        say(took && stuck && back && on2 && (await settled()) && (await count()) === files, `the same, ${same ? "the same notebook opened again" : "and the way back failing too"}: "Try again" shows what was typed, and typing on keeps it all there`, { took, stuck, back, on2, shown: await shown(), stored: await stored(d), files: [files, await count()] });
        say(held === 0, "…and while it isn't open, its writer lock is free", held);
      }
      {
        // 7. the Figures choice taken back elsewhere, which leaves that document no metadata: taken back here too; kept
        // if it was changed here since; and what else the metadata has is merged by itself
        const d = await create();
        await open(d);
        const merged = (mine, base, theirs, keep = true) => ev(`(() => { const nb = ${NB}, doc = nb.snapshot(), rev = 1e6 * ++window.__revs, at = (metadata, rev) => { const { metadata: _m, ...rest } = doc; return { ...rest, ...(metadata ? { metadata } : {}), rev }; };
          nb.applyRemote(at(${J(base)}, rev), false); nb.applyRemote(at(${J(base)}, rev + 1)); nb.setMeta({ metadata: ${J(mine)} }); nb.applyRemote(at(${J(theirs)}, rev + 2), ${keep}); return JSON.stringify(nb.snapshot().metadata ?? null); })()`);
        await ev("window.__revs = 1");
        const png = { sagebrush: { figures: "png" } }, svg = { sagebrush: { figures: "svg" } }, more = { sagebrush: { figures: "png", x: 1 }, k: 1 };
        const got = [await merged(png, png, null), await merged(svg, png, null), await merged(more, png, null), await merged(png, png, svg), await merged(svg, null, null), await merged(png, png, null, false)];
        say(J(got) === J(["null", J(svg), J({ sagebrush: { x: 1 }, k: 1 }), J(svg), J(svg), "null"]), "Figures taken back elsewhere, the last of the metadata: taken back here, unless chosen here since; a revert takes it back", got);
        // (the language: chosen here since, elsewhere, on both sides)
        const lang = (mine, theirs) => ev(`(() => { const nb = ${NB}, doc = nb.snapshot(), rev = 1e6 * ++window.__revs; nb.applyRemote({ ...doc, mode: "python", rev }, false); nb.applyRemote({ ...doc, mode: "python", rev: rev + 1 }); nb.setMode(${J(mine)}); nb.applyRemote({ ...doc, mode: ${J(theirs)}, rev: rev + 2 }); return nb.mode; })()`);
        const langs = [await lang("sage", "python"), await lang("python", "r"), await lang("sage", "r"), await lang("r", "r")];
        say(J(langs) === J(["sage", "r", "sage", "r"]), "the language chosen here stays over another chosen elsewhere meanwhile; one chosen only there is taken", langs);
        await ev(`${NB}.setMode("python"), ${NB}.saved().then(() => 1, () => 0)`);
      }
      if (!on) {
        // 9. a save refused slowly, and what another save of the notebook stored told to the page before that: the refused
        // one is sent again by the next saved(), not said to be unsaved until the next edit
        const d = await create();
        await open(d);
        const got = await ev(`(async () => { const nb = ${NB}, s = nb.store, save = s.save; let end; const begun = new Promise((go) => { s.save = function () { s.save = save; go(); return new Promise((r) => { end = () => r("not saved: the test's refusal"); }); }; });
          nb.setMeta({ mark: 1 }); const first = nb.saved().then(() => "", (e) => e.message); await begun;
          const rec = await s.loadRecord(); nb.applyRemote({ ...rec, ...nb.snapshot(), told: 1, rev: rec.rev + 1 }); await Promise.resolve(); end();
          return [await first, await nb.saved().then(() => "", (e) => e.message), nb.leftOutstanding]; })()`);
        say(J(got) === J(["the test's refusal", "", 0]), "a save refused after what it had was told as stored: said once, then sent again and saved", got);
      }
      {
        // 10. a save refused, and then the record told with what it had, stored by another tab: no longer said to be
        // unsaved; told with something else: merged, and saved
        for (const same of [true, false]) {
          const d = await create();
          await open(d);
          const got = await ev(`(async () => { const nb = ${NB}, s = nb.store, save = s.save, said = []; const off = nb.on("saved", (t) => said.push(t));
            s.save = async () => { s.save = save; return "not saved: the test's refusal"; };
            nb.setMeta({ mark: 1 }); const first = await nb.saved().then(() => "", (e) => e.message);
            const rec = await new Promise((ok) => { let rec; const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(${J(d)}); g.onsuccess = () => st.put(rec = { ...g.result, ...(${same} ? { mark: 1 } : { other: 2 }), rev: (g.result.rev ?? 0) + 1 }); t.oncomplete = () => { db.close(); ok(rec); }; }; });
            const ch = new BroadcastChannel("sagebrush-notebooks"); ch.postMessage({ from: "another tab", id: ${J(d)}, doc: rec }); ch.close();
            for (let i = 0; i < 60 && said.at(-1).startsWith("not"); i++) await new Promise((r) => setTimeout(r, 50));
            const end = await s.loadRecord(); off();
            return [first, said.at(-1).split(" ")[0], document.querySelector("#saved").textContent.split(" ")[0], nb.leftOutstanding, end.mark, end.other ?? 0]; })()`);
          say(J(got) === J(["the test's refusal", "saved", "saved", 0, 1, same ? 0 : 2]), `a save refused, then the notebook told ${same ? "as another tab stored it, with the same in it" : "with another change of it"}: said to be saved`, got);
        }
      }
      if (on) {
        // 12. "Keep it as a new notebook", whose open fails, then sync's reopen of it: it has the text kept, by that reopen,
        // or by "Try again" once that fails too
        const press = (label) => ev(`[...document.querySelectorAll("#writerbar button")].find((b) => b.textContent === ${J(label)} && !b.disabled)?.click()`), fail = (times) => ev(`(() => { let left = ${times}; const T = ${S}.shareTest; T.beforeAttach = () => { if (left-- > 0) throw new Error("the test's failed read"); T.beforeAttach = null; }; })()`);
        const nav = `${S}.trashTest.nav`, bar = `document.querySelector("#writerbar").textContent`;
        for (const again of [false, true]) {
          const d = await create(), other = await create();
          await open(d);
          await type(" + kept");
          await fail(99);
          await ev(`${S}.open(${J(other)}).then(() => 1, () => 1)`);
          const text = await shown();
          await press("Keep it as a new notebook");
          await until(`[...document.querySelectorAll("#writerbar button")].every((b) => !b.disabled)`);
          await sleep(200);
          await fail(again ? 1 : 0);
          const re = await ev(`${nav}.reopen()`);
          if (again) await press("Try again");
          const opened = await until(`${NB}.store && ${editable}`, 5000), id = await ev(`${NB}.store?.id`);
          say(/kept$/.test(text) && re === !again && opened && id !== d && id !== other && (await shown()) === text && (await type(" + 20")) && (await has(() => stored(id), "+ kept + 20")), `a notebook kept as a new one, its open failed, then opened again by ${again ? '"Try again"' : "sync's reopen"}: with its text`, { text, re, opened, shown: await shown(), bar: await ev(bar) });
          say(await has(() => stored(d), "x = 0 + kept"), "…and the notebook it was typed in has it too", await stored(d));
          if (!opened) { await fail(0); await open(d); }
        }
        // (kept as new three times, each open failing, then another notebook opened: none of the three is there any more)
        const d = await create(), other = await create(), gone = [];
        await open(d);
        await fail(99);
        await ev(`${S}.open(${J(other)}).then(() => 1, () => 1)`);
        for (let i = 0; i < 3; i++) {
          await press("Keep it as a new notebook");
          await until(`[...document.querySelectorAll("#writerbar button")].every((b) => !b.disabled)`);
          await sleep(200);
          gone.push(await ev(`${S}.imagesTest.ref()`));
        }
        await fail(0);
        await open(other);
        const back = [];
        for (const id of gone) back.push(await ev(`${S}.open(${J(id)}).then((x) => x, (e) => e.message)`));
        say(new Set([...gone, d, other]).size === 5 && back.every((x) => x === false) && (await ev(`${NB}.store.id`)) === other, "kept as new three times, each open failing, then another notebook opened: an open of any of the three finds nothing", { gone, back });
      }
      {
        // 13. a text refused after its notebook was left, kept as a copy; the copy deleted for good, never opened
        const d = await create(), other = await create(), names = () => ev(`${W}.list("/").then((l) => l.map((e) => e.path))`), had = await names();
        await open(d);
        await ev(`(() => { const s = ${NB}.store; s.save = async () => "not saved: the test's refusal"; })()`);
        await type(" + 61");
        await open(other);
        await settled();
        const copy = (await names()).find((p) => !had.includes(p)), id = copy && (await ev(`${W}.stat(${J(copy)}).then((e) => e.ref)`)), text = id && (await stored(id));
        // (as a person does it, in Files: only a person may empty Trash)
        const foot = (label) => until(`(() => { const b = [...document.querySelectorAll(".ffoot button")].find((x) => x.textContent === ${J(label)}); b?.click(); return !!b; })()`, 5000);
        await ev(`${W}.remove(${J(copy)}).then(() => { window.__confirm = window.confirm; window.confirm = () => true; const b = document.querySelector("#wsfilesbtn"); if (b.getAttribute("aria-pressed") !== "true") { window.__shut = b; b.click(); } return 1; })`);
        const clicked = (await foot("Trash")) && (await foot("Empty Trash…"));
        const emptied = clicked && (await (async () => { for (let i = 0; i < 60; i++, await sleep(100)) if ((await stored(id)) === "") return true; return false; })());
        await foot("← All files");
        await ev("(window.confirm = window.__confirm, window.__shut?.click(), window.__shut = null, 1)");
        const files = await count();
        const re = await ev(`${S}.open(${J(id)}).then((x) => x, (e) => e.message)`);
        await sleep(200);
        say(text === "x = 0 + 61" && emptied && re === false && (await stored(id)) === "" && (await count()) === files, "a copy kept of a refused text, deleted for good, then asked for by its id: not there, and not made again", { copy, id, text, emptied, re, now: await stored(id) });
      }
      {
        // 14. a replacement made here (an agent's write), typed over; both saves refused, and the replacement taken back
        const d = await create();
        await open(d);
        await ev(`${NB}.saved().then(() => 1)`);
        const got = await ev(`(async () => { const nb = ${NB}, s = nb.store, rec = nb.snapshot(); let end; const said = [], off = nb.on("saved", (t) => said.push(String(t)));
          window.__free14 = () => { delete s.save; off(); };
          const held = new Promise((r) => { end = r; }); s.save = async () => { await held; return "not saved: the test's refusal"; };
          nb.replace({ ...rec, cells: [{ ...rec.cells[0], code: "x = 1" }] }); await new Promise((r) => setTimeout(r, 50));
          const wrote = nb.snapshot(), t = document.querySelector("#cells .cell textarea"); t.value += " + 42"; t.dispatchEvent(new Event("input", { bubbles: true }));
          end(); await nb.saved().catch(() => {});
          said.length = 0; nb.takeBack(rec, wrote); const then = !!nb.saveFailure(nb.docKey); await nb.saved().catch(() => {});
          return [then, !!nb.saveFailure(nb.docKey), said.some((t) => t === "saved")]; })()`);
        const text = await shown(), was = await stored(d);
        await ev("window.__free14()");
        await settled();
        say(J(got) === J([true, true, false]) && text === "x = 1 + 42" && was === "x = 0" && (await stored(d)) === text, "a replacement taken back, its save and that of what was typed over it refused: said not to be saved until it is", { got, text, was, stored: await stored(d) });
      }
      // (what another tab stores: the record written, and told as its store tells it)
      const elsewhere = (id, code, tell = true) => `(async () => { const rec = await new Promise((ok) => { let rec; const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(${J(id)}); g.onsuccess = () => st.put(rec = { ...g.result, cells: [{ ...g.result.cells[0], code: ${J(code)} }], rev: (g.result.rev ?? 0) + 1 }); t.oncomplete = () => { db.close(); ok(rec); }; }; }); if (${tell}) { const ch = new BroadcastChannel("sagebrush-notebooks"); ch.postMessage({ from: "another tab", id: ${J(id)}, doc: rec }); ch.close(); } })()`;
      const refuseAll = () => ev(`(() => { const s = ${NB}.store; (window.__refusing ??= new Set()).add(s); s.save = async () => "not saved: the test's refusal"; })()`), allow = () => ev("(() => { for (const s of window.__refusing ?? []) delete s.save; window.__refusing = null; })()");
      if (!on) for (const failedOpen of [false, true]) {
        // 15. refused as it was left, opened again, typed in and refused again; then another tab stores all of it
        const d = await create(), other = await create();
        await open(d);
        const files = await count();
        await refuseAll();
        await type(" + 1");
        await open(other);
        await open(d);
        await refuseAll();
        await type(" + 2");
        await ev(`${NB}.saved().then(() => 1, () => 0)`);
        if (failedOpen) { await failing(other, 1); await until(`${NB}.store?.id === ${J(d)} && ${editable}`); await refuseAll(); }
        const text = await shown();
        await ev(elsewhere(d, "x = 0 + 1 + 2"));
        await until(`${NB}.leftOutstanding === 0 && !${NB}.saveFailure(${NB}.docKey)`, 3000);
        const left = await ev(`${NB}.leftOutstanding`), said = await unsaved(), end = await ev(`${NB}.saved().then(() => "", (e) => e.message)`);
        await sleep(300);
        say(text === "x = 0 + 1 + 2" && left === 0 && !said && !end && (await count()) === files && (await stored(d)) === text, `two saves of a notebook refused${failedOpen ? ", an open failing after" : ""}, then all of it stored by another tab: nothing said, no copy`, { text, left, said, end, files, now: await count() });
        await allow();
      }
      for (const same of [true, false]) {
        // 16. a save refused, another notebook's open failing, and meanwhile the record written by another tab
        const d = await create(), other = await create();
        await open(d);
        const files = await count();
        await refuseAll();
        await type(" + 71");
        await ev(`${NB}.saved().then(() => 1, () => 0)`);
        await ev(`(() => { const T = ${S}.shareTest; T.beforeAttach = async () => { T.beforeAttach = null; await ${elsewhere(d, same ? "x = 0 + 71" : "x = 7", false)}; throw new Error("the test's failed read"); }; return ${S}.open(${J(other)}).then(() => false, () => true); })()`);
        await until(`${NB}.store?.id === ${J(d)} && ${editable}`);
        const failing = () => ev(`!!${NB}.saveFailure(${NB}.docKey)`);
        if (same) await until(`/^saved/.test(document.querySelector("#saved").textContent)`, 3000);
        const refused = await failing(), says = await ev(`document.querySelector("#saved").textContent`), text = await shown();
        await allow();
        await settled();
        say(same ? !refused && /^saved/.test(says) && text === "x = 0 + 71" && (await count()) === files : refused && /71/.test(text), same ? "a save refused, and its text stored by another tab as an open fails: shown again, and said to be saved" : "…something else stored there: what was typed is still said not to be saved", { refused, says, text, now: await count(), files });
      }
      if (!on) {
        // 11. a save refused as the notebook was left, which is opened again and typed in, that save refused too, and shown
        // again after an open that fails: once saved, the first refused text isn't sent after it, nor kept as a copy
        const d = await create(), other = await create();
        await open(d);
        const files = await count(), refuse = () => ev(`(() => { const s = ${NB}.store; (window.__refusing ??= new Set()).add(s); s.save = async () => "not saved: the test's refusal"; })()`);
        await refuse();
        await type(" + 1");
        await open(other);
        await open(d);
        const first = await shown();
        await refuse();
        await type(" + 2");
        await ev(`${NB}.saved().then(() => 1, () => 0)`);
        await ev(`(() => { let left = 1; const T = ${S}.shareTest; T.beforeAttach = () => { if (left-- > 0) throw new Error("the test's failed read"); T.beforeAttach = null; }; return ${S}.open(${J(other)}).then(() => false, () => true); })()`);
        await until(`${NB}.store?.id === ${J(d)} && ${editable}`);
        const back = await shown();
        await ev("(() => { for (const s of window.__refusing) delete s.save; })()"); // (the refusal over)
        const end = await ev(`${NB}.saved().then(() => "", (e) => e.message)`);
        await sleep(300);
        say(/\+ 1$/.test(first) && /\+ 1 \+ 2$/.test(back) && !end && (await has(() => stored(d), "+ 1 + 2")) && (await count()) === files && (await ev(`${NB}.leftOutstanding`)) === 0, "two saves of a notebook refused, the second after it was opened again, then shown again after a failed open: saved with both, no copy", { first, back, end, stored: await stored(d), files, now: await count(), left: await ev(`${NB}.leftOutstanding`) });
      }
      if (!on) {
        // 8. a title typed, its save landing just after the notebook is opened again with the title before it, whose file
        // was never renamed: the file isn't renamed to that older title, which would write it over the newer
        const d = await create(), put = (name) => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(${J(d)}); g.onsuccess = () => st.put({ ...g.result, rev: (g.result.rev ?? 0) + 1, name: ${J(name)}, file_rename: ${J(name)} }); t.oncomplete = () => { db.close(); ok(1); }; }; })`);
        const where = () => ev(`${W}.list("/").then((l) => l.find((e) => e.ref === ${J(d)})?.path ?? "")`);
        await open(await create());
        await put("Older title");
        await ev(`(() => { const nb = ${NB}, off = nb.on("attached", () => { off(); window.__put = new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(${J(d)}); g.onsuccess = () => st.put({ ...g.result, rev: g.result.rev + 1, name: "Newer title", file_rename: "Newer title" }); t.oncomplete = () => { db.close(); ok(1); }; }; }); }); })()`);
        await ev(`${S}.open(${J(d)}).then(() => window.__put)`);
        await sleep(1500);
        const stays = await name(d), path = await where();
        await open(await create());
        await open(d);
        const renamed = await (async () => { for (let i = 0; i < 60; i++, await sleep(100)) if ((await where()) === "/Newer title.ipynb") return true; return false; })();
        say(stays === "Newer title" && !/Older/.test(path) && renamed && (await name(d)) === "Newer title", "a title stored just after the notebook was opened again with an older one: it stays, and the file gets it", { stays, path, renamed, name: await name(d) });
      }
      if (!on) {
        // …in a second tab with the same notebook, and the first one's next edit doesn't bring it back
        const d = await create(), meta = () => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(d)}); g.onsuccess = () => { r.result.close(); ok(JSON.stringify(g.result?.metadata ?? null)); }; }; })`);
        await open(d);
        await ev(`${NB}.setFigures("png"), ${NB}.flush(), 1`);
        const set = await has(meta, "png");
        const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(base)}`, { method: "PUT" })).json(), other = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((r) => (other.onopen = r));
        let k = 0;
        const there = (expression) => new Promise((r) => { const id = ++k, f = (e) => { const m = JSON.parse(e.data); if (m.id === id) { other.removeEventListener("message", f); r(m.result?.result?.value); } }; other.addEventListener("message", f); other.send(J({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
        for (let i = 0; i < 300 && !(await there(`!!(${S}?.workspace && ${NB}?.store)`)); i++) await sleep(100);
        const theirs = await there(`${S}.open(${J(d)}).then(() => ${NB}.figures())`);
        await there(`${NB}.setFigures("auto"), ${NB}.flush(), ${NB}.saved().then(() => 1)`);
        const gone = await has(meta, "null");
        await sleep(300);
        const here = await ev(`${NB}.figures()`), took = (await type(" + 7")) && (await has(() => stored(d), "x = 0 + 7"));
        await ev(`${NB}.saved().then(() => 1, () => 0)`);
        say(set && theirs === "png" && gone && here === "auto" && took && (await meta()) === "null", "Figures set to PNG, and back to Auto in another tab: Auto here too, and after the next edit", { set, theirs, gone, here, took, meta: await meta() });
        await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`);
        other.close();
      }
      if (!on) {
        const d = await create(), e = await create();
        await open(d);
        const files = await count();
        await refuse(1);
        await title("Typed title");
        await type(" + 43");
        // (another tab's change, a second cell, stored as the open fails)
        await ev(`(() => { const T = ${S}.shareTest; T.beforeAttach = async () => { T.beforeAttach = null; await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(${J(d)}); g.onsuccess = () => st.put({ ...g.result, rev: (g.result.rev ?? 0) + 1, cells: [...g.result.cells, { id: "elsewhere", code: "y = 1" }] }); t.oncomplete = () => { db.close(); ok(); }; }; }); throw new Error("the test's failed read"); }; return ${S}.open(${J(e)}).then(() => 0, () => 1); })()`);
        const back = (await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await shown()) === "x = 0 + 43|y = 1" && (await ev(`document.querySelector("#nbname").value`)) === "Typed title";
        say(back && (await type(" + 44")) && (await has(() => stored(d), "x = 0 + 43 + 44|y = 1")) && (await settled()) && (await name(d)) === "Typed title" && (await count()) === files, "the same, the notebook changed elsewhere meanwhile: shown with both and the title typed, and stored so", { title: await name(d), shown: await shown(), stored: await stored(d) });
      }
      {
        // 4f. two left, each refused, and an open failing: the second is shown again and saved, the first still said
        const d = await create(), e = await create(), g = await create();
        await open(d);
        await title(`First ${on}`);
        await ev(`${NB}.saved().then(() => 1)`);
        await refuse(1);
        await type(" + 21");
        await open(e);
        await title(`Second ${on}`);
        await ev(`(() => { const s = ${NB}.store, save = s.save; let n = 0; s.save = async function (...x) { return n++ ? save.apply(s, x) : "not saved: the test's refusal"; }; })()`);
        await type(" + 22");
        await failing(g, 1);
        const back = (await until(`${NB}.store?.id === ${J(e)} && ${editable}`)) && (await has(() => stored(e), "+ 22"));
        await sleep(200);
        const said = await unsaved();
        say(back && said.includes(`First ${on}`) && !said.includes(`Second ${on}`), "two notebooks left, their saves refused, the second shown again and saved: the first is still said, the second no more", { back, said });
        await settled();
        say(!(await unsaved()), "…and none once the first is saved or kept", await unsaved());
      }
      if (on) {
        // 4g. another tab takes the writer lock while the notebook isn't open
        for (const leaves of [false, true]) {
          const d = await create(), e = await create();
          await open(d);
          const files = await count();
          await refuse(1);
          await type(" + 43");
          await failing(e, 99);
          await ev(`new Promise((ok) => { void navigator.locks.request("sagebrush-nb-writer:" + ${J(d)}, () => { ok(1); return new Promise((r) => { window.__unlock = r; }); }); })`);
          await ev(`${S}.shareTest.beforeAttach = null`);
          await press("Try again");
          const back = (await until(`${NB}.store?.id === ${J(d)}`)) && !(await ev(editable)) && (await shown()) === "x = 0 + 43";
          await sleep(900);
          const why = await ev(`${NB}.saved().then(() => "", (x) => String(x?.message ?? x))`), said = await unsaved();
          say(back && why && /not saved: typed-\d+, shown here/.test(said), `"Try again" while another tab writes the notebook: what was typed is shown, and said not to be saved`, { back, why, said });
          if (leaves) await open(e);
          await ev("window.__unlock()");
          if (!leaves) say((await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await has(() => stored(d), "x = 0 + 43")) && (await type(" + 44")) && (await has(() => stored(d), "x = 0 + 43 + 44")) && (await settled()) && !(await unsaved()) && (await count()) === files, "…and stored once that tab lets go, with no copy", { stored: await stored(d), said: await unsaved(), files: [files, await count()] });
          else {
            await settled();
            const copy = await ev(`${W}.list("/").then(async (l) => { for (const x of l) if (/your changes, not saved there/.test(x.path)) { const c = (await ${W}.read(x.path)).content; if (JSON.stringify(c.cells).includes("x = 0 + 43") && x.path.includes(${J(await name(d))})) return true; } return false; })`);
            say(copy && !(await unsaved()), "…and left before that: kept as a copy", { copy, said: await unsaved() });
          }
        }
        // 4h. the notebook opened again, its takeover held before it leaves the page, and another open failing
        {
          const d = await create(), e = await create();
          await open(d);
          await ev(`(() => { const T = ${S}.shareTest; let n = 0; window.__held = false; T.beforeLeave = () => (++n === 2 ? (T.beforeLeave = null, window.__held = true, new Promise((r) => { window.__go = r; })) : undefined); })()`);
          await ev(`${S}.open(${J(d)}).then(() => 1, () => 0)`);
          const held = await until("window.__held", 4000);
          await ev(`(${S}.shareTest.beforeLeave = null, 1)`);
          await failing(e, 1);
          await until(`${NB}.store?.id === ${J(d)} && ${editable}`);
          await ev("window.__go?.()");
          await sleep(500);
          say(held && (await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await ev(`${NB}.store.writer && !${NB}.store.released`)) && (await type(" + 19")) && (await has(() => stored(d), "+ 19")), "a takeover that an open which failed overtook: the notebook shown again takes typing, and keeps it", { held, stored: await stored(d), said: await ev(`document.querySelector("#saved").textContent`) });
        }
        // 4e. the notebook opened again: read-only until the store left lets go, then loaded again as the writer: that fails
        const d = await create();
        await open(d);
        await ev(`(() => { const P = Object.getPrototypeOf(${NB}.store), own = Object.hasOwn(P, "load"), load = P.load; let n = 0; window.__loads = () => n; P.load = async function (...x) { if (++n === 2) { if (own) P.load = load; else delete P.load; throw new Error("the test's failed read"); } return load.apply(this, x); }; })()`);
        await ev(`${S}.open(${J(d)}).then(() => 1, () => 0)`);
        const failed = await until("window.__loads() === 2");
        await sleep(400);
        const buttons = () => ev(`[...document.querySelectorAll("#writerbar button")].map((b) => b.textContent)`);
        say(failed && (await locked()) && (await failBar()) && J(await buttons()) === J(["Try again", "Keep it as a new notebook"]), "the notebook opened again, and its load as the writer failing: read-only, said, with both buttons", { failed, bar: await bar(), buttons: await buttons() });
        await press("Try again");
        say((await until(`${NB}.store?.id === ${J(d)} && ${editable}`)) && (await type(" + 13")) && (await has(() => stored(d), "+ 13")), "…tried again: it takes typing, and keeps it", { bar: await bar(), stored: await stored(d) });
        // (a takeover overtaken: held before it leaves the page, another notebook opened)
        const f = await create();
        await ev(`(() => { const T = ${S}.shareTest; let n = 0; window.__held = false; T.beforeLeave = () => (++n === 2 ? (T.beforeLeave = null, window.__held = true, new Promise((r) => { window.__go = r; })) : undefined); })()`);
        await ev(`${S}.open(${J(d)}).then(() => 1, () => 0)`);
        const heldIt = await until("window.__held", 4000);
        await ev(`(${S}.shareTest.beforeLeave = null, 1)`);
        await ev(`${S}.open(${J(f)}).then(() => 1)`);
        await ev("window.__go?.()");
        await sleep(400);
        say(heldIt && (await ev(`${NB}.store?.id === ${J(f)} && ${editable}`)) && !(await bar()) && (await type(" + 14")) && (await has(() => stored(f), "+ 14")), "a notebook opened while the one before is about to take over writing: it stays, editable, with nothing said", { heldIt, bar: await bar(), f: await ev(`${NB}.store?.id === ${J(f)}`) });
      }
    }
    if (!on) {
      // (an open asked for before the journal is on, held before it leaves the page, and shown after)
      const a = await create(), b = await create();
      await open(a);
      await ev(`(() => { const T = ${S}.shareTest; window.__held = false; T.beforeLeave = () => (T.beforeLeave = null, window.__held = true, new Promise((r) => { window.__go = r; })); })()`);
      const opening = ev(`${S}.open(${J(b)}).then(() => 1, () => 0)`);
      await until("window.__held");
      await journalOn();
      const out = await ev(`${S}.trashTest.nav.reopen()`);
      await ev("window.__go()");
      await opening;
      say(out === true && (await until(`${NB}.store?.id === ${J(b)} && ${editable}`)) && (await type(" + 15")) && (await has(() => stored(b), "+ 15")), "a notebook asked for before the journal is on, shown after: it takes typing, and keeps it", { out, journaled: await ev(`!!${NB}.store?.journaled`), said: await ev(`document.querySelector("#saved").textContent`) });
    }
  }
  {
    // 4b. a save refused once its notebook was left
    const a = await create(), b = await create();
    await open(a);
    await ev(`(() => { window.__said = []; ${NB}.on("saved", (t) => window.__said.push(String(t))); const s = ${NB}.store; s.save = async () => { await new Promise((r) => { window.__say = r; }); return "not saved: the test's refusal"; }; })()`);
    const took = await type(" + 8");
    await ev(`${S}.open(${J(b)}).then(() => 1)`);
    await ev("window.__say()");
    check(took && (await until(`window.__said.some((t) => /^not saved: .*a notebook you left: the test's refusal/.test(t))`)), "typed, another notebook opened, and the save refused: said, naming the notebook left", await ev("window.__said"));
    // (held in this page only: leaving it asks. The key is a person's: the browser asks only on a page that was used)
    leave = false;
    dialogs.length = 0;
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 2, y: 2, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 2, y: 2, button: "left", clickCount: 1 });
    await send("Page.navigate", { url: "about:blank" });
    await sleep(300);
    check(J(dialogs) === J(["beforeunload"]) && (await ev(`!!${S}`)), "…closing the page then asks first", dialogs);
    // (and still held here: sent again by the next saved(), refused again, kept as a copy)
    await ev("window.__say = null");
    const kept = ev(`${NB}.saved().then(() => 1, () => 0)`);
    await until("!!window.__say");
    await ev("window.__say()");
    await kept;
    // (a case above leaves a copy of its own)
    const copies = async () => (await Promise.all((await ev(`${W}.list("/").then((l) => l.filter((e) => /your changes, not saved there/.test(e.path)).map((e) => e.ref))`)).map(stored))).join("\n");
    check(await has(copies, "x = 0 + 8"), "…and kept as a copy by the next saved()", await copies());
    dialogs.length = 0;
    leave = true;
    check((await go()) && !dialogs.length, "…and closing the page asks no more", dialogs);
  }
  {
    // 4f. refused as the next notebook is shown: what the status line shows, frame by frame
    const a = await create(), b = await create();
    await open(a);
    await ev(`(() => { const s = ${NB}.store; const save = s.save; s.save = async () => { s.save = save; await new Promise((r) => { window.__say = r; }); return "not saved: the test's refusal"; }; })()`);
    await type(" + 18");
    await hold();
    const opening = ev(`${S}.open(${J(b)}).then(() => 1)`);
    await reached();
    await ev(`(() => { const el = document.querySelector("#unsaved") ?? document.querySelector("#saved"); window.__lines = []; const f = () => { const t = el.textContent; if (t !== window.__lines.at(-1)) window.__lines.push(t); requestAnimationFrame(f); }; requestAnimationFrame(f); window.__free(); window.__say(); })()`);
    await opening;
    await sleep(500);
    const says = `/not saved: .*a notebook you left: the test's refusal/.test(document.querySelector("#unsaved")?.textContent) && document.querySelector("#unsaved").offsetHeight > 0`;
    const still = await ev(says);
    await type(" + 1");
    await has(() => stored(b), "+ 1");
    await sleep(300);
    check(still && (await ev(says)), "a save refused as the next notebook is shown: the page says so, and goes on while that one is typed in and saved", await ev("window.__lines"));
    await ev(`${NB}.saved().then(() => 1, () => 0)`);
    check(!(await ev(says)) && (await ev(`${NB}.leftOutstanding === 0`)), "…until what was refused is saved or kept", await ev(`document.querySelector("#unsaved")?.textContent ?? ""`));
  }
  const nav = `${S}.trashTest.nav`;
  {
    // 5. the switch's reopen, and an open
    const a = await create(), b = await create();
    await open(a);
    await hold();
    const re = ev(`${nav}.reopen()`);
    await reached();
    await ev(`${S}.open(${J(b)}).then(() => 1)`);
    await free();
    const out = await re;
    check(out === true && (await until(`${NB}.store?.id === ${J(b)} && ${editable}`)) && (await type(" + 7")) && (await has(() => stored(b), "+ 7")), "the switch's reopen overtaken by an open: it succeeds, the notebook opened shown and editable", { out, store: await ev(`${NB}.store?.id === ${J(b)}`) });
  }
  {
    const a = await create(), b = await create();
    await open(a);
    await hold();
    const opening = ev(`${S}.open(${J(b)}).then(() => "opened", (e) => String(e?.message ?? e))`);
    await reached();
    const re = ev(`${nav}.reopen()`);
    await sleep(300);
    await free();
    const got = [await opening, await re];
    check(J(got) === J(["opened", true]) && (await until(`${NB}.store?.id === ${J(b)} && ${editable}`)), "an open met by the switch's reopen: both succeed, the notebook opened shown and editable", got);
  }
  {
    // (an open met by the switch's reopen, then overtaken, its own read never ending)
    const a = await create(), b = await create(), c = await create();
    await open(a);
    await hold();
    const slow = ev(`${S}.open(${J(b)}).then(() => 1, () => 0)`);
    await reached();
    const re = ev(`Promise.race([${nav}.reopen(), new Promise((r) => { setTimeout(() => r("waited"), 5000); })])`);
    await sleep(200);
    await ev(`${S}.open(${J(c)}).then(() => 1)`);
    const out = await re;
    await free();
    await slow;
    check(out === true && (await until(`${NB}.store?.id === ${J(c)} && ${editable}`)), "the switch's reopen doesn't wait for an open that was overtaken", out);
  }
  for (const end of ["never ends", "fails"]) {
    // (the switch's own read, overtaken)
    const a = await create(), b = await create();
    await open(a);
    await hold();
    const re = ev(`Promise.race([${nav}.reopen(), new Promise((r) => { setTimeout(() => r("waited"), 5000); })])`);
    await reached();
    await ev(`${S}.open(${J(b)}).then(() => 1)`);
    if (end === "fails") await ev(`window.__free(Promise.reject(new Error("the test's failed read")))`);
    const out = await re;
    check(out === true && (await until(`${NB}.store?.id === ${J(b)} && ${editable}`)) && (await type(" + 16")) && (await has(() => stored(b), "+ 16")) && !(await ev(`document.querySelector("#writerbar").textContent`)), `the switch's own read, overtaken by an open, ${end}: the switch ends, the notebook opened editable`, { out, bar: await ev(`document.querySelector("#writerbar").textContent`) });
    if (end !== "fails") await free();
  }
  {
    // (the switch's reopen: the page isn't left, so its cells are the same ones and typed in all the while)
    const a = await create(), b = await create();
    await open(a);
    await ev(`(() => { const T = ${S}.shareTest; window.__left = false; T.beforeLeave = () => { window.__left = true; }; window.__cell = document.querySelector("#cells .cell"); })()`);
    await hold();
    const re = ev(`${nav}.reopen()`);
    const held = await reached(), took = (await ev(editable)) && (await type(" + 17"));
    await free();
    const out = await re, left = await ev("window.__left"), same = await ev(`window.__cell === document.querySelector("#cells .cell")`);
    await ev(`(${S}.shareTest.beforeLeave = null, 1)`);
    check(held && took && out === true && !left && same && (await ev(`${NB}.store?.id === ${J(a)} && ${editable}`)) && (await has(() => stored(a), "x = 0 + 17")), "the switch's reopen: the notebook shown stays, typed in meanwhile, and that is stored", { held, took, out, left, same, stored: await stored(a) });
    check((await open(b)) && (await type(" + 18")) && (await has(() => stored(b), "x = 0 + 18")), "…and another opened after it takes typing, and keeps it", await stored(b));
  }
  {
    // 6. the switch holds the notebook, and another is opened meanwhile
    const a = await create(), b = await create();
    await open(a);
    const said = () => ev(`document.querySelector("#saved").textContent`), WHY = "Sync is being turned on";
    await ev(`(async () => { window.__own = await ${nav}.own?.(); })()`);
    // (the title typed in as a person does; the language, the settings and the figures' choice as their controls allow)
    const meta = async () => {
      await ev(`(() => { const t = document.querySelector("#nbname"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
      await send("Input.insertText", { text: "TITLE" });
      await ev(`document.querySelector('[data-figures="png"]').onclick()`);
      return ev(`({ title: document.querySelector("#nbname").value.includes("TITLE"), name: String(${NB}.meta.name).includes("TITLE"), figures: ${NB}.figures() === "png", mode: !document.querySelector("#mode").disabled, repro: !document.querySelector("#ttrepro").disabled, cell: !document.querySelector("#addmd").disabled })`);
    };
    const none = J({ title: false, name: false, figures: false, mode: false, repro: false, cell: false }), all = none.replaceAll("false", "true");
    const before = await meta(), typedBefore = await type(" + 18"), why = [await said()];
    await ev(`${S}.open(${J(b)}).then(() => 1)`);
    const locked = !(await ev(editable)), took = await type(" + 19"), during = await meta();
    why.push(await said());
    await ev("window.__own?.()");
    const freed = await ev(editable), then = await said();
    check(locked && !typedBefore && !took && freed && !(await stored(b)).includes("19"), "opened while the switch holds the notebook: it can't be changed until that lets go, nor the one shown before it", { locked, typedBefore, took, freed });
    check(why.every((w) => w.startsWith(WHY)) && !then.startsWith(WHY), "…and the page says why, for as long", { why, then });
    const typed = (await type(" + 20")) && (await has(() => stored(b), "x = 0 + 20")), after = await meta();
    check(J(before) === none && J(during) === none && J(after) === all, "…its title, its language and its settings too, the one shown before it as well, and all of them work then", { before, during, after });
    // (a switch that hangs: let go after 10 s, and said)
    await ev(`(async () => { window.__own = await ${nav}.own?.(); })()`);
    const shut = !(await ev(editable)), slow = (await until(editable, 15000)) && (await said()), on = await type(" + 21");
    await ev("window.__own?.()");
    check(shut && String(slow).startsWith("Turning sync on takes longer") && on && (await ev(editable)) && (await has(() => stored(b), "+ 21")), "…and a switch that hangs lets go of it, and says so", { shut, slow, on });
    check(typed && (await ev(`${NB}.saved().then(() => String(${NB}.meta.name).includes("TITLE"))`)), "…and what is typed is kept", await stored(b));
  }
  check(!errors.length, "no page error", errors);
} catch (e) {
  check(false, "the test ran: " + (e?.stack ?? e));
}
try { ws.close(); } catch {}
await close();
console.log(fails.length ? `FAIL ${fails.length} of ${checks} checks:\n  ${fails.join("\n  ")}` : `ok: typed while a notebook opens, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
