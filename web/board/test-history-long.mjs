// ci: web-browser/board-c order=51
// A whiteboard of 760 versions in this browser (web/board/mount.ts, web/notebook/patch-history.js): the page reads the last
// ones, and the earlier ones as TimeTravel's slider is moved there, which stays where it was put.  Serve web/dist first
// (python3 web/serve.py 8765), then
//   node web/board/test-history-long.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-history-long-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let count = 0, failed = 0;
const ok = (c, what, detail) => { count++; if (!c) failed++; console.log((c ? "ok   " : "FAIL ") + what + (c ? "" : "  " + JSON.stringify(detail)?.slice(0, 600))); };

/** On the page: this board's history made `to` versions long, as an editor of another tab makes them. */
const grow = async (to) => {
  const h = await import("/sagebrush-history.js"), codec = h.createImmerDbCodec({ primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] }), envs = [];
  const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-board-history"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const rows = await new Promise((ok, no) => { const r = db.transaction("history").objectStore("history").getAll(); r.onsuccess = () => ok(r.result.filter((x) => x.env && x.nb.startsWith("board:local:"))); r.onerror = () => no(r.error); });
  const p = await new h.PatchHistory({ loadInitial: async () => ({ patches: rows.map((x) => x.env), hasMore: false }), append: (e) => { envs.push(JSON.parse(JSON.stringify(e))); }, subscribe: () => () => {} }, codec).init();
  for (let i = rows.length; i < to; i++) p.commit(p.committed().set({ type: "doc", page: "", id: "", title: `mark ${i}.` }));
  await new Promise((ok, no) => { const tx = db.transaction("history", "readwrite"); for (const env of envs) tx.objectStore("history").put({ nb: rows[0].nb, time: env.time, env }); tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
  db.close();
  return rows.length;
};
/** …what of its versions is read from the database, from now on. */
const counted = `(() => { const g = IDBObjectStore.prototype.getAll; window.__read = 0; IDBObjectStore.prototype.getAll = function (...a) { const q = g.apply(this, a); q.addEventListener("success", () => { window.__read += q.result.filter((x) => x?.env).length; }); return q; }; })()`;

try {
  const port = await devtoolsPort(profile);
  let target;
  for (let i = 0; i < 300 && !target; i++) { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json().catch(() => [])).find((t) => t.type === "page"); if (!target) await sleep(100); }
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const held = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Fetch.requestPaused") held.push(m.params.requestId); waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => no(new Error(`${method}: no answer within 60 s`)), 60_000); waiting.set(id, (r) => { clearTimeout(t); ok(r); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  const until = async (expr, ms = 20_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const at = (k) => `document.querySelector('[data-sbb="${k}"]')`, says = `${at("ttwhen")}.textContent`;
  const go = async (search) => { await send("Page.navigate", { url: `${base}board/${search}` }); await until("window.sagebrush?.board?.snapshot?.().doc != null", 60_000); };
  const travel = async () => { await ev(`(${at("timetravel")}.click(), true)`); await until(`!${at("tt")}.hidden && /^Version/.test(${says})`); };
  const moved = (i) => ev(`(${at("ttslider")}.value = "${i}", ${at("ttslider")}.dispatchEvent(new Event("input")), true)`);
  const bar = () => ev(`[${says}.split(" · ")[0], ${at("ttslider")}.value, ${at("ttslider")}.max]`), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: counted });

  await go("?new=python");
  await ev(`window.sagebrush.board.edit((d) => { d.title = "first"; d.nodes = [{ id: "n", title: "kept" }]; }).then(() => 1)`);
  await until(`window.sagebrush.board.versions().then((l) => l.length > 0)`);
  await sleep(300);
  const search = await ev("location.search"), had = await ev(`(${grow})(700)`);
  // (opened with all of them once: what the file has is one more version, and a snapshot is kept; then more are made)
  await go(search); await travel();
  ok(had > 0 && same(await bar(), ["Version 701 of 701", "700", "700"]), "700 versions: TimeTravel is at the newest", [had, await bar()]);
  await sleep(500);
  await ev(`(${grow})(760)`);
  await go(search); await travel();
  const read = await ev("window.__read"), top = await bar();
  ok(same(top, ["Version 761 of 761", "760", "760"]) && read < 200, "…opened again, 60 later: how many there are is known, and not all of them were read", [top, read]);
  await moved(10);
  ok(await until(`/^Version 11 of 761/.test(${says})`) && same(await bar(), ["Version 11 of 761", "10", "760"]) && (await ev("document.title + document.body.innerText")).includes("mark 10."), "the slider moved to the eleventh: it's read, and shown, and the slider stays there", [await bar(), await ev("document.title")]);
  await moved(11);
  ok(await until(`/^Version 12 of 761/.test(${says})`), "…and the next from there", await bar());
  await moved(760);
  ok(await until(`/^Version 761 of 761/.test(${says})`), "…and back at the newest", await bar());
  // (moved as what shows other browsers' versions is still loaded, before the next frame)
  await go(search);
  await ev(`(async () => { const f = window.requestAnimationFrame; window.requestAnimationFrame = (g) => setTimeout(() => g(performance.now()), 1500);
    const o = new MutationObserver(() => { if (!/^Version/.test(${says})) return; o.disconnect(); ${at("ttslider")}.value = "755"; ${at("ttslider")}.dispatchEvent(new Event("input")); }); o.observe(${at("ttwhen")}, { childList: true, characterData: true, subtree: true });
    ${at("timetravel")}.click(); await new Promise((r) => setTimeout(r, 2500)); window.requestAnimationFrame = f; return true; })()`);
  ok(await until(`/^Version 756 of 761/.test(${says})`, 3000), "moved as the page is still loading what shows other browsers': that version is shown", await bar());
  // (dragged on while the first step is read)
  await go(search); await travel();
  await ev(`(${at("ttslider")}.value = "690", ${at("ttslider")}.dispatchEvent(new Event("input")), ${at("ttslider")}.value = "3", ${at("ttslider")}.dispatchEvent(new Event("input")), true)`);
  ok(await until(`/^Version 4 of 761/.test(${says})`), "dragged on to the fourth while a step is read: it's shown", await bar());
  ok(same(await ev(`(async () => { const b = window.sagebrush.board, l = await b.versions(); return [l.length, (await b.version(20)).title]; })()`), [761, "mark 20."]), "an agent that asks for the versions is told of all", null);
  // Closing in the same frame as a move: the queued draw must leave the live board alone.
  const live = () => ev(`[${at("tt")}.hidden, document.title.startsWith("first"), sagebrush.board.snapshot().doc.title, ${at("tour")}.hidden]`);
  const frame = () => ev("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
  await ev(`(${at("ttslider")}.value = "20", ${at("ttslider")}.dispatchEvent(new Event("input")), ${at("ttclose")}.click(), true)`);
  await frame();
  ok(same(await live(), [true, true, "first", true]), "closed before the next frame: the live board stays on screen", await live());
  // With just this browser's versions, an earlier read can fail after the bar was closed.
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["*sagebrush-tt.js*"] });
  await go(search); await travel();
  await moved(753); await until(`/^Version 754 of/.test(${says})`);
  const hold = async (key) => {
    const { PatchHistory } = await import("/sagebrush-history.js"), back = PatchHistory.prototype.back;
    PatchHistory.prototype.back = function (n) {
      if (n >= this.earlier()) return back.call(this, n);
      PatchHistory.prototype.back = back;
      return new Promise((resolve, reject) => { window[key] = { refuse: () => reject(new Error("read refused")), finish: () => resolve(back.call(this, n)) }; });
    };
  };
  const readEarlier = async (key) => {
    await ev(`(${hold})("${key}")`); await moved(11);
    return until(`window.${key} && /^Loading/.test(${says})`);
  };
  const reading = await readEarlier("closedRead") && await ev('document.title.startsWith("mark 753.")');
  await ev(`(${at("ttclose")}.click(), closedRead.refuse(), true)`); await frame();
  ok(reading && same(await live(), [true, true, "first", true]), "an earlier read failed after closing: the live board stays on screen without an error", await live());
  // The same slider position, but a fresh read after reopening.
  await travel(); await readEarlier("oldRead"); await ev(`${at("ttclose")}.click()`);
  await travel(); await readEarlier("newRead");
  await ev("(oldRead.refuse(), true)"); await frame();
  const pending = await ev(`/^Loading/.test(${says}) && ${at("ttrevert")}.disabled`);
  await ev("(newRead.finish(), true)");
  ok(pending && await until(`/^Version 12 of 761/.test(${says})`), "a previous failure cannot cancel the new read after reopening", await bar());
  await send("Network.setBlockedURLs", { urls: [] });
  // (edited while the list is made anew for a version of another tab that slept: before any reload the edit is in it)
  await go(search); await travel();
  const late = async () => {
    const h = await import("/sagebrush-history.js"), codec = h.createImmerDbCodec({ primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] });
    const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-board-history"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rows = await new Promise((ok, no) => { const r = db.transaction("history").objectStore("history").getAll(); r.onsuccess = () => ok(r.result.filter((x) => x.env && x.nb.startsWith("board:local:"))); r.onerror = () => no(r.error); });
    const tab = await new h.PatchHistory({ loadInitial: async () => ({ patches: rows.slice(0, 5).map((x) => x.env), hasMore: false }), append: () => true, subscribe: () => () => {} }, codec).init();
    const env = JSON.parse(JSON.stringify(tab.commit(tab.committed().set({ type: "doc", page: "", id: "", title: "yesterday" })))), id = rows[0].nb, rebuild = h.PatchHistory.prototype.rebuild;
    h.PatchHistory.prototype.rebuild = function (...x) {
      if (!window.active) { window.active = this; const f = this.store.loadFrom.bind(this.store); this.store.loadFrom = async (...y) => { const got = await f(...y); await new Promise((ok) => { window.release = ok; }); this.store.loadFrom = f; return got; }; }
      return rebuild.apply(this, x);
    };
    await new Promise((ok, no) => { const tx = db.transaction("history", "readwrite"); tx.objectStore("history").put({ nb: id, time: env.time, env }); tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
    new BroadcastChannel("sagebrush-history").postMessage({ from: "yesterday", id, env });
    db.close();
    return rows.length;
  };
  const rows = await ev(`(${late})()`), again = await until("!!window.release");
  await ev(`window.sagebrush.board.edit((d) => { d.title = "my latest edit"; }).then(() => 1)`);
  await until("active.versions().length + active.earlier() > 761"); await ev("active.store.appending.then(() => 1)");
  await ev("(release(), Promise.resolve(active.rebuilding).then(() => 1))"); await sleep(400);
  const said = await ev(`(async () => { const b = window.sagebrush.board, l = await b.versions(); return [l.length, (await b.version(l.length - 2)).title, (await b.version(l.length - 1)).title]; })()`);
  // The edit closed the panel. Reopen it before moving the slider.
  const closed = await ev(`${at("tt")}.hidden && document.title.startsWith("my latest edit")`);
  await travel(); await moved(760); await until(`${at("ttslider")}.max === "762"`, 5000); await moved(762);
  const shown = [await until(`/^Version 763 of 763/.test(${says})`, 5000), await bar()], title = await ev("document.title");
  await ev(`(${at("ttclose")}.click(), true)`); await travel(); shown.push(await bar());
  await go(search);
  const fresh = await ev(`window.sagebrush.board.versions().then((l) => l.length)`);
  ok(rows === 761 && again && closed && same(said, [763, "yesterday", "my latest edit"]) && shown[0] && same(shown[2], ["Version 763 of 763", "762", "762"]) && title.startsWith("my latest edit") && fresh === 763, "edited while the list is made anew for a late version: TimeTravel ends with the edit, before any reload", [rows, again, closed, said, shown, title, fresh]);
  // Every version forgotten in another tab, which makes the one looked at here again, and 360 more after it.
  const again360 = async () => {
    const h = await import("/sagebrush-history.js"), codec = h.createImmerDbCodec({ primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] }), envs = [];
    const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-board-history"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rows = await new Promise((ok, no) => { const r = db.transaction("history").objectStore("history").getAll(); r.onsuccess = () => ok(r.result.filter((x) => x.env && x.nb.startsWith("board:local:"))); r.onerror = () => no(r.error); }), nb = rows[0].nb;
    const of = (patches, append) => new h.PatchHistory({ loadInitial: async () => ({ patches, hasMore: false }), append, subscribe: () => () => {} }, codec).init();
    const old = await of(rows.map((x) => x.env), () => true), was = old.valueAt(old.versions()[11].time), p = await of([], (e) => { envs.push(JSON.parse(JSON.stringify(e))); });
    p.commit(p.committed().set({ type: "doc", page: "", id: "", title: "cleared" })); p.commit(was);
    for (let i = 0; i < 360; i++) p.commit(p.committed().set({ type: "doc", page: "", id: "", title: `later ${i}.` }));
    await new Promise((ok, no) => { const tx = db.transaction("history", "readwrite"), st = tx.objectStore("history"); st.delete(IDBKeyRange.bound([nb, ""], [nb, "\uffff"])); for (const env of envs) st.put({ nb, time: env.time, env }); tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
    db.close();
    new BroadcastChannel("sagebrush-history").postMessage({ from: "another tab", id: nb, clear: true });
    return true;
  };
  await travel(); await moved(11); await until(`/^Version 12 of/.test(${says}) && document.title.startsWith("mark 11.")`);
  await ev(`(${again360})()`);
  ok(await until(`/ of 362/.test(${says}) && /^Version/.test(${says})`, 10_000) && same(await bar(), ["Version 2 of 362", "1", "361"]) && (await ev("document.title")).startsWith("mark 11."), "the one looked at was made again in another tab, 360 before the last: it's found there, and shown", [await bar(), await ev("document.title")]);
  await ev(`(${at("ttclose")}.click(), true)`);

  // ---- a board of three versions, the first with math, which hasn't been fetched yet
  await go("?new=python");
  const note = (t) => ev(`window.sagebrush.board.edit((d) => { d.nodes = [{ id: "n", text: ${JSON.stringify(t)} }]; }).then(() => 1)`), body = "document.body.innerText";
  // (each a version of its own before the next is written, and all of them stored before the page is left, however slow it is)
  const stored = `new Promise((ok) => { const r = indexedDB.open("sagebrush-board-history"); r.onsuccess = () => { const a = r.result.transaction("history").objectStore("history").getAll(); a.onsuccess = () => { r.result.close(); ok(a.result.filter((x) => x.env && x.nb === "board:" + new URLSearchParams(location.search).get("doc")).length); }; }; })`;
  const texts = `(async () => { const b = window.sagebrush.board, l = await b.versions(), out = []; for (let i = 0; i < l.length; i++) out.push((await b.version(i)).nodes?.[0]?.text ?? ""); return out; })()`;
  for (const t of ["Math $x$", "Plain", "Current"]) { await note(t); await until(`${texts}.then((l) => l.at(-1) === ${JSON.stringify(t)})`); }
  const three = await ev("location.search"), has = await ev(texts), total = has.length;
  await until(`${stored}.then((n) => n >= ${total})`);
  ok(same(has.slice(-3), ["Math $x$", "Plain", "Current"]), "three edits, each a version", has);
  // (fetched again, whatever the browser has of it by now)
  await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true }); await send("Network.setBypassServiceWorker", { bypass: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-math*" }] });
  await go(three); await travel(); await moved(total - 3);
  await until(`/^Version ${total - 2} of/.test(${says})`); for (let i = 0; i < 100 && !held.length; i++) await sleep(50);
  const early = await ev(`${at("ttrevert")}.disabled`);
  ok(held.length === 1 && early, "a version that waits for its math: Revert is off till it's drawn", [held.length, early]);
  await moved(total - 2); await until(`/^Version ${total - 1} of/.test(${says}) && /Plain/.test(${body})`, 5000);
  for (const requestId of held.splice(0)) await send("Fetch.continueRequest", { requestId });
  await sleep(1000);
  const plain = [await ev(says), await ev(`/Plain/.test(${body})`), await ev(`${at("ttrevert")}.disabled`)];
  await send("Fetch.disable");
  ok(plain[0].startsWith(`Version ${total - 1} of`) && plain[1] && !plain[2], "…another chosen meanwhile: that one stays on the screen when the first one's math comes", plain);

  // ---- the same board in another page, which writes while this one looks at an old version
  const other = (await send("Target.createTarget", { url: `${base}board/${three}` })).targetId, sessionId = (await send("Target.attachToTarget", { targetId: other, flatten: true })).sessionId;
  const there = async (expression) => { const id = ++n, r = await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("no answer from the other page")), 30_000); waiting.set(id, (x) => { clearTimeout(t); ok(x); }); ws.send(JSON.stringify({ id, sessionId, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  for (let i = 0; i < 300 && !(await there("window.sagebrush?.board?.snapshot?.().doc != null").catch(() => false)); i++) await sleep(100);
  await there(`window.sagebrush.board.edit((d) => { d.nodes.push({ id: "new", text: "From the other page" }); }).then(() => 1)`);
  const came = await until(`window.sagebrush.board.snapshot().doc.nodes.length === 2`, 15_000), stays = [await ev(`!${at("tt")}.hidden`), await ev(says), await ev(`/Plain/.test(${body}) && !/From the other/.test(${body})`)];
  ok(came && stays[0] && stays[1].startsWith(`Version ${total - 1} of`) && stays[2], "a change from another page while an old version is looked at: that version stays, under its number", [came, stays]);
  // (a page behind another draws nothing)
  await send("Target.closeTarget", { targetId: other }); await send("Page.bringToFront");
  await ev(`(${at("ttclose")}.click(), true)`);
  ok(await until(`/Current/.test(${body}) && /From the other page/.test(${body})`, 10_000), "…and closed, the board is as that page left it", await ev(body));
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { chrome.kill("SIGKILL"); await sleep(200); rmSync(profile, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${count} FAILED` : `${count}/${count} checks passed`);
process.exit(failed ? 1 : 0);
