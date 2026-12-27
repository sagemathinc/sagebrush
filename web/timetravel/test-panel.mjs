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
writeFileSync(entry, `export * from ${JSON.stringify(join(import.meta.dir, "test-long-history.page.ts"))}; export { panel } from ${JSON.stringify(join(import.meta.dir, "panel.ts"))};`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", define: { __SB_TEST_HOOKS__: "true" } });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
const code = await built.outputs[0].text();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (new URL(req.url).pathname === "/page.js" ? new Response(code, { headers: { "content-type": "text/javascript" } })
  : new Response("<!doctype html><meta charset=utf-8><title>panel test</title>", { headers: { "content-type": "text/html" } })) });

/** On the page: 40 versions with a snapshot every few, opened from the last; each step back waits for `R.go()`. */
async function page() {
  const M = await import("/page.js"), db = await M.openHistoryDb(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
  window.start = async (key) => {
    const first = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init();
    for (let i = 0; i < 40; i++) { first.came(`text ${i} of this`, {}); await first.h.snapping; }
    await first.h.store.appending; await first.h.snapping; await first.close();
    const log = await new M.TextLog(M, new M.IdbPatchStore(db, key)).init(), read = log.h.store.loadFrom.bind(log.h.store), R = (window.R = { wrote: [], held: 0, broken: false, earlier: log.earlier() });
    let gate = Promise.withResolvers();
    log.h.store.loadFrom = async (o) => { R.held++; await gate.promise; if (R.broken) throw new Error("the database is closed"); return read(o); };
    const p = M.panel(log, { name: "x.md", text: () => log.head(), place: (x) => document.body.append(x), shown() {}, may: () => true, revert: (x) => { R.wrote.push(x); }, say() {} }, { key, why: () => "", close() {} });
    p.show(true); await sleep(50);
    const q = (s) => document.querySelector(s), slider = q(".tt-bar input"), revert = [...document.querySelectorAll(".tt-bar button")].find((b) => /^Revert/.test(b.textContent));
    R.look = (v) => q(`[data-view=${v}]`).click();
    R.to = (n) => { slider.value = String(n); slider.dispatchEvent(new Event("input")); };
    R.go = async () => { gate.resolve(); await sleep(300); gate = Promise.withResolvers(); };
    R.now = () => ({ info: q(".tt-info").textContent.split(" · ")[0], text: q(".tt-body").textContent, off: revert.disabled });
    /** (as somebody who had it under the finger already: a click on a button that is off does nothing) */
    R.press = () => { const n = R.wrote.length; revert.click(); return R.wrote[n] ?? null; };
    R.end = async () => { p.close(); await log.close(); q(".tt-panel")?.remove(); };
    return R.earlier;
  };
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

  // ---- "Changes" of the first one there is: what it was made on is read for it
  let e = await ev(`window.start("file:a:text")`);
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
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { chrome.kill("SIGKILL"); await Bun.sleep(200); server.stop(true); rmSync(profile, { recursive: true, force: true }); }
console.log(`${count} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
