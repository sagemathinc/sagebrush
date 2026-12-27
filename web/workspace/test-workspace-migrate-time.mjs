// ci: web-runner order=460 runner=bun chrome solo
// The migrator moving the largest file a page can have kept the old way
// (200 MB: maxFileBytes) without freezing the page (design/capabilities.md
// §2b; the hardening review's requirement): a workspace as version 1 made it, with one
// such file, opened by this version and migrated, while the page measures
// its longest task (PerformanceObserver "longtask") and how late a 10 ms
// timer fires.  Each must stay under its limit: MAX_MS (1000 ms), or, on a
// machine slower than that allows for, a multiple of a calibration measured
// in the same page first: TASK_RATIO for the longest task, LATE_RATIO for the
// timer.  The calibration is the migrator's own kind of work, a fixed 64 MiB
// value written to and read back from IndexedDB (whose serialization makes
// the migration's long tasks), its longest task measured the same way, the
// best of three; so it scales with the machine as the migration does, whatever
// the CPU family.  A first version timed a memory copy instead, and its ratio
// to the migration differed by machine type (about 3x on AMD, 7.4x on an
// n2 Xeon), so it was dropped.  On e2-standard-4 a sound migrator's longest
// task took 925-1194 ms and failed the old fixed 1000 ms limit twice (Dec 3
// 2026).  longest / calibration, measured unthrottled and under CPU throttling
// (Emulation.setCPUThrottlingRate): 3.2-3.6 on an AMD EPYC, about 6.1 on an
// n2 Xeon.  The ratio still depends on the CPU family, so the multiples cover
// the larger with about 30% margin (8 for the task, 9 for the timer).  Without
// that margin, an e2 run at its observed 1194 ms would still fail.  The cost:
// on AMD a move doing three extra synchronous copies of the file (7.3-7.9x)
// now passes; one that stops yielding or does several times the work still
// fails on every shape.  A failure on time alone gets one fresh attempt, calibrated again: a load spike between
// the calibration and the measure passes the second time, and a slow migrator fails both (each one printed).
// THROTTLE=N runs it under N-fold CPU throttling.  The figures are printed.
//   CHROME=google-chrome bun web/workspace/test-workspace-migrate-time.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort } from "../test-port.mjs";

const MAX_MS = Number(process.env.MAX_MS) || 1000;
const TASK_RATIO = 8, LATE_RATIO = 9;
const here = fileURLToPath(new URL(".", import.meta.url)); // (not .pathname: a space in the path stays %20 there)
const site = mkdtempSync(join(tmpdir(), "sb-ws-time-site-"));
// (a build that fails, whether Bun.build throws (bun 1.4.4 on an unresolved import, its error printed as before) or
// reports it, removes the site directory before exiting 1: the finally below covers only the migration)
let built;
try {
  built = await Bun.build({ entrypoints: [join(here, "index.ts")], outdir: site, naming: "ws.js", target: "browser", format: "esm" });
} catch (e) {
  rmSync(site, { recursive: true, force: true });
  throw e;
}
if (!built.success) {
  console.error(built.logs.join("\n"));
  rmSync(site, { recursive: true, force: true });
  process.exit(1);
}
const SIZE = 200 * 2 ** 20;
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>migration time</title><script type="module">
import * as W from "./ws.js";
const raw = (db, store, op, ...a) => new Promise((ok, no) => { const tx = db.transaction(store, op === "put" ? "readwrite" : "readonly"); const r = tx.objectStore(store)[op](...a); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
window.setup = async (k) => {
  const NAME = "ws-time-" + k, MAIN = "main-time-" + k;
  await new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result, e = db.createObjectStore("entries", { keyPath: "path" });
      e.createIndex("byRef", ["kind", "ref"]);
      db.createObjectStore("boards", { keyPath: "id" });
      db.createObjectStore("trash");
      db.createObjectStore("ops", { keyPath: "seq", autoIncrement: true });
      const v = db.createObjectStore("versions", { keyPath: "id", autoIncrement: true });
      v.createIndex("byFile", ["fid", "t"]);
      v.createIndex("byTime", "t");
      db.createObjectStore("versionBytes");
      db.createObjectStore("meta");
    };
    r.onsuccess = () => { const db = r.result, tx = db.transaction("entries", "readwrite"); tx.objectStore("entries").put({ path: "/big.bin", kind: "file", ref: "/big.bin", size: ${SIZE}, rev: 0, fid: "b000000000000000", created: 1, updated: 1 }); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); };
    r.onerror = () => no(r.error);
  });
  const w = await W.Workspace.open({ name: NAME, mainName: MAIN });
  const b = new Uint8Array(${SIZE});
  for (let j = 0; j < b.length; j += 4096) b[j] = j & 255;
  await raw(w.main, "files", "put", b, "/big.bin");
  w.close();
  return true;
};
window.measure = async (k) => {
  const NAME = "ws-time-" + k, MAIN = "main-time-" + k;
  const w = await W.Workspace.open({ name: NAME, mainName: MAIN });
  let longest = 0, late = 0, tasks = 0;
  const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) { tasks++; longest = Math.max(longest, e.duration); } });
  try { po.observe({ type: "longtask", buffered: false }); } catch {}
  let last = performance.now();
  const iv = setInterval(() => { const now = performance.now(); late = Math.max(late, now - last - 10); last = now; }, 10);
  const t0 = performance.now();
  await W.startMigrator(w);
  const ms = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 100));
  clearInterval(iv);
  po.disconnect();
  const e = await w.stat("/big.bin"), st = await W.migrationState(w);
  w.close();
  return { longest: Math.round(longest), late: Math.round(late), tasks, ms: Math.round(ms), migrated: !!e.migrated, done: !!st.done };
};
// (the calibration: the migrator's own kind of work, a fixed 64 MiB value written to and read back from IndexedDB
// in a scratch database, its longest task measured as the migration's is; the best of three; see the header)
window.calibrate = async () => {
  const db = await new Promise((ok, no) => { const r = indexedDB.open("ws-time-cal", 1); r.onupgradeneeded = () => r.result.createObjectStore("c"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const b = new Uint8Array(64 * 2 ** 20);
  for (let j = 0; j < b.length; j += 4096) b[j] = j & 255;
  const best = [];
  for (let k = 0; k < 3; k++) {
    let longest = 0;
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longest = Math.max(longest, e.duration); });
    try { po.observe({ type: "longtask", buffered: false }); } catch {}
    await raw(db, "c", "put", b, "k" + k);
    const back = await raw(db, "c", "get", "k" + k);
    if (!(back instanceof Uint8Array) || back.length !== b.length) throw new Error("calibration: the value didn't round-trip");
    await new Promise((r) => setTimeout(r, 50));
    po.disconnect();
    best.push(longest);
  }
  db.close();
  await new Promise((ok) => { const r = indexedDB.deleteDatabase("ws-time-cal"); r.onsuccess = r.onerror = r.onblocked = () => ok(); });
  return Math.round(Math.min(...best));
};
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (!["/", "/ws.js"].includes(p)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(site, p === "/" ? "index.html" : "ws.js")), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html" } });
} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (a call that writes or reads the 200 MB file: a busy disk, or THROTTLE, may need more than a call's 30 s)
const LONG_MS = 120_000;
const profile = mkdtempSync(join(tmpdir(), "sb-ws-time-"));
let port = Number(process.env.CDP_PORT) || 0;
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const fails = [];
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(100); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(ws);
  let n = 0; const waiting = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}, ms) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); }, ms);
  const ev = async (expression, ms) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(notYet)); i++) await sleep(50);
  if (process.env.THROTTLE) await send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.THROTTLE) });
  // (a timing verdict on a shared VM: a fresh attempt, calibrated again, after a failure on time alone; a slow
  // migrator is slow both times, and a load spike between the calibration and the measure (calibration 111 ms,
  // longest task 1208 ms on a merge group runner, Dec 5 2026) isn't. Anything but time fails at once.)
  for (let k = 1; k <= 2; k++) {
    const cal = await ev("window.calibrate()", LONG_MS);
    const limit = Math.max(MAX_MS, Math.round(TASK_RATIO * cal)), lateLimit = Math.max(MAX_MS, Math.round(LATE_RATIO * cal));
    await ev(`window.setup(${k})`, LONG_MS);
    const r = await ev(`window.measure(${k})`, LONG_MS);
    console.log(`attempt ${k}: calibration ${cal} ms, so the limits are ${limit} ms (task) and ${lateLimit} ms (timer); 200 MB file migrated in ${r.ms} ms: longest task ${r.longest} ms (${r.tasks} long tasks), a 10 ms timer at most ${r.late} ms late`);
    const hard = [], time = [];
    if (!(cal > 0)) hard.push(`no calibration: ${cal}`);
    if (!r.migrated || !r.done) hard.push("not migrated: " + JSON.stringify(r));
    if (r.longest > limit) time.push(`the longest task, ${r.longest} ms, is over ${limit} ms`);
    if (r.late > lateLimit) time.push(`a timer ran ${r.late} ms late, over ${lateLimit} ms`);
    if (hard.length || !time.length || k === 2) { fails.push(...hard, ...time.map((t) => (k === 2 ? `attempt 2: ${t}` : t))); break; }
    console.log(`attempt 1 over its limits on time alone (${time.join("; ")}): once more, calibrated again`);
  }
  ws.close();
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
if (fails.length) {
  console.error("FAIL: " + fails.join("; "));
  process.exit(1);
}
console.log("ok: the migrator keeps the page responsive");
process.exit(0);
