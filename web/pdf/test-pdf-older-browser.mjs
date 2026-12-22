// ci: web-runner order=491 chrome
// The PDF preview in a browser older than the vendored PDF.js expects (issue #6415): Chromium 143 has neither Map's
// and WeakMap's getOrInsert and getOrInsertComputed nor Math.sumPrecise, which PDF.js 6.5 calls unchecked, and
// renderPdfPage threw "getOrInsertComputed is not a function".  Here headless Chrome is made that browser: the five
// are deleted in the page before its scripts and in every worker before its script (CDP's auto-attach, paused at
// start).  Then sagebrush-pdf.js (web/pdf/view.ts) still draws a page, its worker (web/pdf/polyfill.ts in front of
// the vendored one) has them, and the polyfill's results are the specification's.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/pdf/test-pdf-older-browser.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-pdf-older-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));

// (what Chromium 143 lacks of what PDF.js calls; deleted, so that only a polyfill can put them back)
const STRIP = `for (const C of [Map, WeakMap]) { delete C.prototype.getOrInsert; delete C.prototype.getOrInsertComputed; } delete Math.sumPrecise;`;
let n = 0; const waiting = new Map(); const workers = new Map(); const errors = [];
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
ws.onmessage = async (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
  // (each worker, paused before its script: the five deleted, then let go)
  if (m.method === "Target.attachedToTarget") {
    const { sessionId, targetInfo } = m.params;
    if (targetInfo.type === "worker") {
      const r = await send("Runtime.evaluate", { expression: STRIP + ` typeof Map.prototype.getOrInsertComputed + typeof Math.sumPrecise`, returnByValue: true }, sessionId);
      workers.set(sessionId, { url: targetInfo.url, stripped: r?.result?.value === "undefinedundefined" });
      // (its uncaught exceptions reported too, as the page's are)
      await send("Runtime.enable", {}, sessionId);
    }
    await send("Runtime.runIfWaitingForDebugger", {}, sessionId);
  }
};
const evIn = async (expression, sessionId) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500)); return r.result?.value; };
const ev = (expression) => evIn(expression);
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

// (a generic two-page PDF 1.4, as web/workspace/test-workspace-preview.mjs writes it: each page 400 x 300 points with
// one filled rectangle, 320 x 240 at its centre, page 1's red and page 2's blue; its xref by the objects' byte offsets)
const PDF_COLOURS = [[204, 51, 51], [51, 102, 204]];
const pdf = () => {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"];
  for (const [i, c] of PDF_COLOURS.entries()) {
    const draw = c.map((x) => (x / 255).toFixed(1)).join(" ") + " rg 40 30 320 240 re f";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << >> /Contents ${4 + 2 * i} 0 R >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  }
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(out, "latin1")];
};
const PDF = pdf();

// (the specification's answers, checked in the page and in the worker: getOrInsert and getOrInsertComputed (an existing
// key's value kept and the callback not called, -0 given to the callback as +0, the callback's own insertion
// overwritten, TypeErrors for a callback that isn't one and a key a WeakMap can't hold, before the callback is
// called); Math.sumPrecise exact (cancellation, a sum past Number.MAX_VALUE on the way, ties to even, subnormals),
// its -0, infinities and NaN, and a TypeError for a value that isn't a number)
const SEMANTICS = `(() => {
  const err = (f) => { try { f(); return "none"; } catch (e) { return e.constructor.name; } };
  const s = (xs) => { const r = Math.sumPrecise(xs); return Object.is(r, -0) ? "-0" : String(r); };
  const m = new Map([[1, "a"]]), w = new WeakMap(), o = {};
  let called = 0;
  return {
    map: [m.getOrInsert(1, "b"), m.getOrInsert(2, "c"), m.get(2), m.getOrInsertComputed(1, () => called++), called, m.getOrInsertComputed(-0, (k) => Object.is(k, -0) ? "-0" : "+0"), m.getOrInsertComputed(3, () => (m.set(3, "inner"), "outer")), m.get(3)],
    weak: [w.getOrInsert(o, 1), w.getOrInsertComputed(o, () => 2), w.getOrInsertComputed(Symbol("s"), () => 3)],
    errors: [err(() => m.getOrInsertComputed(9, 5)), err(() => w.getOrInsert(1, 2)), err(() => w.getOrInsertComputed(Symbol.for("r"), () => called++)), called, err(() => Map.prototype.getOrInsert.call({}, 1, 2))],
    sums: [s([]), s([-0, -0]), s([-0, 0]), s([1, -1]), s([1e20, 0.1, -1e20]), s([0.1, 0.2, 0.3]), s([1e308, 1e308, -1e308]), s([Number.MAX_VALUE, 2 ** 970]), s([Number.MAX_VALUE, 2 ** 969]), s([2 ** 53, 1]), s([2 ** 53, 3]), s([2 ** 53, 1, 1e-300]), s([5e-324, 5e-324, -0]), s(new Set([1, 2, 3])), s([Infinity, 1]), s([-Infinity, Infinity]), s([NaN, 1]), err(() => Math.sumPrecise([1, "2"])), err(() => Math.sumPrecise())],
  };
})()`;
const WANT = {
  map: ["a", "c", "c", "a", 0, "+0", "outer", "outer"],
  weak: [1, 1, 3],
  errors: ["TypeError", "TypeError", "TypeError", 0, "TypeError"],
  sums: ["-0", "-0", "0", "0", "0.1", "0.6", "1e+308", "Infinity", "1.7976931348623157e+308", "9007199254740992", "9007199254740996", "9007199254740994", "1e-323", "6", "Infinity", "NaN", "NaN", "TypeError", "TypeError"],
};

// (the page's own: document.all, an object whose typeof is "undefined", which is == null and callable (a call with an
// id gives that element), a key a WeakMap can hold, a callback, and an iterable (of no elements in an empty document);
// and a callback that isn't one is a TypeError without its toString called)
const DOM_SEMANTICS = `(() => {
  const err = (f) => { try { f(); return "none"; } catch (e) { return e.constructor.name; } };
  const el = Object.assign(document.createElement("i"), { id: "polyfill-probe" });
  document.documentElement.append(el);
  const d = document.implementation.createHTMLDocument();
  d.documentElement.remove();
  let converted = 0;
  const cb = { toString() { converted++; throw new RangeError("conversion"); } };
  let sum;
  try { sum = Math.sumPrecise(d.all); } catch (e) { sum = e.constructor.name; }
  return {
    weak: [new WeakMap().getOrInsert(document.all, 7), new WeakMap().getOrInsertComputed(document.all, () => 8)],
    call: new Map().getOrInsertComputed(el.id, document.all) === el,
    sum: Object.is(sum, -0) ? "-0" : String(sum),
    notCallable: [err(() => new Map([[3, 4]]).getOrInsertComputed(3, cb)), err(() => new WeakMap().getOrInsertComputed({}, cb)), converted],
  };
})()`;
const DOM_WANT = { weak: [7, 8], call: true, sum: "-0", notCallable: ["TypeError", "TypeError", 0] };

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: STRIP });
  await send("Page.navigate", { url: new URL("llms.txt", base).href });
  await sleep(500);
  check(await ev(`typeof Map.prototype.getOrInsert + typeof Map.prototype.getOrInsertComputed + typeof WeakMap.prototype.getOrInsertComputed + typeof Math.sumPrecise`) === "undefined".repeat(4), "the page is an older browser's: no getOrInsert, getOrInsertComputed or Math.sumPrecise (the control)");
  // (renderPdfPage, as web/workspace/test-workspace-preview.mjs checks it: page 2 at scale 1, 400 x 300 pixels, its
  // centre page 2's blue; and a page out of range still its clear error)
  const rp = await ev(`(async () => {
    const m = await import(new URL("sagebrush-pdf.js", location.href).href), bytes = new Uint8Array(${JSON.stringify(PDF)});
    try {
      const img = await m.renderPdfPage(bytes, 2), at = (Math.floor(img.height / 2) * img.width + Math.floor(img.width / 2)) * 4;
      const range = await m.renderPdfPage(bytes, 3).then(() => "", (e) => String(e?.message ?? e));
      return { w: img.width, h: img.height, px: [...img.data.slice(at, at + 4)], range };
    } catch (e) { return { error: String(e?.stack ?? e) }; }
  })()`);
  check(rp.w === 400 && rp.h === 300 && rp.px.slice(0, 3).every((x, i) => Math.abs(x - PDF_COLOURS[1][i]) <= 8) && rp.px[3] === 255, "renderPdfPage(bytes, 2) in the older browser: 400 x 300 pixels, its centre page 2's blue: " + JSON.stringify(rp).slice(0, 600));
  check(/out of range/.test(rp.range ?? ""), "…a page out of range still a clear error: " + JSON.stringify(rp.range));
  const pdfWorkers = [...workers.values()].filter((w) => /\/sagebrush-pdf-worker\.js$/.test(w.url));
  check(pdfWorkers.length > 0 && pdfWorkers.every((w) => w.stripped), "…its worker, sagebrush-pdf-worker.js, an older browser's too (the control): " + JSON.stringify([...workers.values()]));
  check(await ev(`typeof Map.prototype.getOrInsertComputed + typeof WeakMap.prototype.getOrInsert + typeof Math.sumPrecise`) === "function".repeat(3), "the chunk put them back in the page");
  check(JSON.stringify(await ev(SEMANTICS)) === JSON.stringify(WANT), "…with the specification's results in the page: " + JSON.stringify(await ev(SEMANTICS)));
  const dom = await ev(DOM_SEMANTICS);
  check(JSON.stringify(dom) === JSON.stringify(DOM_WANT), "…and with document.all (a WeakMap key, a callback, an empty iterable) and a callback whose toString throws: " + JSON.stringify(dom));
  // (the worker file alone, started by the page as PDF.js starts it: the polyfill runs before PDF.js's code)
  await ev(`(() => { globalThis.__w = new Worker(new URL("sagebrush-pdf-worker.js", location.href).href, { type: "module" }); return 1; })()`);
  let session = null;
  for (let i = 0; i < 100 && !session; i++) { await sleep(100); session = [...workers.entries()].find(([s, w]) => w.stripped && /\/sagebrush-pdf-worker\.js$/.test(w.url) && !pdfWorkers.includes(w))?.[0]; }
  let inWorker = null;
  for (let i = 0; session && i < 100; i++) { inWorker = await evIn(`typeof Map.prototype.getOrInsertComputed + typeof WeakMap.prototype.getOrInsertComputed + typeof Math.sumPrecise`, session).catch(() => null); if (inWorker === "function".repeat(3)) break; await sleep(100); }
  check(inWorker === "function".repeat(3), "sagebrush-pdf-worker.js puts them back in its worker: " + JSON.stringify(inWorker));
  const ws2 = session ? await evIn(SEMANTICS, session) : null;
  check(JSON.stringify(ws2) === JSON.stringify(WANT), "…with the specification's results in the worker: " + JSON.stringify(ws2));
  check(!errors.length, "no uncaught exception: " + JSON.stringify(errors).slice(0, 600));
} catch (e) {
  fails.push(String(e?.stack ?? e));
  console.log("FAIL " + (e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `${fails.length} of ${checks} checks failed` : `the PDF preview in an older browser: all ${checks} checks pass`);
process.exit(fails.length ? 1 : 0);
