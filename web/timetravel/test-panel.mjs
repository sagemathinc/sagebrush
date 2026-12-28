// ci: web-runner order=414 runner=bun chrome
// The TimeTravel panel of a file (web/timetravel/panel.ts) while an earlier part of a long history is read, with the read held
// back: "Revert to this version" gives the version that is on the screen, or nothing.
//   CHROME=google-chrome bun web/timetravel/test-panel.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const profile = mkdtempSync(join(tmpdir(), "sb-tt-panel-")), entry = join(profile, "page.ts");
writeFileSync(entry, `export * from ${JSON.stringify(join(import.meta.dir, "test-long-history.page.ts"))}; export { tellHistory } from ${JSON.stringify(join(import.meta.dir, "../notebook/stores.js"))}; export { panel } from ${JSON.stringify(join(import.meta.dir, "panel.ts"))};`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", define: { __SB_TEST_HOOKS__: "true" } });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
const code = await built.outputs[0].text();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (new URL(req.url).pathname === "/page.js" ? new Response(code, { headers: { "content-type": "text/javascript" } })
  : new Response("<!doctype html><meta charset=utf-8><title>panel test</title>", { headers: { "content-type": "text/html" } })) });

/** On the page: 40 versions with a snapshot every few, opened from the last; each step back waits for `R.go()`. */
async function page() {
  const M = await import("/page.js"), db = await M.openHistoryDb(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
  window.start = async (key, more = {}) => {
    const first = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init();
    for (let i = 0; i < 40; i++) { first.came(`text ${i} of this`, i === 39 ? { author: { kind: "agent", actor: "agent:writer", label: "Writer", place: "paired", person: null } } : {}); await first.h.snapping; }
    await first.h.store.appending; await first.h.snapping; await first.close();
    const log = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init(), read = log.h.store.loadFrom.bind(log.h.store), R = (window.R = { wrote: [], held: 0, broken: false, earlier: log.earlier() });
    let gate = Promise.withResolvers();
    log.h.store.loadFrom = async (o) => { R.held++; await gate.promise; if (R.broken) throw new Error("the database is closed"); return read(o); };
    const p = M.panel(log, { name: "x.md", text: () => log.head(), place: (x) => document.body.append(x), shown() {}, may: () => true, revert: (x) => { R.wrote.push(x); }, say() {}, ...more }, { key, why: () => "", close() {} });
    p.show(true); await sleep(50);
    const q = (s) => document.querySelector(s), slider = q(".tt-bar input"), revert = [...document.querySelectorAll(".tt-bar button")].find((b) => /^Revert/.test(b.textContent));
    R.look = (v) => q(`[data-view=${v}]`).click();
    R.to = (n) => { slider.value = String(n); slider.dispatchEvent(new Event("input")); };
    R.go = async () => { gate.resolve(); await sleep(300); gate = Promise.withResolvers(); };
    R.now = () => ({ info: q(".tt-info").textContent.split(" · ")[0], text: q(".tt-body").textContent, off: revert.disabled });
    /** (as somebody who had it under the finger already: a click on a button that is off does nothing) */
    R.press = () => { const n = R.wrote.length; revert.click(); return R.wrote[n] ?? null; };
    R.end = async () => { p.close(); await log.close(); q(".tt-panel")?.remove(); };
    R.waiting = () => {
      // As when the worker hasn't returned the document yet, but the list is here.
      const read = log.textAt.bind(log), at = log.versions().at(-2).time;
      log.textAt = (t) => t === at ? undefined : read(t);
      R.to(38);
      const wait = { ...R.now(), visible: q(".tt-body").checkVisibility({ visibilityProperty: true }), wrote: R.press() };
      log.textAt = read;
      p.draw();
      return { wait, ready: { ...R.now(), visible: q(".tt-body").checkVisibility({ visibilityProperty: true }), wrote: R.press() } };
    };
    R.late = async () => {
      const other = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init();
      await sleep(20);
      const edit = other.h.commit(other.h.committed().set({ type: "text", text: "other tab" }));
      await sleep(25);
      await log.came("from here", {}); await log.came("latest", {});
      R.to(40); R.look("changes");
      const before = R.now();
      M.tellHistory(key, edit);
      await sleep(60);
      const after = R.now(), wrote = R.press();
      await other.close();
      return { before, after, wrote };
    };
    /** The one before the last two chosen, and then every version forgotten in another tab, which goes on with these. */
    R.gone = async (texts) => {
      log.h.store.loadFrom = read;
      const other = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init(), channel = new BroadcastChannel("sagebrush-history");
      const told = async (n) => { await other.h.store.appending; channel.postMessage({ from: "another tab", id: key, clear: true }); for (let i = 0; i < 100 && !R.now().info.endsWith(` of ${n}`); i++) await sleep(20); return R.now(); };
      R.to(37);
      const was = R.now();
      await other.clear("cleared");
      const left = await told(1);
      let base = "cleared";
      for (const t of texts) { await sleep(10); await other.typed(t, base); base = t; }
      const now = await told(texts.length + 1), wrote = R.press();
      await other.close(); channel.close();
      return { was, left, now, wrote };
    };
    /** The one before the last two chosen; every version forgotten in another tab, which makes that one again, and `n` more after it. */
    R.pages = async (n) => {
      log.h.store.loadFrom = read;
      const other = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init(), channel = new BroadcastChannel("sagebrush-history");
      R.to(37);
      const was = R.now();
      await other.clear("cleared");
      let base = "cleared";
      for (const t of [was.text, ...Array.from({ length: n }, (_, i) => `later ${i}`)]) { await other.typed(t, base); base = t; }
      await other.h.store.appending; await other.h.snapping;
      channel.postMessage({ from: "another tab", id: key, clear: true });
      for (let i = 0; i < 500 && !(/^Version/.test(R.now().info) && R.now().info.endsWith(` of ${n + 2}`)); i++) await sleep(20);
      const now = R.now(), wrote = R.press();
      await other.close(); channel.close();
      return { was, now, wrote };
    };
    return R.earlier;
  };
  /** What shows a board or a space as it was, a while after it's asked to (`drawn()`); never one asked for before another. */
  window.slowLook = () => { const el = document.createElement("div"); let nth = 0; return { el, end() { el.remove(); }, show(t) { const n = ++nth; return new Promise((ok) => { const f = () => { if (n === nth) { el.textContent = t; ok(!window.broken); } }; if (window.slow) (window.late ??= []).push(f); else f(); }); } }; };
  window.drawn = async () => { for (const f of (window.late ?? []).splice(0)) f(); await sleep(20); };
  return true;
}

const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let count = 0, failed = 0;
const ok = (c, what, detail) => { count++; if (!c) failed++; console.log((c ? "ok   " : "FAIL ") + what + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); };
try {
  const port = await devtoolsPort(profile);
  let its;
  for (let i = 0; i < 300 && !its; i++) { its = (await (await fetch(`http://127.0.0.1:${port}/json`)).json().catch(() => [])).find((x) => x.type === "page"); if (!its) await Bun.sleep(100); }
  const ws = new WebSocket(its.webSocketDebuggerUrl), waits = new Map();
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waits.get(m.id)?.(m); waits.delete(m.id); };
  let n = 0;
  const send = (method, params) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => no(new Error(method + " timed out")), 60_000); waits.set(id, (m) => { clearTimeout(t); ok(m.result ?? m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 100 && (await ev("document.title").catch(() => "")) !== "panel test"; i++) await Bun.sleep(50);
  await ev(`(${page})()`);

  await ev('window.start("file:waiting:text")');
  const { wait, ready } = await ev("R.waiting()");
  ok(/^Loading/.test(wait.info) && wait.off && !wait.visible && wait.wrote === null && ready.visible && ready.info === "Version 39 of 40" && ready.text === "text 38 of this" && ready.wrote === ready.text, "a selection still on its way never labels the previous text as its own, then shows and reverts to the requested text", { wait, ready });
  await ev("R.end()");

  await ev('window.start("file:late:text")');
  const late = await ev("R.late()");
  ok(late.before.info === "Version 41 of 42" && late.after.info === "Version 42 of 43" && late.after.text.includes("- other tab") && late.wrote === "from here", "an earlier edit arrives while Changes is open: it compares with that edit, and Revert still gives the selected version", late);
  await ev("R.end()");

  const j = await ev('window.start("file:bad:text")');
  const broken = await ev(`(R.broken = true, R.to(${j}), R.look("changes"), R.go().then(() => ({ ...R.now(), all: document.querySelector(".tt-info").textContent })))`);
  ok(/couldn't be read/.test(broken.all) && broken.info === `Version ${j + 1} of 40` && broken.text === `text ${j} of this` && !broken.off, "Changes can't read the preceding version: it says so, without comparing against an empty file", broken);
  await ev("R.end()");

  // ---- a board's look, which takes a while: nothing is reverted to that isn't on the screen
  await ev('window.start("file:look:text", { board: window.slowLook })');
  const newest = await ev("R.now()"), asked = await ev('(window.slow = true, R.to(37), { ...R.now(), wrote: R.press() })'), next = await ev('(R.to(36), { ...R.now(), wrote: R.press() })');
  const shown = await ev('drawn().then(() => ({ ...R.now(), wrote: R.press() }))');
  ok(newest.text === "text 39 of this" && asked.info === "Version 38 of 40" && asked.off && asked.wrote === null && next.off && next.wrote === null, "a board that isn't drawn yet can't be reverted to", { newest, asked, next });
  ok(shown.info === "Version 37 of 40" && shown.text === "text 36 of this" && !shown.off && shown.wrote === shown.text, "…once it is, that one can", shown);
  const failed = await ev('(window.broken = true, R.to(30), drawn().then(() => ({ ...R.now(), wrote: R.press() })))'), mended = await ev('(window.broken = false, R.to(29), drawn().then(() => ({ ...R.now(), wrote: R.press() })))');
  ok(failed.info === "Version 31 of 40" && failed.off && failed.wrote === null && !mended.off && mended.wrote === "text 29 of this", "…and one that can't be drawn stays one that can't be reverted to; the next can again", { failed, mended });
  await ev("(window.slow = false, R.end())");

  // ---- the version chosen is further back than what is read again
  await ev('window.start("file:pages:text")');
  const pages = await ev("R.pages(360)");
  ok(pages.now.info === "Version 2 of 362" && pages.now.text === pages.was.text && pages.wrote === pages.was.text, "the version chosen was made again in another tab, 360 before the last: it's found there, and shown", pages);
  await ev("R.end()");

  // ---- "Changes" of the first one there is: what it was made on is read for it
  let e = await ev(`window.start("file:a:text")`);
  const who = await ev('document.querySelector(".tt-info").textContent');
  ok(who.includes("changed by Writer") && !who.includes("undefined"), "a paired agent has a name but no host name", who);
  const near = await ev(`(R.look("changes"), R.to(${e} + 2), R.now())`), held = await ev(`(R.to(${e}), { ...R.now(), wrote: R.press(), held: R.held })`);
  ok(e > 12 && near.info === `Version ${e + 3} of 40` && !near.off && near.text.includes(`text ${e + 2} of this`), "the changes of a version are shown", [e, near]);
  ok(held.held === 1 && held.text === near.text && held.off && held.wrote === null && /^Loading/.test(held.info), "to the first one that is here, while the one before it is read: Revert is off, and gives nothing", held);
  const came = await ev(`R.go().then(() => ({ ...R.now(), wrote: R.press() }))`);
  ok(came.info === `Version ${e + 1} of 40` && !came.off && came.text.includes(`text ${e} of this`) && came.wrote === `text ${e} of this`, "…once it's shown, Revert gives that one", came);
  await ev("R.end()");

  // ---- the slider moved again before the first step is read
  e = await ev(`window.start("file:b:text")`);
  const top = await ev(`R.now()`), two = await ev(`(R.to(${e} - 2), R.to(0), { ...R.now(), wrote: R.press() })`);
  ok(top.text === "text 39 of this" && two.text === top.text && two.off && two.wrote === null, "dragged back twice: what was shown stays, and Revert is off", [top, two]);
  const last = await ev(`R.go().then(() => ({ ...R.now(), wrote: R.press() }))`);
  ok(last.info === "Version 1 of 40" && last.text === "text 0 of this" && last.wrote === "text 0 of this", "…and the last one asked for is shown, without another touch", last);
  await ev("R.end()");

  // ---- a step that can't be read
  await ev(`window.start("file:c:text")`);
  const bad = await ev(`(R.broken = true, R.to(0), R.go().then(() => ({ ...R.now(), all: document.querySelector(".tt-info").textContent, wrote: R.press() })))`);
  ok(/couldn't be read/.test(bad.all) && bad.info === "Version 40 of 40" && bad.text === "text 39 of this" && (bad.wrote === null || bad.wrote === bad.text), "a step that can't be read: it's said, with the version that is shown", bad);
  await ev("R.end()");

  // ---- the version chosen has gone: every one was forgotten in another tab, which goes on
  await ev('window.start("file:gone:text")');
  const again = await ev('R.gone(["text 37 of this", "after"])');
  await ev("R.end()"); await ev('window.start("file:gone2:text")');
  const nearest = await ev('R.gone(["x", "y"])');
  await ev("R.end()");
  ok(again.was.text === "text 37 of this" && again.left.info === "Version 1 of 1" && again.left.text === "cleared", "the version chosen has gone, and there's one: that is shown", again);
  ok(again.now.info === "Version 2 of 3" && again.now.text === "text 37 of this", "…one that says the same is made after that: that is shown", again);
  ok(nearest.now.info === "Version 1 of 3" && nearest.now.text === "cleared" && nearest.wrote === "cleared", "…none that does: the nearest one in time, not the newest, and Revert gives that", nearest);
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { chrome.kill("SIGKILL"); await Bun.sleep(200); server.stop(true); rmSync(profile, { recursive: true, force: true }); }
console.log(`${count} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
