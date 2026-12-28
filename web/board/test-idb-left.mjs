// ci: web-runner order=575 runner=bun chrome
// A page left while an open of its is unanswered (#23531): Chrome keeps such a page in its back/forward cache, frozen,
// its open queued or its upgrade unfinished, and the next page's open of the same name waits behind it, for seconds or
// for good.  With knocking() (web/board/idb-open.ts) the waiting page has Chrome drop the left one.  Real pages, databases
// and Back here, with the workspace's own schema (web/workspace/db.ts) and the notebooks' (web/notebook/stores.js); an
// upgrade is held unfinished by asking its transaction for one request after another.  The control is the same module with
// no messages sent: the next page must wait there, in one of five tries.
//   CHROME=google-chrome bun web/board/test-idb-left.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserCall, socketOpen, TestTimeout } from "../test-deadline.mjs";
import { devtoolsPort, launchChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0, at = "building the pages";
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + (JSON.stringify(a) === JSON.stringify(b) ? "" : `: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`));

// (a page that must still be in the cache; one Chrome dropped with its whole cache says nothing of the page: told, not failed)
const kept = (back, t, what) => {
  if (!back && emptied(t.why())) return void console.log(`skip ${what}: Chrome emptied its cache`);
  ok(back, what + (back ? "" : `: ${t.why()}`));
  return back;
};

const src = mkdtempSync(join(tmpdir(), "sb-idb-left-"));
const SENT = 'channel.postMessage(0)', text = readFileSync(join(here, "idb-open.ts"), "utf8");
if (text.split(SENT).length !== 2) throw new Error("the control's patch of idb-open.ts doesn't apply exactly once");
writeFileSync(join(src, "old-open.ts"), text.replace(SENT, "0"));
writeFileSync(join(src, "page.ts"), `
import { openWorkspaceDb } from ${JSON.stringify(join(here, "../workspace/db"))};
import { openDb } from ${JSON.stringify(join(here, "../notebook/stores"))};
import { openIdb } from ${JSON.stringify(join(here, "../workspace/agent-chat/thread-store"))};
Object.assign(window, { openWorkspaceDb, openNotebooks: openDb, openIdb });
`);
const bundle = async (old) => {
  const b = await Bun.build({ entrypoints: [join(src, "page.ts")], target: "browser", format: "esm", plugins: old ? [{ name: "old", setup: (p) => p.onResolve({ filter: /board\/idb-open$/ }, () => ({ path: join(src, "old-open.ts") })) }] : [] });
  if (!b.success) throw new Error(b.logs.join("\n"));
  return b.outputs[0].text();
};
const JS = { "/new.js": await bundle(false), "/old.js": await bundle(true) };
// (why Chrome loads a page anew on Back: a message on a channel it holds; or its whole cache emptied, as it does on a busy
//  machine, whatever the pages do)
const MESSAGE = "BroadcastChannelOnMessage", emptied = (why) => why.split(",").some((x) => x === "CacheFlushed" || x.startsWith("CacheLimit"));
// (an open behind a left page is given up after WAIT ms: without a message it waits all of that (the control), unless Chrome
//  empties its whole cache; with one some 100 ms, over a second now and then on a busy runner.  SOON is what the Agents page's
//  chats give their open, workspace/agent-chat/thread-store.ts)
const WAIT = 9000, SOON = 4000;
// (`run` once, or again, up to three times, while the left page went with Chrome's whole cache, or, before any message, for
//  an event of its database that came to it frozen: neither says anything of the message)
const ITSELF = "IgnoreEventAndEvict";
const conclusive = async (what, run) => {
  for (let i = 0; ; i++) {
    const r = await run(i);
    const itself = r.why.includes(ITSELF) && r.said === 0;
    if (i === 2 || r.why.includes(MESSAGE) || !(emptied(r.why) || itself)) return r;
    console.log(`again ${what}: Chrome ${itself ? "dropped the page by itself" : "emptied its cache"}`);
  }
};
// (let go by the message; or, with the cache emptied each time, one was sent at least)
const letGo = (r, what) => ok(r.why.includes(MESSAGE) || (emptied(r.why) && r.said >= 1), `${what} (${r.why || "not dropped"}, ${r.said} sent)`);
// (before the module: every open counted, but not the channel on which tabs say that hosts are forgotten, and the messages sent when its first event came, before any other listener of it;
//  with window.hold, an upgrade kept unfinished until window.halted)
const EARLY = readFileSync(join(here, "../agents/chats-early.js"), "utf8");
const PAGE = (js, early) => `<!doctype html><meta charset="utf-8"><title>left</title><script>
window.opens = 0; window.shown = 0; window.held = 0; window.closings = 0; window.channels = 0; window.said = 0;
addEventListener("pageshow", (e) => { if (e.persisted) shown++; });
const open = IDBFactory.prototype.open;
IDBFactory.prototype.open = function (...a) {
  const r = open.apply(this, a);
  opens++;
  for (const type of ["blocked", "upgradeneeded"]) r.addEventListener(type, () => (window.saidThen = said));
  if (window.hold) queueMicrotask(() => r.addEventListener("upgradeneeded", () => {
    held++;
    const s = r.transaction.objectStore(r.result.objectStoreNames[0]), spin = () => { if (!window.halted) s.count().onsuccess = spin; };
    spin();
  }));
  return r;
};
const Channel = window.BroadcastChannel;
window.BroadcastChannel = class extends Channel { constructor(n) { super(n); this.open1 = n !== "sagebrush-hosts-forget"; if (this.open1) channels++; } close() { super.close(); if (this.open1) channels--; } postMessage(m) { if (this.open1) said++; super.postMessage(m); } };
const all = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const start = (p) => { window.db = null; window.failed = null; p.then((d) => (window.db = d ?? "none"), (e) => (window.failed = String(e))); return true; };
const seen = async (p) => { const t = performance.now(), d = await Promise.race([p, new Promise((r) => setTimeout(() => r(null), ${WAIT}))]); return { ms: performance.now() - t, db: d }; };
const schema = (d) => d && [d.version, [...d.objectStoreNames]];
</script>${early ? `<script>${EARLY}</script>` : ""}<script type="module" src="${js}"></script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  return JS[p] ? new Response(JS[p], { headers: { "content-type": "text/javascript" } }) : new Response(PAGE(p.startsWith("/old") ? "/old.js" : "/new.js", p === "/early"), { headers: { "content-type": "text/html" } });
} });

const c = launchChrome("sb-idb-left-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "about:blank"]);
setTimeout(() => { console.log(`FAIL the test did not end within 120 s; it was at: ${at}`); process.exit(1); }, 120_000).unref();
try {
  const port = await devtoolsPort(c.profile);
  const tab = async () => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl);
    await socketOpen(ws);
    let n = 0, why = "";
    const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Page.backForwardCacheNotUsed") why = (m.params.notRestoredExplanations ?? []).map((x) => x.reason).join(); waiting.get(m.id)?.(m.result ?? m); waiting.delete(m.id); };
    const send = (method, params = {}, ms) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); }, ms);
    const ev = async (expression, ms = 15000) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms);
      return r?.exceptionDetails ? "threw: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) : r?.result?.value;
    };
    // (a look may be lost with the page it was asked of, going at that moment: it has a second, and the next one asks again)
    const until = async (x, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if ((await ev(x, 1000).catch((e) => { if (!(e instanceof TestTimeout)) throw e; })) === true) return true; return false; };
    const go = async (path) => { await send("Page.navigate", { url: `http://127.0.0.1:${server.port}${path}` }); if (!(await until(`location.pathname === "${path}" && !!window.openWorkspaceDb`))) throw new Error(`${path} didn't load`); };
    const back = async (path) => { await ev("history.back(); 1"); return until(`location.pathname === "${path}" && window.shown === 1`); };
    await send("Page.enable");
    return { ev, until, go, back, why: () => why, close: () => { ws.close(); return fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); } };
  };
  const WS = JSON.parse(await (async () => { const t = await tab(); await t.go("/full"); const s = await t.ev(`openWorkspaceDb("full").then((d) => JSON.stringify(schema(d)))`); await t.close(); return s; })());
  ok(WS[0] >= 11 && WS[1].includes("entries"), `(the workspace's schema: version ${WS[0]}, ${WS[1].length} stores)`);

  // the first creation, left unfinished; left as it is asked for (on "pagehide": its upgrade not begun, or, if Chrome still
  // begins it before it freezes the page, held: finished, it would keep nobody waiting)
  for (const [name, open, full] of [["ws", "openWorkspaceDb", WS], ["nb", "openNotebooks", [1, ["files", "notebooks", "pendingHistory"]]]]) for (const queued of [false, true]) {
    const what = name + (queued ? "-queued" : "-held"), store = name === "ws" ? "meta" : "files";
    const r = await conclusive(what, async (i) => {
      const db = what + i, t = await tab(), r = {};
      at = `${what}: left while it is created`;
      await t.go("/a");
      if (queued) await t.ev(`window.hold = true; addEventListener("pagehide", () => start(${open}("${db}"))); 1`);
      else {
        await t.ev(`window.hold = true; start(${open}("${db}"))`);
        ok(await t.until("held === 1"), `(${what}: its creation is held unfinished)`);
      }
      await t.go("/b");
      Object.assign(r, await t.ev(`seen(${open}("${db}")).then((s) => { const r = { ms: s.ms, said, schema: schema(s.db) }; s.db?.close(); return r; })`));
      r.channels = await t.ev("channels");
      await t.ev("history.back(); 1");
      r.back = await t.until(`location.pathname === "/a" && !!window.openWorkspaceDb`);
      r.why = t.why();
      r.reads = await t.ev(`${open}("${db}").then(async (d) => { await all(d.transaction("${store}", "readwrite").objectStore("${store}").put("text", "k")); return [schema(d), await all(d.transaction("${store}").objectStore("${store}").get("k"))]; })`);
      await t.close();
      return r;
    });
    ok(r.ms < SOON, `${what}: the next page's open is answered soon (${Math.round(r.ms)} ms)`);
    is(r.schema, full, `${what}: and has the whole schema`);
    is(r.channels, 0, `${what}: and the page holds no channel then`);
    ok(r.back, `(${what}: Back)`);
    letGo(r, `${what}: the first page was dropped for the message`);
    is(r.reads, [full, "text"], `${what}: the first page, gone back to, opens it, writes and reads`);
  }

  // the Agents page's chats, opened by its first script (web/agents/chats-early.js) and then its bundle (thread-store.ts):
  // either's open, left unanswered, keeps neither of the next page's waiting
  for (const first of ["bundle", "script"]) {
    const what = `the chats, the ${first}'s open left`;
    const r = await conclusive(what, async () => {
      const t = await tab(), r = {};
      at = what;
      await t.go("/a");
      await t.ev(`localStorage.setItem("sb-ui", "next"); 1`);
      if (first === "bundle") {
        await t.ev(`window.hold = true; start(openIdb())`);
        ok(await t.until("held === 1"), "(the chats' database: its creation is held unfinished)");
        await t.go("/early");
        Object.assign(r, await t.ev(`seen(__sbChatsEarly).then((s) => ({ ms: s.ms, said, read: s.db }))`));
      } else {
        await t.ev(`{ window.hold = true; const early = ${JSON.stringify(EARLY)}; addEventListener("pagehide", () => (0, eval)(early)); } 1`);
        await t.go("/b");
      }
      // (with the store's own deadline: past it the page keeps its chats elsewhere)
      const store = await t.ev(`seen(openIdb()).then((s) => ({ ms: s.ms, said, opened: !!s.db }))`);
      r.store = store.opened ?? store;
      if (first === "script") Object.assign(r, { ms: store.ms, said: store.said });
      r.channels = await t.ev("channels");
      await t.ev(`localStorage.removeItem("sb-ui"); all(indexedDB.deleteDatabase("sagebrush-agents-chats"))`);
      await t.ev("history.back(); 1");
      r.back = await t.until(`location.pathname === "/a" && !!window.openWorkspaceDb`);
      r.why = t.why();
      await t.close();
      return r;
    });
    if (first === "bundle") is([r.ms < SOON, r.read], [true, []], `${what}: the next page's first script reads them soon (${Math.round(r.ms)} ms)`);
    is(r.store, true, `${what}: the next page's store opens before it gives up`);
    is(r.channels, first === "bundle" ? 1 : 0, `${what}: no channel of the open is held then`);
    ok(r.back, `(${what}: Back)`);
    letGo(r, `${what}: the page was dropped for the message`);
  }

  // shown again before any other page asked: the upgrade goes on where it was, nothing done twice
  {
    at = "shown again first";
    const t = await tab();
    await t.go("/a");
    await t.ev(`window.hold = true; start(openWorkspaceDb("again"))`);
    await t.until("held === 1");
    await t.go("/b");
    if (kept(await t.back("/a"), t, "(Back, with no open by the next page: the first page as it was)")) {
      await t.ev("window.halted = true");
      ok(await t.until("!!db || !!failed"), "its open is answered");
      is(await t.ev("[failed, opens, held, schema(db), channels]"), [null, 1, 1, WS, 0], "by the same open, with the whole schema");
    }
    await t.close();
  }

  // an upgrade of a database with a person's files in it
  {
    at = "an upgrade left";
    const t = await tab(), v = WS[0] - 1, file = { path: "a.txt", kind: "file", ref: "r1" };
    await t.go("/a");
    const before = await t.ev(`openWorkspaceDb("files", undefined, 15000, undefined, ${v}).then(async (d) => { await all(d.transaction("entries", "readwrite").objectStore("entries").put(${JSON.stringify(file)})); const s = schema(d); d.close(); return s; })`);
    await t.ev(`window.hold = true; start(openWorkspaceDb("files"))`);
    ok(await t.until("held === 1"), `(the upgrade from version ${v} is held unfinished)`);
    await t.go("/b");
    // (one knock sent by hand: what is left of this one is then read as it is, with no upgrade asked for)
    await t.ev(`new BroadcastChannel("sagebrush-idb-open:files").postMessage(0)`);
    is(await t.ev(`seen(all(indexedDB.open("files"))).then(async (s) => { const r = [s.ms < ${SOON}, schema(s.db), await all(s.db.transaction("entries").objectStore("entries").getAll())]; s.db.close(); return r; })`),
      [true, before, [file]], "the next page finds the old version as it was, its files in it");
    is(await t.ev(`openWorkspaceDb("files").then(async (d) => { const r = [schema(d), await all(d.transaction("entries").objectStore("entries").getAll())]; d.close(); return r; })`), [WS, [file]], "and upgrades it itself, the files kept");
    await t.close();
  }

  // a finished open, with another page waiting for its own: never touched
  {
    at = "a finished open";
    const t = await tab();
    await t.go("/a");
    await t.ev(`start(openWorkspaceDb("done", () => closings++))`);
    await t.until("!!db");
    await t.ev(`all(db.transaction("meta", "readwrite").objectStore("meta").put("kept", "k"))`);
    is(await t.ev("channels"), 0, "a page whose opens are answered holds no channel");
    await t.go("/b");
    is(await t.ev(`seen(openWorkspaceDb("done")).then(async (s) => { const r = [s.ms < ${SOON}, schema(s.db), await all(s.db.transaction("meta").objectStore("meta").get("k"))]; s.db.close(); return r; })`), [true, WS, "kept"], "its database is whole for the next page");
    // (a message by hand, as a page queued for this very database sends)
    await t.ev(`{ const c = new BroadcastChannel("sagebrush-idb-open:done"); c.postMessage(0); c.close(); } new Promise((r) => setTimeout(r, 100))`);
    if (kept(await t.back("/a"), t, "the first page is still in the cache")) is(await t.ev(`all(db.transaction("meta").objectStore("meta").get("k")).then((x) => [x, opens, closings])`), ["kept", 1, 0], "and its connection still works, not opened again");
    await t.close();
  }

  // left with an open of one database unfinished, and text typed in the page; the next page waits for others only
  // (again if Chrome emptied its whole cache: up to three times)
  for (let i = 0, again = true; again && i < 3; i++) {
    again = false;
    at = "other databases";
    const t = await tab();
    await t.go("/a");
    await t.ev(`document.body.innerHTML = '<div id="d" contenteditable></div>'; d.textContent = "draft"; window.hold = true; start(openNotebooks("one${i}"))`);
    await t.until("held === 1");
    await t.go("/b");
    // (counted from when its upgrade begins: on a slow machine that takes over 100 ms, and a message before it is right)
    await t.ev(`window.hold = true; start(openWorkspaceDb("two${i}"))`);
    ok(await t.until("held === 1"), "(its own open's upgrade runs)");
    is(await t.ev(`new Promise((r) => setTimeout(() => r([held, said - saidThen]), 420))`), [1, 0], "an open that isn't queued (its own upgrade runs) sends nothing");
    await t.ev(`window.before = said; openWorkspaceDb("two${i}").then((d) => d.close()); 1`);
    ok(await t.until("said - before >= 2"), "(one queued behind it does)");
    await t.ev("window.halted = true");
    await t.until("!!db");
    if (kept(await t.back("/a"), t, "a page left with an open of another database stays in the cache")) is(await t.ev("d.textContent"), "draft", "with the text typed in it");
    else again = emptied(t.why());
    await t.close();
  }

  // opens given up at their deadline, behind a connection that is never closed: silent from then on
  {
    at = "given up";
    const t = await tab(), v = WS[0];
    await t.go("/a");
    await t.ev(`openWorkspaceDb("kept", undefined, 15000, undefined, ${v - 1}).then((d) => { d.onversionchange = null; window.keeps = d; return 1; })`);
    const after = await t.ev(`(async () => { const out = []; for (let i = 0; i < 3; i++) { const why = await openWorkspaceDb("kept", undefined, 250).catch((e) => e.message); const n = said; await new Promise((r) => setTimeout(r, 400)); out.push([/did not open/.test(why), said - n]); } return [out, said > 0]; })()`);
    is(after, [[[true, 0], [true, 0], [true, 0]], true], "opens given up at their deadline send nothing more (queued before it, they did)");
    ok((await t.ev("channels")) === 3, "but can still be told to go: each holds its channel until it is answered");
    await t.ev("keeps.close(); 1");
    ok(await t.until("channels === 0"), "which is then closed");
    // (the notebooks' open has no deadline: blocked, it answers null; counted from that event)
    await t.ev(`all(Object.assign(indexedDB.open("nbs", 1), { onupgradeneeded: () => {} })).then((d) => { window.keeps = d; return 1; })`);
    is(await t.ev(`(async () => { window.saidThen = undefined; const d = await openNotebooks("nbs", {}); await new Promise((r) => setTimeout(r, 400)); d?.close(); return said - saidThen; })()`), 0, "nor does the notebooks' open");
    await t.close();
  }

  // a page being shown (another tab): its slow upgrade isn't ended by one that waits and knocks
  {
    at = "two tabs";
    const a = await tab(), b = await tab();
    await a.go("/a");
    await b.go("/b");
    await a.ev(`window.hold = true; start(openWorkspaceDb("tabs"))`);
    await a.until("held === 1");
    await b.ev(`start(openWorkspaceDb("tabs"))`);
    ok(await b.until("said >= 5"), "(another tab waits, and knocks)");
    is(await a.ev("[db, failed, held]"), [null, null, 1], "the upgrade of a page being shown goes on");
    await a.ev("window.halted = true");
    await a.until("!!db || !!failed");
    await b.until("!!db || !!failed");
    is([await a.ev("[failed, opens, schema(db), channels]"), await b.ev("[failed, opens, schema(db), channels]")], [[null, 1, WS, 0], [null, 1, WS, 0]], "and both have the database");
    const said = await b.ev("said");
    await sleep(250);
    is(await b.ev("said"), said, "no knocking once answered");
    await b.ev(`start(openWorkspaceDb("tabs", undefined, 3000, undefined, 1))`);
    await b.until("!!failed");
    is([/VersionError/.test(await b.ev("failed")), await b.ev("channels")], [true, 0], "an open that fails is told, and leaves no channel");
    await a.close();
    await b.close();
  }

  // the control, last: without a message the next page waits (mostly: now and then Chrome drops the left page at once)
  {
    at = "the control";
    let ms = 0;
    for (let i = 0; i < 5 && !(ms > SOON); i++) {
      const t = await tab();
      await t.go("/old-a");
      await t.ev(`window.hold = true; start(openWorkspaceDb("control${i}"))`);
      await t.until("held === 1");
      await t.go("/old-b");
      ms = await t.ev(`seen(openWorkspaceDb("control${i}")).then((s) => s.ms)`);
      await t.close();
    }
    ok(ms > SOON, `(control: without a message the next page's open waits, ${Math.round(ms)} ms)`);
  }
} catch (e) {
  failures++;
  console.log(`FAIL at ${at}: ${e?.stack ?? e}`);
} finally {
  server.stop(true);
  rmSync(src, { recursive: true, force: true });
  await c.close();
}
console.log(failures ? `${failures} of ${count} failed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
