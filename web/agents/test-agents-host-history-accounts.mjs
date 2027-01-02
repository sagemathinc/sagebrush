// ci: web-artifacts.1 order=59 runner=bun chrome
// The TimeTravel of a host's notebooks in a browser that several accounts use, one after the other, in two tabs: nobody sees a
// version another account made, and nobody's version is lost, whatever still waited to be written, cleared or renamed as the
// account changed. First each case by itself, then many in any order (SEEDS=1,2,3: those).
//   CLEAR_SEEDS=1,2,3 runs only the two-tab clear orders for those seeds.
//   CHROME=google-chrome bun web/agents/test-agents-host-history-accounts.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`); };
const out = mkdtempSync(join(tmpdir(), "sb-host-history-"));
for (const [entry, name] of [[join(here, "test-agents-host-history-accounts.page.ts"), "page.js"], [join(here, "../notebook/history.js"), "history.js"], [join(here, "../timetravel/view.ts"), "tt.js"], [join(here, "../timetravel/main.ts"), "timetravel.js"]]) {
  const r = await Bun.build({ entrypoints: [entry], outdir: out, naming: name, target: "browser", format: "esm", define: { __SB_TEST_HOOKS__: "true", __dirname: "undefined" } });
  if (!r.success) { console.error(r.logs.join("\n")); process.exit(1); }
}
// (each site is a browser of its own: nothing is kept from one to the next)
const PAGE = `<!doctype html><meta charset="utf-8"><title>host history</title><body><script type="module">import * as T from "/agents/page.js"; window.T = T;</script>`;
const FILES = { "/": [PAGE, "text/html"], "/agents/page.js": [readFileSync(join(out, "page.js")), "text/javascript"], "/sagebrush-history.js": [readFileSync(join(out, "history.js")), "text/javascript"], "/sagebrush-tt.js": [readFileSync(join(out, "tt.js")), "text/javascript"], "/agents/timetravel.js": [readFileSync(join(out, "timetravel.js")), "text/javascript"] };
// (TimeTravel's program, asked for with ?waits, comes once it's let go)
let gate = Promise.withResolvers();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (req) => { const at = new URL(req.url), f = FILES[at.pathname]; if (at.search === "?waits") await gate.promise; return f ? new Response(f[0], { headers: { "content-type": f[1] } }) : new Response("", { status: 404 }); } });
const profile = mkdtempSync(join(tmpdir(), "sb-host-history-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const cdp = await devtoolsPort(profile, undefined, { child: chrome }), targets = async () => (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const thrown = [];
async function tab(url) {
  const ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") thrown.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable"); await send("Page.enable");
  const ev = async (x) => { const r = (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result; if (r?.exceptionDetails) throw new Error(`${x.slice(0, 120)}: ${JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 600)}`); return r?.result?.value; };
  const go = async (site) => { await send("Page.navigate", { url: site }); for (let i = 0; i < 600; i++) { if (await ev(`location.href === ${JSON.stringify(site)} && !!window.T`).catch(() => false)) return; await sleep(20); } throw new Error("the page didn't load"); };
  /** T.f(...a) in the tab. */
  const T = new Proxy({}, { get: (_, f) => (...a) => ev(`T.${f}(${a.map((x) => JSON.stringify(x)).join(", ")})`) });
  return { ev, go, T, send };
}
let sites = 0;
const site = () => `http://s${++sites}.localhost:${server.port}/`;
const J = JSON.stringify, has = (l, t) => Array.isArray(l) && l.some((v) => v.includes(t));
/** The versions of that text's own (what else is in them is of the file as it was). */
const all = (l) => (Array.isArray(l) ? l.flat() : []);

async function cases(A, B) {
  let url;
  const fresh = async () => { url = site(); await A.go(url); };
  const again = () => A.go(url);
  const X = "/x.ipynb", Y = "/y.ipynb";
  // Chrome can close the open history database without a versionchange. The notebook stays open through sign-in.
  for (const clear of ["history", "indexeddb", "all", "before-read"]) {
    await fresh(); await A.T.opened("m", X); await A.T.settled();
    if (clear === "before-read") {
      // No event at all if the connection closes just as the first transaction starts.
      await A.ev(`(() => {
        const start = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (...args) {
          if (this.name === "sagebrush-history") { IDBDatabase.prototype.transaction = start; this.close(); }
          return start.apply(this, args);
        };
      })()`);
    } else {
      const origin = new URL(url).origin;
      const r = clear === "history"
        ? await A.send("IndexedDB.deleteDatabase", { securityOrigin: origin, databaseName: "sagebrush-history" })
        : await A.send("Storage.clearDataForOrigin", { origin, storageTypes: clear });
      if (r.error) throw new Error(JSON.stringify(r.error));
    }
    await A.T.account("a");
    await A.T.type("m", "first"); await A.T.settled();
    await A.T.type("m", "second"); await A.T.settled();
    await A.T.close("m"); await A.T.settled();
    const kept = await A.T.look(X);
    ok("HA-reopen-" + clear, has(kept, "first") && has(kept, "second"), "both edits after sign-in survive reopening the notebook", kept);
  }

  { // The same notebook in two tabs. Close it fifteen times here, including while still opening.
    await fresh(); await B.go(url); await B.T.opened("other", X);
    await A.ev(`(() => {
      const open = indexedDB.open.bind(indexedDB), dbs = [];
      indexedDB.open = (...args) => {
        const r = open(...args);
        if (args[0] === "sagebrush-history") r.addEventListener("success", () => dbs.push(r.result));
        return r;
      };
      window.connections = () => [dbs.length, dbs.filter(db => {
        try { db.transaction("history"); return true; }
        catch (e) { if (e.name !== "InvalidStateError") throw e; return false; }
      }).length];
    })()`);
    for (let i = 0; i < 15; i++) {
      if (i % 3 === 0) await A.ev(`(T.open("m", ${J(X)}), T.close("m"), true)`);
      else { await A.T.opened("m", X); await A.T.close("m"); }
    }
    await A.T.settled();
    let counts;
    for (let i = 0; i < 100; i++) {
      counts = await A.ev("connections()");
      if (counts[0] >= 15 && !counts[1]) break;
      await sleep(25);
    }
    await B.T.type("other", "still open"); await B.T.settled();
    const there = await A.T.look(X);
    ok("HA-close", counts[0] >= 15 && !counts[1] && has(there, "still open"), "fifteen closes release the history connections here and the other tab can still write", { counts, there });
  }

  { // The other account's databases aren't known to be gone in time (a busy computer): the page isn't sure, and asks again.
    await fresh(); await A.T.account("a");
    await A.ev(`(() => { const gone = indexedDB.deleteDatabase; indexedDB.deleteDatabase = () => { indexedDB.deleteDatabase = gone; return {}; }; return true; })()`);
    const asked = await A.T.account("b");
    ok("HA-ask-again", asked === 2 && (await A.T.ownerNow()) === "b", "an account that couldn't be taken over at the first answer is in after the second", { asked });
  }

  /** `who` makes a version of `path`, and closes it. */
  const made = async (who, path, ...texts) => { if ((await A.T.ownerNow() ?? null) !== who) await A.T.account(who); await A.T.opened("m", path); for (const t of texts) { await A.T.type("m", ...[t].flat()); await sleep(3); } await A.T.settled(); await sleep(60); await A.T.close("m"); };
  const looks = async (who, path) => { if ((await A.T.ownerNow() ?? null) !== who) await A.T.account(who); return A.T.look(path); };

  { // ---- a text file open while others change it
    await fresh(); await A.T.account("a");
    const abc = await A.T.changedElsewhere("/t.md", "a", ["b", "c"], [{ text: "b", after: 10 }, { text: "c", after: 30 }]);
    ok("HA-came-once", J(abc) === J(["a", "b", "c"]), "changed twice before its history is first read, where both are known from elsewhere too: each once, in order", abc);
    const seen = await A.T.changedElsewhere("/s.md", "a", ["c"], [{ text: "b", after: 5 }, { text: "c", after: 10 }]);
    ok("HA-came-between", J(seen) === J(["a", "b", "c"]), "…and one the view never had is there, before the one after it", seen);
    const ends = await A.T.changedElsewhere("/e.md", "a\n", ["b\r\n", "b\n"]);
    ok("HA-line-ends", J(ends) === J(["a\n", "b\n"]), "written with other line ends: one change, one version", ends);
    const late = await A.T.toldLate("/l.md", false), more = await A.T.toldLate("/l2.md", true);
    ok("HA-told-late", J(late) === J(["abc", "abZ", "XbZ"]) && J(more) === J(["abc", "abZ", "XbZ", "abZ"]), "told of what the file had once that and the next were read from what is kept of it: each once; and again where the file has it again", [late, more]);
  }

  { // ---- what waits
    await fresh(); await A.T.account("a"); await A.T.hold(); await A.T.opened("m", X); await A.T.type("m", "a1"); await A.T.close("m");
    await A.T.account("b"); await A.T.opened("n", X); await A.T.free(); await A.T.settled();
    const b = [await A.T.seen("n"), await A.T.look(X)], a = await looks("a", X);
    ok("HA-write", b.every((l) => !has(l, "a1")) && has(a, "a1"), "a version that waited to be written as the account changed is its maker's, and nobody else sees it", { b, a });
    // (closed at once, before its history had opened)
    await A.T.hold(); await A.ev(`(T.open("m", "/z.ipynb"), T.type("m", "a2"), T.close("m"), true)`); await A.T.account("b"); await A.T.free(); await A.T.settled(); await sleep(100); await A.T.settled();
    const b2 = await A.T.look("/z.ipynb"), a2 = await looks("a", "/z.ipynb");
    ok("HA-write-closed", !has(b2, "a2") && has(a2, "a2"), "…also in a notebook that was closed before its history had opened", { b2, a2 });

    await fresh(); await made("b", X, "b kept"); await made("a", X, "a gone"); await A.T.opened("m", X); await A.T.loading("m");
    await A.T.hold(); await A.ev(`(T.clear("m"), true)`); await A.T.account("b"); await A.T.opened("n", Y); await A.T.free(); await A.T.settled(); await sleep(80);
    const cb = await A.T.look(X), ca = await looks("a", X);
    ok("HA-clear", has(cb, "b kept") && Array.isArray(ca) && !has(ca, "a gone"), "a history cleared, the account changed before it was: its own is gone, the other's is there", { cb, ca });

    for (const open of [true, false]) {
      await fresh(); await made("b", X, "b at x"); await made("b", Y, "b at y"); await made("a", X, "a at x"); await made("a", Y, "a at y"); await made("a", "/q.ipynb", "q");
      if (open) { await A.T.opened("m", X); }
      // (after another one, so it isn't even begun yet)
      await A.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.rename(X, Y); await A.T.account("b"); await A.T.open("n", "/z.ipynb"); await A.T.free(); await A.T.settled(); await sleep(80);
      const bx = await A.T.look(X), by = await A.T.look(Y), ax = await looks("a", X), ay = await A.T.look(Y);
      ok(`HA-rename-${open ? "open" : "closed"}`, has(bx, "b at x") && !has(bx, "b at y") && has(by, "b at y") && !has(by, "b at x") && has(ay, "a at x") && !has(ay, "a at y") && !has(ax, "a at x"), "a notebook renamed, the account changed before its history was: its own went along, over what an earlier one of that name had; the other's two stay as they were", { bx, by, ax, ay });
    }
    // (a notebook that is a text file now, and one again: neither's versions are read as the other's)
    await fresh(); await made("a", X, "a1", "a2"); await A.T.rename(X, "/x.json"); await A.T.settled();
    const texts = async (path) => { const l = await A.T.lookText(path).catch((e) => String(e)); return Array.isArray(l) ? l.flat() : l; };
    await A.T.openText("t", "/x.json"); await A.T.write("t", "as a text"); await A.T.closeText("t"); await A.T.settled();
    const asText = await texts("/x.json"); await A.T.rename("/x.json", "/z.json"); await A.T.settled(); await A.T.rename("/z.json", Y); await A.T.settled();
    const book = await A.T.look(Y); await A.T.rename(Y, "/w.json"); await A.T.settled();
    ok("HA-kind", J(asText) === J(["as it was", "as a text"]), "a notebook renamed to a text file: that one's history begins with its text", asText);
    ok("HA-kind-back", ["a1", "a2"].every((t) => has(book, t)) && J(await texts("/w.json")) === J(asText), "…and is a notebook again with its versions, and a text file again with its own", { book, text: await texts("/w.json") });
    await fresh(); await made("a", X, ["a1", "c"], ["a2", "c"]); await A.T.broughtUnder(X, "/x.json");
    await A.T.openText("t", "/x.json"); await A.T.write("t", "as a text"); await A.T.closeText("t"); await A.T.settled(); const brought = await texts("/x.json");
    await A.T.rename("/x.json", X); await A.T.settled(); const found = await A.T.look(X);
    ok("HA-kind-before", J(brought) === J(["as it was", "as a text"]) && ["a1", "a2"].every((t) => has(found, t)), "…also where one was renamed before the two were told apart", { brought, found });
    // (open twice in the page, in two chats; and one left open there by another account)
    await fresh(); await made("a", X, "a1"); await made("a", Y, "a at y"); await A.T.open("m", X); await A.T.opened("n", X); await A.T.type("m", "a2"); await A.T.type("n", "a3"); await A.T.rename(X, Y); await A.T.settled(); await sleep(80);
    const two = await A.T.look(Y);
    ok("HA-rename-two", ["a1", "a2", "a3"].every((t) => has(two, t)) && !has(two, "a at y"), "one that is open twice as it's renamed: all of it is under its new name", two);
    // (one of the second's is written once the first's history has moved)
    await fresh(); await made("a", X, "a1"); await made("a", Y, "a at y"); await A.T.opened("m", X); await A.T.opened("n", X); await A.T.settled(); await A.T.hold();
    await A.T.type("m", "a2"); for (const t of ["a3", "a4", "a5"]) { await sleep(5); await A.T.type("n", t); }
    await sleep(5); await A.T.rename(X, Y); await A.T.free(); await A.T.settled(); await sleep(80);
    const late = await A.T.look(Y);
    ok("HA-rename-two-waited", ["a1", "a2", "a3", "a4", "a5"].every((t) => has(late, t)) && !has(late, "a at y"), "…and what was typed in them still waited to be written", late);
    await fresh(); await made("b", Y, "b at y"); await A.T.opened("m", X); await A.T.type("m", "b at x"); await A.T.account("a"); await A.T.rename(X, Y); await A.T.settled(); await sleep(80);
    const oy = await looks("b", Y), ox = await A.T.look(X);
    ok("HA-rename-left-open", has(oy, "b at y") && !has(oy, "b at x") && has(ox, "b at x"), "renamed by another account than the one it was left open by: that one's two stay as they were", { oy, ox });
    await A.T.account("a"); await A.T.account("b"); await A.T.type("m", "b later"); await A.T.settled(); await sleep(80);
    const later = [await A.T.look(X), await A.T.look(Y)];
    ok("HA-rename-back", !has(later[0], "b later") && has(later[1], "b later") && has(later[1], "b at y"), "…and once it's back, what it types there is in the history of its new name", later);
    // (nobody's, renamed by an account that was in for a moment, and typed in again before that is done)
    await fresh(); await B.go(url); await B.T.hold(); await A.T.opened("m", X); await A.T.account("a"); await A.T.rename(X, Y); await A.T.account(null); await A.T.type("m", "n1"); await A.T.account("b"); await A.T.type("m", "b1"); await sleep(50); await B.T.free(); await A.T.settled(); await sleep(150); await A.T.settled();
    const wb = await A.T.look(Y);
    ok("HA-rename-typed", has(wb, "n1") && has(wb, "b1"), "one that is renamed while the account changes, and typed in meanwhile by two: all of it is kept", wb);
    // (closed, and renamed, with a version still to be written)
    await fresh(); await A.T.account("a"); await A.T.hold(); await A.T.open("m", X); await A.T.type("m", "a1"); await A.T.close("m"); await A.T.rename(X, Y); await sleep(50); await A.T.account("b"); await A.T.free(); await A.T.settled(); await sleep(100); await A.T.settled();
    const cy = await looks("a", Y);
    ok("HA-rename-written", has(cy, "a1"), "one closed and renamed with a version still to be written: that is under its new name too", cy);
    // (what was made under that name since, in another tab, stays)
    await fresh(); await made("a", X, "a at x"); await made("a", "/q.ipynb", "q"); await B.go(url); await B.T.opened("y", Y); await B.T.settled(); await B.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.rename(X, Y); await sleep(5); await B.T.type("y", "y since"); await B.T.free(); await A.T.settled(); await sleep(100);
    const since = await A.T.look(Y);
    ok("HA-rename-since", has(since, "y since") && has(since, "a at x"), "…or is made under the new name while the rename still waits", since);
    // (done, and the page gone before that was noted: the next one does it once more)
    await fresh(); await made("a", X, "a at x"); await A.T.hold(); await A.T.rename(X, Y);
    const note = await A.ev(`localStorage.getItem("sb-files-moved-v1")`); await A.T.free(); await A.T.settled(); await sleep(80); await made("a", X, "a since"); await A.ev(`(localStorage.setItem("sb-files-moved-v1", ${J(note)}), true)`); await A.go(url); await sleep(50); await A.T.settled(); await sleep(80);
    const once = await A.T.look(Y);
    ok("HA-rename-again", !!note && has(once, "a at x") && has(once, "a since"), "a rename that the next page does once more loses nothing", once);
    // (done, and the storage of another tab doesn't have it yet)
    await fresh(); await made("b", X, "b at x"); await made("b", Y, "b at y"); await made("a", X, "a at x"); await B.go(url); await A.T.hold(); await A.T.rename(X, Y); const stale = await A.ev(`localStorage.getItem("sb-files-moved-v1")`); await A.T.free(); await A.T.settled(); await sleep(60); await A.T.rename(Y, "/z.ipynb"); await A.T.settled(); await sleep(60);
    await B.ev(`(localStorage.setItem("sb-files-moved-v1", ${J(stale)}), true)`); await B.T.opened("k", "/w.ipynb"); await B.T.settled(); await sleep(60);
    const bx1 = await looks("b", X), bz1 = await A.T.look("/z.ipynb");
    ok("HA-rename-once", !!stale && has(bx1, "b at x") && has(bz1, "b at y"), "a rename that is done isn't done again by a tab that still has it as noted", { bx1, bz1 });
    // (open in another tab too, under the name it had and the one it gets)
    await fresh(); await made("a", X, "a at x"); await made("a", Y, "a at y"); await B.go(url); await B.T.opened("x", X); await B.T.type("x", "x once", "t"); await B.T.opened("y", Y); await B.T.type("y", "y once", "u"); await B.T.settled(); await A.T.rename(X, Y); await A.T.settled(); await sleep(100); await B.T.type("x", "x once, and later", "t"); await B.T.type("y", "y once, and later", "u"); await B.T.settled(); await sleep(80);
    const tx = await A.T.look(X), ty = await A.T.look(Y), told = await B.T.seen("y");
    ok("HA-rename-tabs", has(tx, "x once, and later") && !has(tx, "a at x") && has(ty, "y once, and later") && has(ty, "a at x") && has(told, "a at x"), "renamed while it, and the one it goes over, are open in another tab: what is typed there after is kept, whole, and it's shown there", { tx, ty, told });
    // (the note of it outlives the sign-out, for whoever made them; and the page that would have done it)
    await fresh(); await made("b", X, "b1"); await made("a", X, "a1"); await made("a", Y, "a at y"); await B.go(url); await B.T.hold(); await A.T.rename(X, Y); await sleep(50); await A.T.account(null); await A.go(url); await B.T.free(); await A.T.settled(); await sleep(100); await A.T.settled();
    const ry = await looks("a", Y), rb = await looks("b", Y);
    ok("HA-rename-next-page", has(ry, "a1") && !has(ry, "a at y") && !has(ry, "b1") && has(rb, "b1") && !has(rb, "a1") && !(await A.ev(`localStorage.getItem("sb-files-moved-v1")`)), "one renamed, and signed out before its history was: the next page finishes it, for the account that did", { ry, rb });
    ok("HA-rename-others", has(rb, "b1"), "a notebook's other accounts find their versions of it under its new name too", rb);
  }
  { // ---- one move after the other, all asked for while the first still waits
    const Z = "/z.ipynb", none = (l, ...t) => Array.isArray(l) && !t.some((x) => has(l, x)), quiet = async () => { await A.T.free(); await A.T.settled(); await sleep(60); };
    for (const [id, last, open, was] of [["on", Z, 1, null], ["back", X, 1, null], ["closed", Z, 0, null], ["closed-back", X, 0, null], ["over", Z, 1, "a"]]) {
      await fresh(); await made(was, Y, "y before"); await made("a", X, "first"); if (open) await A.T.opened("m", X);
      await A.T.hold(); await A.T.rename(X, Y); await A.T.rename(Y, last); await quiet();
      if (!open) await A.T.opened("m", last);
      await A.T.type("m", "last"); await A.T.settled(); await A.T.close("m"); await A.go(url);
      const l = await A.T.look(last), y = await A.T.look(Y);
      ok(`HA-twice-${id}`, has(l, "first") && has(l, "last") && none(l, "y before") && none(y, "first", "last"), "a notebook renamed twice before the first was done: its history is under its last name", { l, y });
    }
    // (two that change names, by way of a third)
    for (const open of ["mn", "m", "n", ""]) {
      await fresh(); await made("a", X, "of x"); await made("a", Y, "of y"); if (open.includes("m")) await A.T.opened("m", X); if (open.includes("n")) await A.T.opened("n", Y);
      await A.T.hold(); await A.T.rename(Y, Z); await A.T.rename(X, Y); await A.T.rename(Z, X); await quiet();
      const x = await A.T.look(X), y = await A.T.look(Y), z = await A.T.look(Z);
      ok(`HA-swap-${open || "closed"}`, has(x, "of y") && none(x, "of x") && has(y, "of x") && none(y, "of y") && none(z, "of x", "of y"), "two notebooks that change names: each has its own history", { x, y, z });
    }
    // (the second in another tab; and the note of a tab that is gone)
    for (const gone of [false, true]) {
      await fresh(); await made(null, Y, "y before"); await made("a", X, "first"); await made("a", "/q.ipynb", "q"); await B.go(url); await B.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.rename(X, Y); await sleep(20); await B.T.rename(Y, Z); if (gone) await A.go(url); await sleep(20); await B.T.free(); for (const t of [A, B, A]) await t.T.settled(); await sleep(60);
      const z = await A.T.look(Z), y = await A.T.look(Y);
      ok(`HA-twice-tabs${gone ? "-gone" : ""}`, has(z, "first") && none(z, "y before") && none(y, "first"), "renamed in one tab and then in another: under its last name", { z, y });
    }
    await fresh(); await made("a", Y, "other"); await made("a", X, "one", "two"); await A.T.opened("m", X); await A.T.hold(); await A.T.rename(X, Y); await A.T.close("m"); await A.T.open("n", Y); await sleep(30); await quiet();
    const n = await A.T.seen("n");
    ok("HA-open-after", has(n, "one") && has(n, "two") && none(n, "other"), "opened under its new name before its history is there: that is what it shows", n);
    await fresh(); await made("a", Y, "a at y"); await made("a", X, "a1"); await A.ev(`(T.open("m", ${J(X)}), T.rename(${J(X)}, ${J(Y)}), T.close("m"), true)`); await quiet();
    const c = [await A.T.look(X), await A.T.look(Y)];
    ok("HA-closed-soon", none(c[0], "a1") && has(c[1], "a1") && none(c[1], "a at y"), "renamed and closed before its history had opened: that is under its new name", c);
    await fresh(); await made("a", Y, "a at y"); await made("a", X, "a1"); await A.T.opened("m", X); await A.T.loading("m"); await A.T.hold(); await A.ev(`(T.rename(${J(X)}, ${J(Y)}), T.pass(5), T.clear("m"), true)`); await quiet(); await A.T.type("m", "a2"); await A.T.settled();
    const cl = [await A.T.look(X), await A.T.look(Y)];
    ok("HA-clear-after", none(cl[0], "a1", "a2") && none(cl[1], "a1", "a at y") && has(cl[1], "a2"), "renamed, and its history cleared before that was done: neither that nor the one it goes over is there", cl);
    await fresh(); await made("b", X, "b1"); await A.T.opened("m", X); await A.T.settled(); await A.T.account("a"); await A.T.rename(X, Y); await A.T.settled(); await A.T.account("b"); await A.T.rename(Y, Z); await A.T.type("m", "b2"); await A.T.settled(); await sleep(60);
    const s = [await A.T.look(Y), await A.T.look(Z)];
    ok("HA-left-open-twice", none(s[0], "b1", "b2") && has(s[1], "b1") && has(s[1], "b2"), "left open, renamed by another account and then by its own: its history is under its last name", s);
    await fresh(); await made("b", X, "b at x"); await made("b", Y, "b at y"); await A.T.opened("m", X); await A.T.settled(); await A.T.account("a"); await A.T.rename(X, Y); await A.T.settled(); await A.T.account("b"); await A.T.rename(Y, Z); await A.T.settled(); await sleep(60);
    const k = [await A.T.look(X), await A.T.look(Z)];
    ok("HA-left-open-kept", has(k[0], "b at x") && has(k[1], "b at y") && none(k[1], "b at x"), "…and one that stayed, as there was another of the new name, isn't taken along then", k);
    // (its history hadn't opened yet as another account renamed it)
    await fresh(); await made("b", Y, "b at y"); await made("b", "/q.ipynb", "q"); await B.go(url); await A.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.open("m", X); await A.T.account("a"); await A.T.rename(X, Y); await A.T.account("b"); await A.T.type("m", "b1"); await sleep(30);
    await B.ev("(T.hold(), true)"); await A.T.free(); await sleep(80); await A.T.type("m", "b2"); await sleep(30); await B.T.free(); await A.T.settled(); await A.T.settled(); await sleep(60);
    const u = [await A.T.look(X), await A.T.look(Y)];
    ok("HA-left-open-soon", none(u[0], "b1", "b2") && has(u[1], "b1") && has(u[1], "b2"), "left open before its history had opened, and renamed meanwhile: what is typed once its account is back is under the new name", u);
    // (written one by one while the rename is done, with somebody in by then)
    for (const two of [false, true]) {
    await fresh(); await made("b", X, "b1"); await made("a", "/q.ipynb", "q"); await A.T.account(null); await A.T.opened("m", X); if (two) await A.T.opened("n", X); await A.T.settled(); await A.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); const many = ["n1", "n2", "n3", "n4", "n5", "n6"]; for (const t of many) await A.T.type("m", t); await A.T.rename(X, Y); await A.T.account("b"); await quiet();
    const w = [await A.T.look(X), await A.T.look(Y)];
    ok(`HA-rename-whole${two ? "-two" : ""}`, none(w[0], "b1", ...many) && ["b1", ...many].every((t) => has(w[1], t)), `renamed${two ? ", open twice," : ""} while much of it is still to be written, and an account in by then: all of it is under the new name`, w);
    }
  }
  { // ---- nobody signed in
    await fresh(); await made(null, X, "n1"); await A.T.account("a"); await A.T.account(null); const none = await A.T.look(X); const b = await looks("b", X), a = await looks("a", X);
    ok("HA-nobody-next", !has(none, "n1") && !has(b, "n1") && has(a, "n1"), "what was made with nobody signed in is the account's that signs in next, not that one's which opens it next", { none, b, a });
    await fresh(); await A.T.opened("m", X); await A.T.type("m", "n1"); await A.T.account("a"); await A.T.type("m", "a1"); await sleep(150); const m = await A.T.seen("m"); await A.T.type("m", "a2"); await sleep(80);
    await A.T.account("b"); await A.T.type("m", "late"); const stale = await A.T.seen("m"), b2 = await A.T.look(X), a2 = await looks("a", X);
    ok("HA-nobody-goes-on", ["n1", "a1"].every((t) => has(m, t)) && all(b2).length === 0 && ["n1", "a1", "a2"].every((t) => has(a2, t)) && !has(a2, "late"), "a notebook left open goes on as the account's that signs in, and what is typed in it then is that one's", { m, b2, a2 });
    ok("HA-stale-says", typeof stale === "string" && /account signed in here has changed/.test(stale), "a page left open from before the account changed shows none of it, and says why", stale);
    await fresh(); await A.T.opened("m", X); await A.T.type("m", "n1"); await A.T.settled(); await A.T.account("a"); await A.T.account(null); const left = await A.T.look(X);
    ok("HA-nobody-left", Array.isArray(left) && !has(left, "n1"), "one that is open still, opened again once what it had is an account's: it begins with the notebook as it is", left);
    // (nobody, then two accounts, in a page that stays open and hears of neither: each version was made from the one before)
    for (const held of [false, true]) {
      await fresh(); await A.T.opened("m", X); if (held) await A.T.hold(); await A.T.type("m", "n1", "t"); await A.T.account("a"); await A.T.account(null); if (held) await A.T.free(); await A.T.type("m", "n1 and n2", "t"); await A.T.settled(); await sleep(60);
      const nb = await looks("b", X), na = await looks("a", X);
      ok(`HA-nobody-parted${held ? "-held" : ""}`, has(nb, "n1 and n2") && !has(nb, "n1") && has(na, "n1") && !has(na, "n1 and n2"), "versions made one from the other that go to two accounts: each has its own, whole", { nb, na });
    }
    // (an account's visit in between took what there was: what the page adds after is whole, for whoever looks)
    await fresh(); await B.go(url); await A.T.opened("m", X); await A.T.type("m", "n1"); await A.T.settled(); await B.T.account("a"); await B.T.look(X); await B.T.account(null); await sleep(50); await A.T.type("m", "n2"); await A.T.settled(); await sleep(60);
    const n = await B.T.look(X), va = await looks("b", X), vb = await looks("a", X);
    ok("HA-nobody-between", has(n, "n2") && !has(n, "n1") && has(va, "n2") && !has(va, "n1") && has(vb, "n1") && !has(vb, "n2"), "…also with an account in and out in another tab meanwhile", { n, va, vb });
    // (typed in two tabs, written after an account has had what was there)
    await fresh(); await B.go(url); await A.T.opened("m", X); await A.T.type("m", "n1"); await A.T.settled(); await B.T.opened("k", X); await A.T.hold(); for (const t of ["n2", "n3", "n4"]) await A.T.type("m", t); await sleep(20);
    await B.T.account("a"); await B.T.open("l", X); await sleep(60); await B.T.account(null); await B.T.type("k", "n5"); await sleep(30); await A.T.free(); await A.T.settled(); await B.T.settled(); await sleep(80);
    const wb = await looks("b", X), wa = await looks("a", X);
    ok("HA-nobody-apart", ["n2", "n3", "n4"].every((t) => has(wa, t) && !has(wb, t)) && has(wb, "n5") && !has(wa, "n5"), "…and typed in two tabs, written after an account had been: no version has in it what was typed after", { wb, wa });
    // (an account that came and went before what it was to have was written gets nothing that was made after)
    await fresh(); await A.T.opened("m", X); await A.T.opened("n", X); await A.T.hold(); await A.T.type("m", "n1"); await A.T.account("a"); await A.T.type("m", "a1"); await A.T.account(null); await A.T.type("n", "n2"); await sleep(30); await A.T.free(); await A.T.settled(); await sleep(100); await A.T.settled();
    const gb = await looks("b", X), ga = await looks("a", X);
    ok("HA-nobody-after", has(gb, "n2") && !has(gb, "n1") && !has(gb, "a1") && has(ga, "n1") && has(ga, "a1") && !has(ga, "n2"), "…and with an account that had left before what waited was written", { gb, ga });
    // (typed before the history had opened, and written once somebody else was in)
    await fresh(); await made("a", "/q.ipynb", "q"); await A.T.account(null); await B.go(url); await B.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.open("m", X); await A.T.type("m", "n1"); await sleep(50); await B.T.account("b"); await B.T.account("a"); await B.T.free(); await A.T.settled(); await sleep(150); await A.T.settled();
    const qa = await looks("a", X), qb = await looks("b", X);
    ok("HA-nobody-waited", has(qb, "n1") && !has(qa, "n1"), "one that waited for its history to open goes by when it was typed", { qa, qb });
  }
  { // ---- whose what was made with nobody in is, long after
    await fresh(); await made("a", X, "a1"); await made(null, X, "n1"); await A.T.account("b"); await A.T.account(null);
    for (let i = 0; i < 27; i++) for (const w of ["c", null]) await A.T.account(w);
    const joined = (await A.ev(`JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).length`)) <= 50, a = await looks("a", X), c = await looks("c", X), b = await looks("b", X);
    ok("HA-joined", joined && has(a, "a1") && !has(a, "n1") && !has(c, "n1") && has(b, "n1"), "what was made with nobody in is the next account's also once so many have come and gone that the turns of who was in are joined", { joined, a, c, b });
    await fresh(); const any = { wrong: [], unknown: 0 };
    for (let i = 1; i <= 30; i++) { await A.ev("(localStorage.clear(), true)"); const r = await A.T.turnsNoted(20 + i * 5, i); any.wrong.push(...r.wrong.map((w) => `${i}: ${w}`)); any.unknown += r.unknown; }
    ok("HA-joined-any", !any.wrong.length && any.unknown > 0, "…in any order: nothing is another account's than it was, and of the last ones all is known", { n: any.wrong.length, wrong: any.wrong.slice(0, 4), unknown: any.unknown });
    // (the storage had no room for the note of it)
    await fresh(); await made(null, X, "n1"); await A.T.account("a"); await A.ev(`(localStorage.setItem("sagebrush-signed-in-turns", "[]"), true)`); const na = await A.T.look(X), nb = await looks("b", X);
    ok("HA-nobody-not-noted", has(na, "n1") && !has(nb, "n1"), "what was made with nobody in goes to the account that is in now, if none is noted since", { na, nb });
    // (typed by an account in a notebook whose history as nobody's hasn't opened yet, and its turn never noted)
    await fresh(); await made("a", "/q.ipynb", "q"); await A.T.account(null); await B.go(url); await B.T.hold(); await A.T.rename("/q.ipynb", "/r.ipynb"); await A.T.open("m", X); await A.T.type("m", "n1"); await A.T.account("a"); await A.T.type("m", "a1"); await sleep(5);
    await A.ev(`(localStorage.setItem("sagebrush-signed-in-turns", "[]"), true)`); await A.T.account("b"); await B.T.free(); await A.T.settled(); await sleep(60);
    const wb = await A.T.look(X), wa = await looks("a", X);
    ok("HA-waits-as-whose", !has(wb, "a1") && has(wa, "a1"), "what an account typed while the history as nobody's still opened is that account's, whatever is noted of its turn", { wb, wa });
  }
  { // ---- typed as the history is read anew
    await fresh(); await A.T.account("a"); await A.T.opened("m", X); await A.T.type("m", "a1"); await A.T.settled(); await A.T.typeAsReadAnew("m", "a2", `of:${await A.T.accountHash("a")}:place:machine:a:${X}`); await A.T.settled(); await sleep(80);
    const l = await A.T.look(X);
    ok("HA-read-anew", has(l, "a1") && has(l, "a2"), "a version typed just as another tab has changed the history is kept", l);
    await fresh(); await A.T.opened("m", X); await A.T.type("m", "n1"); await A.T.settled(); await A.T.typeAsReadAnew("m", "n2", `of::place:machine:a:${X}`, "a", "a1"); await A.T.settled(); await sleep(80);
    const g = [await A.T.seen("m"), await A.T.look(X)];
    ok("HA-read-anew-nobody", ["n1", "n2", "a1"].every((t) => g.every((l) => has(l, t))), "…also with nobody in, and an account signed in at once", g);
  }
  { // ---- a version chosen in TimeTravel stays the one chosen, whatever comes to be there beside it
    // (the file read as v1, v2 and v3; and what was asked for before any of that, or right after v1, comes in last)
    const four = async () => {
      await fresh(); await A.T.opened("m", X); await A.T.settled();
      await A.T.asksFor("m", "first", null); await A.T.reads("first", null, "v1"); await A.T.asksFor("m", "old", null); await A.T.settled();
      for (const [t, v, had] of [["two", "v2", "v1"], ["three", "v3", "v2"]]) { await A.T.asksFor("m", t, had); await A.T.reads(t, t, v); await A.T.settled(); await sleep(20); }
    };
    const came = async (n) => { for (let i = 0; i < 100 && !new RegExp(`of ${n} `).test(await A.T.shows("m")); i++) await sleep(20); return A.T.shows("m"); };
    for (const [id, i, text, what] of [["first", 0, "", "the first"], ["middle", 1, "two", "a middle"], ["last", 2, "three", "the newest"]]) {
      await four();
      const was = await A.T.choose("m", i);
      await A.T.reads("old", "zero", "v0", "v1");
      const now = await came(4), took = await A.T.revert("m"), l = await A.T.seen("m");
      ok(`HA-chosen-${id}`, was === `Version ${i + 1} of 3 at ${i}: ${text}` && now === `Version ${i + 2} of 4 at ${i + 1}: ${text}` && J(l) === J([["zero"], [], ["two"], ["three"]]) && (i === 2 || took === text), `${what} version chosen, and an earlier one is found: the same one stays shown${i === 2 ? "" : ", and Revert takes it"}`, { was, now, took, l });
    }
    // (newer ones: the newest is followed, any other isn't left)
    for (const [i, then] of [[2, "Version 4 of 4 at 3: more"], [1, "Version 2 of 4 at 1: two"]]) {
      await four(); await A.T.choose("m", i); await A.T.type("m", "more");
      const now = await came(4);
      ok(`HA-chosen-newer-${i}`, now === then, i === 2 ? "the newest chosen: a newer one is shown as it comes" : "…another one chosen: it stays", now);
    }
    // (cleared in another tab, which goes on with it)
    await four(); await B.go(url); await B.T.opened("n", X); await B.T.settled(); await A.T.choose("m", 1);
    await B.T.clear("n"); await B.T.settled(); await came(1); await B.T.type("n", "n1"); await sleep(5); await B.T.type("n", "n2"); await B.T.settled();
    const left = await came(3), took = await A.T.revert("m");
    ok("HA-chosen-gone", left === "Version 1 of 3 at 0: " && took === "", "the one chosen is gone: the nearest one is shown, and Revert takes that", { left, took });
    // (…and one that says what it said is made there after that)
    await fresh(); await A.T.opened("m", X); for (const t of ["x", "y"]) { await A.T.type("m", t); await sleep(5); } await A.T.settled(); await B.go(url); await B.T.opened("n", X); await B.T.settled();
    const was = await A.T.choose("m", 1);
    await B.T.clear("n"); await B.T.settled(); await came(1); for (const t of ["x", "z"]) { await B.T.type("n", t); await sleep(5); } await B.T.settled();
    const same = await came(3), took2 = await A.T.revert("m");
    ok("HA-chosen-same", was === "Version 2 of 3 at 1: x" && same === was && took2 === "x", "…and where there's one that says the same, that one", { was, same, took2 });
  }
  { // ---- signed out
    await fresh(); await A.T.account("a"); await A.T.opened("m", X); await A.T.type("m", "a1"); await A.T.settled(); await A.T.account(null); await A.T.type("m", "late"); await sleep(100); await A.T.close("m");
    const none = await A.T.look(X), a = await looks("a", X);
    ok("HA-late", !has(none, "late") && !has(none, "a1") && has(a, "a1") && !has(a, "late"), "a page left open as its account signs out adds nothing to its history", { none, a });
  }
  { // ---- kept before each account had its own
    const H = {}; await fresh(); for (const w of "abc") H[w] = await A.T.accountHash(w);
    const turns = (l) => A.ev(`(localStorage.setItem("sagebrush-signed-in-turns", ${J(J(l))}), true)`), now = () => A.ev("Date.now()");
    const kept = async (...l) => { await fresh(); for (const [who, ...t] of l) await made(who, X, ...t); await A.T.asBefore(); };
    await kept(["a", "a1", "a2"], ["b", "b1"], ["a", "a3"]);
    const b = await looks("b", X), a = await looks("a", X), c = await looks("c", X);
    await A.T.opened("m", X); ok("HA-set-aside-none", (await A.T.aside("m")) === null, "…nor one whose versions all went to those who made them");
    ok("HA-before-mixed", has(b, "b1") && !["a1", "a2", "a3"].some((t) => has(b, t)) && ["a1", "a2", "a3"].every((t) => has(a, t)) && !has(a, "b1") && all(c).length === 0, "versions of two accounts in one history from before: each has those of its own time, whole", { b, a, c });
    // (the notes begin with b's turn: nothing says whose a's were)
    await kept(["a", "a1"], ["b", "b1"]);
    await A.ev(`(() => { const k = "sagebrush-signed-in-turns", l = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(l.slice(1))); return true; })()`);
    const gone = [await looks("b", X), await looks("a", X), await looks("c", X)], left = (await A.T.rows()).filter(([nb]) => nb === `place:machine:a:${X}`).length;
    ok("HA-before-unknown", has(gone[0], "b1") && !gone.some((l) => has(l, "a1")) && left > 0, "what nobody can be named for is set aside: nobody is shown it, and it's still there", { gone, left });
    await A.T.account("a"); await A.T.opened("m", X); await A.T.opened("n", Y); const said = [await A.T.aside("m"), await A.T.aside("n")]; await A.T.account("b"); said.push(await A.T.aside("m"));
    ok("HA-set-aside", said[0] === "Versions from before this update are kept, but not shown: there's no note of whose they are." && said[1] === null && said[2] === null, "TimeTravel of a notebook with such versions says that they are kept, of another one nothing, and neither does a page left open", said);
    await A.T.account("a"); await A.T.opened("m", "/q.ipynb"); const re = [await A.T.aside("m")];
    for (const [from, to] of [["/q.ipynb", X], [X, "/z.ipynb"], ["/z.ipynb", "/d/z.ipynb"], ["/d", "/e"]]) { await A.T.rename(from, to); await A.T.settled(); await sleep(60); re.push(await A.T.aside("m")); }
    await A.T.opened("m", "/q.ipynb"); await A.T.rename("/q.ipynb", "/w.ipynb"); await A.T.settled(); await sleep(60); re.push(await A.T.aside("m"));
    ok("HA-set-aside-renamed", re[0] === null && re.slice(1, 5).every((x) => x === said[0]) && re[5] === null, "one that is open and gets the name of such a notebook says it from then on, and so it does under every later name, its folder's too", re);
    // (turns that were joined, and two that may both have been: neither one's)
    for (const [id, l] of [["joined", (t) => [{ who: "*", from: 0, read: 0, to: t }, { who: H.a, from: t + 1, read: t + 1, to: null }]], ["several", (t) => [{ who: H.a, from: 0, read: 0, to: t }, { who: H.b, from: 0, read: t, to: t }, { who: H.a, from: t + 1, read: t + 1, to: null }]]]) {
      await kept(["a", "a1"]); await turns(l(await now())); await sleep(5); await A.T.account("a"); await made("a", X, "a2");
      const s = [await A.T.look(X), await looks("b", X), await looks("c", X)], still = (await A.T.rows()).filter(([nb]) => nb === `place:machine:a:${X}`).length;
      ok(`HA-before-${id}`, has(s[0], "a2") && !s.some((x) => has(x, "a1")) && still > 0, "a version of a time in which two accounts may have been in is set aside, and the rest goes on", { s, still });
    }
    // (renamed before it was ever opened again: what goes to whom is seen to first)
    await kept(["a", "a at x"], ["b", "b at x"]);
    await A.T.account("a"); await A.T.rename(X, Y); await A.T.settled(); await sleep(80);
    const ra = await A.T.look(Y), rb = await looks("b", Y);
    ok("HA-before-renamed", has(ra, "a at x") && !has(ra, "b at x") && has(rb, "b at x") && !has(rb, "a at x"), "one from before that is renamed: each account has its own of it under the new name", { ra, rb });
    await fresh(); await made("a", Y, "a at y"); await A.T.asBefore(); await made("a", X, "a at x"); await A.T.rename(X, Y); await A.T.settled(); await sleep(80);
    const over = await A.T.look(Y);
    ok("HA-before-renamed-over", has(over, "a at x") && !has(over, "a at y"), "…and it goes over what an earlier one of that name left, also from before", over);
  }
  for (const [id, P, Q] of [["text", "/n.md", "/o.md"], ["board", "/p.board.json", "/q.board.json"]]) { // ---- a text, a whiteboard
    const wrote = async (who, path, ...texts) => { if ((await A.T.ownerNow() ?? null) !== who) await A.T.account(who); await A.T.openText("t", path); for (const t of texts) await A.T.write("t", t); await A.T.closeText("t"); };
    const reads = async (who, path) => { if ((await A.T.ownerNow() ?? null) !== who) await A.T.account(who); return A.T.lookText(path); };
    await fresh(); await wrote("a", P, "a1"); await A.T.openText("m", P); await A.T.write("m", "a2"); await A.T.settled(); await A.T.hold(); await A.T.write("m", "a3"); await A.T.account("b"); await A.T.write("m", "late"); await A.T.openText("n", P); await A.T.write("n", "b1"); await A.T.free(); await A.T.settled(); await A.T.closeText("m"); await A.T.closeText("n");
    const b = await reads("b", P), a = await reads("a", P), everywhere = (await A.T.rows()).filter((r) => r[3].includes("late")).length;
    ok(`HA-${id}-write`, has(b, "b1") && !["a1", "a2", "a3"].some((t) => has(b, t)) && ["a1", "a2", "a3"].every((t) => has(a, t)) && !has(a, "b1"), "each account has its own versions, also what waited to be written as the account changed", { b, a });
    ok(`HA-${id}-late`, !everywhere && !has(a, "late") && !has(b, "late"), "…and what is typed in a page left open after that is in nobody's", { everywhere, a, b });
    // (typed first of all as another one is in already, in a page that hasn't heard it)
    await fresh(); await A.T.account("a"); await A.T.openText("m", P); await A.T.account("b"); await A.T.write("m", "late"); await A.T.closeText("m");
    const first = [await reads("b", P), await reads("a", P)];
    ok(`HA-${id}-late-first`, !first.some((l) => has(l, "late")), "…also the first thing typed there", first);
    // (typed just before the account changed: a version half a second later, and the one's who typed it)
    await fresh(); await A.T.account("a"); await A.T.openText("m", P); await A.T.write("m", "a1"); await A.T.typeText("m", "a2"); await A.T.account("b"); await sleep(600); await A.T.closeText("m");
    const just = [await reads("b", P), await reads("a", P)];
    ok(`HA-${id}-just-before`, !has(just[0], "a1") && !has(just[0], "a2") && has(just[1], "a2"), "what was typed just before the account changed is the one's who typed it", just);
    // (opened with nobody signed in, and the account that typed is out again before TimeTravel's program has come)
    gate = Promise.withResolvers(); await fresh(); await A.T.openText("m", P, "?waits"); await A.T.account("a"); await A.T.write("m", "a1"); await A.T.account("b"); gate.resolve(); await A.T.closeText("m"); await A.T.settled();
    const loading = [await reads("b", P), await reads("a", P)];
    ok(`HA-${id}-loading`, !has(loading[0], "a1") && has(loading[1], "a1"), "typed while TimeTravel was still loading, and the account changed before it had: the one's who typed it", loading);
    await fresh(); await wrote(null, P, "n1"); await A.T.account("a"); await A.T.account(null); const nobody = await reads(null, P), nb = await reads("b", P), na = await reads("a", P);
    ok(`HA-${id}-nobody`, !has(nobody, "n1") && !has(nb, "n1") && has(na, "n1"), "what was made with nobody signed in is the next account's", { nobody, nb, na });
    await fresh(); await wrote(null, P, "n1"); await A.T.leaveSnapshot(P); const shots = [await A.T.snapshots(P)], given = await reads("a", P); shots.push(await A.T.snapshots(P));
    ok(`HA-${id}-nobody-snapshot`, has(given, "n1") && J(shots) === "[1,0]", "…and no snapshot with its text stays under nobody's name", { shots, given });
    // (one made from the other, and each another account's)
    // (`held`: another tab is at the files all that while, so the first is written only after both were in)
    for (const held of [false, true]) {
      await fresh(); await A.T.openText("m", P); if (held) await A.T.hold(); await A.T.write("m", "n1"); await sleep(150); await A.T.account("a"); await A.T.account(null); if (held) await A.T.free(); await A.T.write("m", "n1 and n2"); await sleep(150); await A.T.closeText("m");
      const pb = await reads("b", P), pa = await reads("a", P);
      ok(`HA-${id}-parted${held ? "-held" : ""}`, J(pb.at(-1)) === J(id === "text" ? ["n1 and n2"] : ["n1 and n2", "beside it"]) && !pb.some((v) => v[0] === "n1") && has(pa, "n1") && !has(pa, "n2"), "versions made one from the other that go to two accounts: each has its own, whole, whenever they are written", { pb, pa });
    }
    await fresh(); await wrote("a", P, "a1", "a2"); await wrote("b", P, "b1"); await wrote("a", P, "a3"); await A.T.asBefore();
    const mb = await reads("b", P), ma = await reads("a", P), mc = await reads("c", P);
    ok(`HA-${id}-before-mixed`, has(mb, "b1") && !["a1", "a2", "a3"].some((t) => has(mb, t)) && ["a1", "a2", "a3"].every((t) => has(ma, t)) && !has(ma, "b1") && !mc.length, "versions of two accounts in one history from before: each has those of its own time, whole", { mb, ma, mc });
    await fresh(); await wrote("b", P, "b at p"); await wrote("a", P, "a at p"); await wrote("a", Q, "a at q"); await A.T.hold(); await A.T.rename(P, Q); await A.T.account("b"); await A.T.free(); await A.T.settled(); await sleep(80);
    const rq = await reads("b", Q), ra = await reads("a", Q);
    ok(`HA-${id}-rename`, has(rq, "b at p") && !has(rq, "a at p") && has(ra, "a at p") && !has(ra, "a at q") && !has(ra, "b at p"), "renamed: each account's own goes along", { rq, ra });
  }
  await again();
}

/** Many of these in any order: two tabs, three accounts and nobody, writes, clears and renames that wait, pages left open and
 *  loaded again. What is seen at the end is each one's own, and all of it. */
async function any(tabs, seed) {
  let s = seed * 2654435761 % 4294967296;
  const rnd = (n) => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; }, pick = (l) => l[rnd(l.length)];
  const url = site(), log = [];
  for (const t of tabs) await t.go(url);
  let who = null, held = null, n = 0, books = 0, names = 3;
  const paths = ["/p0.ipynb", "/p1.ipynb", "/p2.ipynb"], open = new Map(), ins = [], texts = new Map();
  /** whose may be under a name, ever: a rename there by one of those is over what they had */
  const ever = new Map(paths.map((p) => [p, new Set()]));
  const say = (...a) => log.push(a.join(" "));
  /** a clear that waits takes what is written meanwhile too */
  let clears = [];
  /** …and a rename under way takes along what is typed meanwhile under the old name, in a tab that isn't told */
  let going = [];
  const next = (m) => ins.find((x) => x.id !== null && x.n > m)?.id;
  const along = (path) => { const l = new Set([path]); for (const [from, to] of going) if (l.has(from)) l.add(to); return l; };
  const settle = async () => { const done = going.length; clears = []; if (held) { await held.T.free(); held = null; } for (let i = 0; i < 2; i++) { for (const t of tabs) await t.T.settled(); await sleep(40); } going.splice(0, done); for (const x of texts.values()) x.waits = false; };
  const as = async (id, t = pick(tabs)) => {
    say("account", id); await t.T.account(id); who = id;
    // (a tab may read the storage a moment later)
    for (const x of tabs) while ((await x.T.ownerNow() ?? null) !== id) await sleep(2);
    ins.push({ id, n });
  };
  for (let i = 0; i < 90; i++) {
    const t = pick(tabs), mine = [...open].filter(([, b]) => b.t === t), r = rnd(100);
    if (r < 14) { const id = pick(["a", "b", "c", null].filter((x) => x !== who)); await as(id, t); }
    else if (r < 32 && open.size < 6) { const k = `k${books++}`, path = pick(paths); say(tabs.indexOf(t), "open", k, path, who); await t.T.open(k, path); ever.get(path).add(who); open.set(k, { t, path, of: who }); if (rnd(2)) await sleep(rnd(60)); }
    else if (r < 72 && mine.length) {
      const now = mine.filter(([, b]) => b.of === null || b.of === who), [k, b] = pick(now.length && rnd(5) ? now : mine), text = `t${n++}`;
      if (b.of === null) { b.of = who; ever.get(b.path).add(who); }
      say(tabs.indexOf(t), "type", k, b.path, text, b.of, who); await t.T.type(k, text);
      const paths = along(b.path);
      // (`right`: under which name it may be: one, but where a rename and what it was typed in, in another tab, weren't in order)
      texts.set(text, { right: new Set(paths), waits: true, of: b.of, late: b.of !== who, n: n - 1, k, paths, t, maybe: clears.some((c) => paths.has(c.path) && (c.of === b.of || b.of === null)) }); ever.get(b.path).add(b.of);
      await sleep(2 + rnd(8));
    } else if (r < 77 && mine.length) { const [k] = pick(mine); say("close", k); await t.T.close(k); open.delete(k); }
    else if (r < 83) { if (held) { say("free"); await held.T.free(); held = null; } else { say("hold"); await t.T.hold(); held = t; } }
    else if (r < 85 && mine.length) {
      // (their own of that notebook goes, and no other's)
      const [k, b] = pick(mine);
      if (b.of === who) { say("clear", k, b.path, b.of); clears.push({ path: b.path, of: b.of }); await t.ev(`(T.clear(${J(k)}), true)`); for (const x of texts.values()) if ((x.of === b.of || x.of === null) && x.paths.has(b.path)) x.maybe = true; }
      // (nobody's page may hear of an account as that is done)
      if (b.of === null) { await t.T.close(k); open.delete(k); }
    } else if (r < 92) {
      // (a file that another tab is renaming isn't there to be renamed here too)
      const here = paths.filter((p) => !going.some(([f, , by]) => f === p && by !== t));
      if (!here.length) continue;
      const from = pick(here), theirs = paths.filter((p) => p !== from && !ever.get(p).has(who) && !ever.get(p).has(null)), to = rnd(3) && theirs.length ? pick(theirs) : `/p${names++}.ipynb`;
      // (in this tab one open of another account's stays as it is, and one that nobody told goes on under its old name)
      say(tabs.indexOf(t), "rename", from, to, who); await t.T.rename(from, to); going.push([from, to, t]);
      if (!paths.includes(to)) { paths.push(to); ever.set(to, new Set()); }
      // (its own of that name goes along, and another's unless that one has one of the new name; nobody's may be somebody's by then)
      for (const x of texts.values()) if (x.right.has(from)) {
        const of = x.of ?? next(x.n) ?? null, sure = (of === null ? !ever.get(to).size : of === who || !(ever.get(to).has(of) || ever.get(to).has(null))) && (x.t === t || !x.waits);
        x.right.add(to); if (sure) x.right.delete(from);
      }
      for (const w of ever.get(from)) ever.get(to).add(w);
      for (const x of texts.values()) if (x.paths.has(from)) x.paths.add(to);
      for (const [, b] of open) if (b.t === t && b.path === from) { b.path = to; ever.get(to).add(b.of); }
      ever.get(to).add(who);
    } else if (r < 94 && held !== t) {
      // (what still waited in that page goes with it, as at any reload)
      say(tabs.indexOf(t), "reload"); const waits = held !== null; if (!waits) await settle();
      if (waits) for (const x of texts.values()) if (x.t === t) x.maybe = true;
      for (const [k, b] of open) if (b.t === t) open.delete(k);
      await t.go(url);
    } else { say("wait"); await sleep(rnd(120)); if (!held && rnd(2)) await settle(); }
  }
  await settle();
  // (what was made with nobody signed in: the next account's that came)
  const wrong = [], seen = new Map(), last = [null, "a", "b", "c"];
  for (const v of last) {
    if (v !== who) await as(v, tabs[0]);
    const l = seen.set(v, new Map()).get(v);
    for (const p of paths) {
      const got = await tabs[0].T.look(p);
      if (typeof got === "string") wrong.push(`${v} at ${p}: ${got}`);
      else for (const x of got) for (const t of x) l.set(t, (l.get(t) ?? new Set()).add(p));
      if (typeof got !== "string") for (const x of got) for (const t of x) { const m = texts.get(t) ?? { right: new Set(), late: 'unknown', of: null, n: 0 }, of = m.of ?? next(m.n) ?? null; if (m.late) wrong.push(`${v} sees ${t}, typed in a page left open`); else if (of !== v && (m.of !== null || x.length === 1)) wrong.push(`${v} sees ${t}, of ${of}, at ${p}`); }
    }
  }
  for (const [t, m] of texts) { const of = m.of ?? next(m.n) ?? null; if (!m.late && !m.maybe && of !== null && !seen.get(of).has(t)) wrong.push(`${t}, of ${of}, made at ${[...m.paths][0]}, is lost`); }
  // (it may be under another one too: a version typed later in a tab that wasn't told has all that its notebook had)
  for (const [v, l] of seen) for (const [t, at] of l) { const m = texts.get(t); if (m && !m.maybe && (m.of ?? next(m.n) ?? null) === v && ![...at].some((p) => m.right.has(p))) wrong.push(`${t}, seen by ${v}, is at ${[...at]}, not at ${[...m.right]}`); }
  ok(`HA-any-${seed}`, !wrong.length, `${texts.size} versions in any order (${[...texts.values()].filter((x) => !x.late && !x.maybe).length} to find): everyone's own, and all of it`, wrong.slice(0, 6));
  if (wrong.length && process.env.LOG) console.log(log.join("\n"), "\n" + (await tabs[0].T.rows()).map((r) => r.join(" ").replace("place:machine:a:", "")).join("\n"));
}

// Compare all the stored texts with a separate list after every action. A sleep misses the Clear message altogether.
// The workspace keeps its old versions even as TimeTravel forgets them. Each edit uses a fresh word.
async function orders(A, B, seeds) {
  const url = site();
  for (const t of [A, B]) {
    await t.go(url);
    await t.ev('window.BroadcastChannel = undefined');
  }
  for (const seed of seeds) {
    let s = seed, i = 0;
    const rnd = (n) => Math.floor(((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * n);
    const key = 'file:r' + seed + ':text', file = [], said = [];
    let want = [];
    const write = () => {
      const t = Date.now(), text = 'v' + seed + '_' + (++i);
      if (file.length) Object.assign(file.at(-1), { id: i - 1, t, stays: undefined });
      file.push({ t, text, by: { elsewhere: true, at: t }, stays: true });
      want.push(text);
    };
    write();
    for (const t of [A, B]) await t.T.beginTab(key, file);
    let bad;
    for (let j = 0; j < 18; j++) {
      const [a, b] = rnd(2) ? [A, B] : [B, A], way = j === 0 ? 0 : j === 1 ? 3 : rnd(7);
      said.push([a === A ? "A" : "B", way]);
      if (way < 2) { write(); await a.T.stepTab("edit", file); }
      else if (way === 2) { await a.T.stepTab("close", file); await a.T.beginTab(key, file); }
      else if (way === 3 || way === 4) {
        // A refresh asked for when the file had its former text, its result held until after another save and clear.
        const late = { text: file.at(-1).text, asked: Date.now() };
        if (way === 3) { write(); await b.T.stepTab("edit", file); }
        want = want.slice(-1);
        await b.T.versionsOf(key, want[0], i - 1);
        if (way === 3) await a.T.stepTab("read", file, late);
      } else if (way === 5) await a.T.stepTab("show", file);
      else { write(); await a.T.stepTab("read", file); }
      const got = await b.T.versionsOf(key);
      if (J(got) !== J(want)) { bad = { want, got, said }; break; }
    }
    for (const t of rnd(2) ? [A, B] : [B, A]) await t.T.stepTab("close", file);
    const got = await A.T.versionsOf(key);
    ok("HA-clear-" + seed, !bad && J(got) === J(want), "all and only versions since the last clear, including after both tabs close", bad ?? { want, got, said });
  }
}

let code = 1;
try {
  const first = (await targets()).find((x) => x.type === "page"), A = await tab(first.webSocketDebuggerUrl);
  const { result } = await A.send("Target.createTarget", { url: "about:blank" }), B = await tab((await targets()).find((x) => x.id === result.targetId).webSocketDebuggerUrl);
  if (!process.env.CLEAR_SEEDS) {
    if (!process.env.SEEDS) await cases(A, B);
    for (const seed of (process.env.SEEDS ?? "1,2,3,4").split(",")) await any([A, B], Number(seed));
  }
  await orders(A, B, (process.env.CLEAR_SEEDS ?? "1,2,3,4").split(",").map(Number));
  ok("HA-quiet", !thrown.length, "nothing thrown in the pages", thrown.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 900));
} finally {
  chrome.kill("SIGKILL"); server.stop(true);
  await sleep(200);
  for (const d of [profile, out]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
