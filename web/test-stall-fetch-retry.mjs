// ci: checks.3 order=158 runner=bun
// The runner's chunk fetch tried again for a passing failure (web/stall-fetch.js fetchMovingRetried, used by the page
// for the runner: web/notebook/runner-worker.js fetchFor; plan v3.24 §8.1 item 3, #5398): a 5xx
// or 429 gets two more tries, after 250 ms and 1 s, and the bytes of the first that works; a 404, another 4xx, a
// stall or a caller's abort is said at once; after three passing failures, the last one is said.
//   bun web/test-stall-fetch-retry.mjs
import { readFileSync } from "node:fs";
import { Downloads } from "./notebook/download.js";
import { retriedFetch, swControlled } from "./notebook/runner-worker.js";
import { RETRY_DELAYS_MS, abortableSleep, fetchMovingRetried, stalledError, transientFetch } from "./stall-fetch.js";

let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const BYTES = new Uint8Array([1, 2, 3]);
// (fetch answering with these in turn: a status, "drop" for a dropped connection; then the bytes)
const run = async (answers, init = {}) => {
  let calls = 0;
  const slept = [];
  globalThis.fetch = async () => {
    const a = answers[calls++];
    if (a === "drop") throw new TypeError("Failed to fetch");
    if (typeof a === "number") return new Response("", { status: a });
    return new Response(BYTES);
  };
  try { return { value: await fetchMovingRetried("https://x.example/lib/a.json", init, { sleep: async (ms) => { slept.push(ms); } }), calls, slept }; }
  catch (e) { return { error: e, calls, slept }; }
};
const same = (u) => u instanceof Uint8Array && u.length === 3 && u[0] === 1 && u[2] === 3;

ok(JSON.stringify(RETRY_DELAYS_MS) === "[250,1000]", "two more tries, after 250 ms and 1 s");
{ const r = await run([]); ok(same(r.value) && r.calls === 1 && r.slept.length === 0, "an answer at once: one request, no wait"); }
{ const r = await run([503]); ok(same(r.value) && r.calls === 2 && JSON.stringify(r.slept) === "[250]", "a 503, then the bytes: the bytes, after 250 ms"); }
{ const r = await run([503, 502]); ok(same(r.value) && r.calls === 3 && JSON.stringify(r.slept) === "[250,1000]", "a 503, a 502, then the bytes: the bytes, after 250 ms and 1 s"); }
{ const r = await run(["drop"]); ok(r.error instanceof TypeError && r.calls === 1 && r.slept.length === 0, "a fetch that threw (a dropped connection, or a refused redirect: the same TypeError): said at once, one request"); }
{ const r = await run([429]); ok(same(r.value) && r.calls === 2, "a 429, then the bytes"); }
{ const r = await run([500, 500, 503]); ok(r.error?.status === 503 && r.calls === 3 && r.slept.length === 2, "three 5xx: the last one said, after three requests"); }
{ const r = await run([404]); ok(r.error?.status === 404 && r.calls === 1 && r.slept.length === 0, "a 404: said at once, one request"); }
{ const r = await run([403]); ok(r.error?.status === 403 && r.calls === 1, "a 403: said at once"); }
{ const r = await run([503, 404]); ok(r.error?.status === 404 && r.calls === 2, "a 503, then a 404: the 404, no third request"); }
{
  const ac = new AbortController();
  ac.abort(new Error("closed"));
  const r = await run([503], { signal: ac.signal });
  ok(r.error?.message === "closed" && r.calls === 0, "a caller's abort: said at once, nothing fetched");
}
ok(!transientFetch(new TypeError("Failed to fetch")) && transientFetch({ status: 500 }) && transientFetch({ status: 429 }) && !transientFetch({ status: 404 }) && !transientFetch(stalledError(20000)) && !transientFetch(new TypeError("x"), { aborted: true }),
  "passing: 5xx, 429; not: no answer (a thrown fetch), other statuses, a stall, an aborted request");
// (the real wait: about its length)
{
  let calls = 0;
  globalThis.fetch = async () => (calls++ === 0 ? new Response("", { status: 503 }) : new Response(BYTES));
  const t = Date.now();
  const v = await fetchMovingRetried("https://x.example/a", {}, { delays: [120] });
  const ms = Date.now() - t;
  ok(same(v) && ms >= 110 && ms < 2000, `the default wait waits (${ms} ms for 120)`);
}
// the review's findings (Codex round 1 at fed87966)
{
  // (1) a 503 kept in a cache: each try after the first goes past it (cache: "reload"), the first as the caller asked
  const inits = [];
  globalThis.fetch = async (_u, init) => { inits.push(init); return inits.length < 3 ? new Response("", { status: 503 }) : new Response(BYTES); };
  const v = await fetchMovingRetried("https://x.example/a", { credentials: "omit" }, { sleep: async () => {} });
  ok(same(v) && inits[0].cache === undefined && inits[1].cache === "reload" && inits[2].cache === "reload" && inits.every((i) => i.credentials === "omit"), `a try again goes past the cache (cache: ${JSON.stringify(inits.map((i) => i.cache ?? null))}), the caller's options kept`);
}
{
  // (2) a failed answer's body is let go at once, so it holds no connection
  let cancelled = 0;
  globalThis.fetch = async () => ({ ok: false, status: 503, type: "basic", body: { cancel: () => { cancelled++; return Promise.resolve(); } } });
  const r = await fetchMovingRetried("https://x.example/a", {}, { sleep: async () => {} }).catch((e) => e);
  ok(r?.status === 503 && cancelled === 3, `each 503's body cancelled (${cancelled} of 3)`);
}
{
  // (3) the caller's abort between tries: no further request
  const ac = new AbortController();
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("", { status: 503 }); };
  const r = await fetchMovingRetried("https://x.example/a", { signal: ac.signal }, { sleep: async () => { ac.abort(new Error("closed")); } }).catch((e) => e);
  ok(r?.message === "closed" && calls === 1, `aborted after a 503: its reason, one request (${calls})`);
}
{
  // (4) a redirect: the caller's redirect: "error" kept (never "manual": DevTools would log a request for the redirect's
  // target, web/share/test-share-broker.mjs G4), so it throws, and a fetch that threw is never asked again
  const inits = [];
  globalThis.fetch = async (_u, init) => { inits.push(init); throw new TypeError("Failed to fetch"); };
  const r = await fetchMovingRetried("https://x.example/a", { redirect: "error" }, { sleep: async () => {} }).catch((e) => e);
  ok(r instanceof TypeError && inits.length === 1 && inits[0].redirect === "error", `a refused redirect: one request (${inits.length}), redirect "error" as the caller asked`);
}
{
  // (5) the wait between tries ends with the abort, not after its timer
  const ac = new AbortController();
  globalThis.fetch = async () => new Response("", { status: 503 });
  const t = Date.now();
  setTimeout(() => ac.abort(new Error("closed")), 50);
  const r = await fetchMovingRetried("https://x.example/a", { signal: ac.signal }, { delays: [2000] }).catch((e) => e);
  const ms = Date.now() - t;
  ok(r?.message === "closed" && ms < 500, `an abort during the wait: its reason at once (${ms} ms, the wait 2000)`);
  const ac2 = new AbortController(); ac2.abort(new Error("x"));
  ok(await abortableSleep(10, ac2.signal).then(() => false, (e) => e.message === "x"), "abortableSleep with an aborted signal: rejects with its reason");
}
// the review's findings (Codex final round at 3c639566)
{
  // (1) a 503 whose body breaks off: its cancel's rejection is handled, never an unhandled rejection
  const unhandled = [];
  const on = (e) => unhandled.push(e);
  process.on("unhandledRejection", on);
  let calls = 0;
  globalThis.fetch = async () => { calls++; return { ok: false, status: 503, type: "basic", body: { cancel: () => Promise.reject(new TypeError("network error")) } }; };
  const r = await fetchMovingRetried("https://x.example/a", {}, { sleep: async () => {} }).catch((e) => e);
  await new Promise((res) => setTimeout(res, 50));
  process.off("unhandledRejection", on);
  ok(r?.status === 503 && calls === 3 && unhandled.length === 0, `a broken-off 503 body, three times: HTTP 503, no unhandled rejection (${unhandled.length})`);
}
{
  // (2) a package set's index or chunk, which the service worker answers itself (any failure, a redirect too, as 504):
  // one try while it controls the page; tried again without one, and every other URL either way
  const pkg = "https://h.example/pkg/" + "a".repeat(64) + ".json", set = "https://h.example/pkgset/" + "b".repeat(64) + ".json";
  const lib = "https://h.example/lib/sage.src.0123456789abcdef.json";
  ok(!retriedFetch(pkg, true) && !retriedFetch(set, true) && retriedFetch(pkg, false) && retriedFetch(set, false) && retriedFetch(lib, true) && retriedFetch(lib, false),
    "retriedFetch: pkg/ and pkgset/ once by the page under a service worker (which tries them again itself); tried again otherwise");
  ok(retriedFetch("https://h.example/pkg/" + "a".repeat(63) + ".json", true) && retriedFetch("https://h.example/pkg/x.json", true) && retriedFetch("https://h.example/pkg/" + "a".repeat(64) + ".json?x", true) === false, "…only an exact pkg/<sha256>.json is the service worker's");
}
{
  // (3, Codex re-review at ea324ee4) a sandboxed frame, where reading navigator.serviceWorker throws SecurityError: not
  // controlled, so the fetch still happens (with the retry), never a failure from the check itself
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const set = (sw) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: Object.defineProperty({}, "serviceWorker", { configurable: true, get: sw }) });
  set(() => { throw new DOMException("denied", "SecurityError"); });
  const sandboxed = swControlled();
  set(() => ({ controller: {} }));
  const controlled = swControlled();
  set(() => ({ controller: null }));
  const uncontrolled = swControlled();
  if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator;
  ok(sandboxed === false && controlled === true && uncontrolled === false, "swControlled: a SecurityError reading navigator.serviceWorker is not controlled; a controller is; none is not");
}
{
  // (4, #5847) the service worker's own fetch of a package file (web/sw.js pkgFetchRetried, run here from its source with
  // fetch and setTimeout stood in for): a 5xx or 429 is tried again, after 250 ms and 1 s, as fetchMovingRetried does;
  // a fetch that threw (a refused redirect, a dropped connection) and any other status get one request
  const sw = readFileSync(new URL("./sw.js", import.meta.url), "utf8");
  const from = sw.indexOf("const PKG_RETRY_DELAYS_MS"), to = sw.indexOf("async function pkgResponse(");
  const make = new Function("fetch", "setTimeout", "PKG_MAX_BODY", "self", "scope", sw.slice(from, to) + "\nreturn { pkgFetchRetried, PKG_RETRY_DELAYS_MS, pkgGiveUps };");
  const listeners = [], fakeSelf = { addEventListener: (type, f) => listeners.push([type, f]) }, scope = new URL("https://h.example/");
  const url = new URL("https://h.example/pkg/" + "c".repeat(64) + ".json");
  // (o.signal: the page's give-up signal; o.wait(ms): called in place of each wait, which then never ends by itself
  // (else it ends at once); o.cancel: the failed answer body's cancel)
  const swRun = async (answers, o = {}) => {
    let calls = 0, cancels = 0;
    const slept = [], inits = [];
    const f = async (href, init) => {
      inits.push(init);
      const a = answers[calls++];
      if (a === "drop") throw new TypeError("Failed to fetch");
      const body = new Response(typeof a === "number" ? "" : BYTES).body;
      const cancel = body.cancel.bind(body);
      body.cancel = (...x) => { cancels++; return o.cancel ? o.cancel() : cancel(...x); };
      return { status: typeof a === "number" ? a : 200, type: a === "opaque" ? "opaque" : "basic", headers: new Headers(), body };
    };
    const { pkgFetchRetried, PKG_RETRY_DELAYS_MS } = make(f, (fn, ms) => { slept.push(ms); if (o.wait) o.wait(ms); else fn(); }, 8 << 20, fakeSelf, scope);
    try { return { value: new Uint8Array(await pkgFetchRetried(url, { credentials: "same-origin", referrerPolicy: "" }, o.signal)), calls, slept, inits, cancels, delays: PKG_RETRY_DELAYS_MS }; }
    catch (e) { return { error: e, calls, slept, inits, cancels }; }
  };
  { const r = await swRun([]); ok(same(r.value) && r.calls === 1 && r.slept.length === 0 && JSON.stringify(r.delays) === JSON.stringify(RETRY_DELAYS_MS), "sw.js pkgFetchRetried: an answer at once, one request; its delays are web/stall-fetch.js's"); }
  { const r = await swRun([503]); ok(same(r.value) && r.calls === 2 && JSON.stringify(r.slept) === "[250]" && r.cancels === 1, "sw.js pkgFetchRetried: a 503, then the bytes: the bytes, after 250 ms (the 503's body let go)"); }
  { const r = await swRun([502, 429]); ok(same(r.value) && r.calls === 3 && JSON.stringify(r.slept) === "[250,1000]", "sw.js pkgFetchRetried: a 502, a 429, then the bytes: the bytes, after 250 ms and 1 s"); }
  { const r = await swRun([500, 503, 504]); ok(r.error?.status === 504 && r.calls === 3 && r.slept.length === 2, "sw.js pkgFetchRetried: three 5xx: the last one, after three requests"); }
  { const r = await swRun(["drop"]); ok(r.error instanceof TypeError && r.calls === 1 && r.slept.length === 0, "sw.js pkgFetchRetried: a fetch that threw (a refused redirect, a dropped connection): one request"); }
  { const r = await swRun([404]); ok(r.error?.status === 404 && r.calls === 1 && r.slept.length === 0, "sw.js pkgFetchRetried: a 404: one request"); }
  { const r = await swRun([503, "drop"]); ok(r.error instanceof TypeError && r.calls === 2, "sw.js pkgFetchRetried: a 503, then a fetch that threw: no third request"); }
  { const r = await swRun(["opaque"]); ok(r.error && r.error.status === undefined && r.calls === 1, "sw.js pkgFetchRetried: an answer not the origin's own (not basic): one request"); }
  { const r = await swRun([503]); ok(r.inits.length === 2 && r.inits.every((i) => i.redirect === "error" && i.cache === "no-store"), "sw.js pkgFetchRetried: every try refuses a redirect and skips the HTTP cache"); }
  ok(/b = await pkgFetchRetried\(url, ev\.request, ctl\.signal\);/.test(sw) && !/await pkgFetch\(url, ev\.request/.test(sw) && /pkgGiveUps\.set\(giveUpKey, mine\.add\(ctl\)\);/.test(sw) && /ev\.request\.signal\?\.addEventListener\("abort", relay/.test(sw), "sw.js pkgResponse fetches a package file through pkgFetchRetried, ended by the page's abort or its {pkgGiveUp}");
  // (PR #10324 review) given up by the page: no try again after it, and a try again in flight ends with it; the first
  // request, the page's own, is made as before
  { const c = new AbortController(); const r = await swRun([503], { signal: c.signal, wait: () => setTimeout(() => c.abort(new Error("given up")), 5) }); ok(r.error?.message === "given up" && r.calls === 1 && r.slept.length === 1, "sw.js pkgFetchRetried: given up during the wait after a 503: the wait ends, no second request"); }
  { const c = new AbortController(); c.abort(); const r = await swRun([503], { signal: c.signal }); ok(r.error?.status === 503 && r.calls === 1 && r.slept.length === 0, "sw.js pkgFetchRetried: given up before the 503 came: no wait, no second request"); }
  { const c = new AbortController(); const r = await swRun([503, 503], { signal: c.signal }); ok(r.inits[0].signal === undefined && r.inits.slice(1).every((i) => i.signal === c.signal) && r.calls === 3, "sw.js pkgFetchRetried: the first request as before, without the signal; each try again with it"); }
  {
    // (the backlog's case: a 503 whose body already broke off, its cancel rejecting: handled, and the retry's bytes served)
    const unhandled = [], on = (e) => unhandled.push(e);
    process.on("unhandledRejection", on);
    const r = await swRun([503], { cancel: () => Promise.reject(new TypeError("network error")) });
    await new Promise((res) => setTimeout(res, 50));
    process.off("unhandledRejection", on);
    ok(same(r.value) && r.calls === 2 && r.cancels === 1 && unhandled.length === 0, `sw.js pkgFetchRetried: a 503 whose body's cancel rejects: the retry's bytes, no unhandled rejection (${unhandled.length})`);
  }
  {
    // ({pkgGiveUp: url}: only from the scope's origin, and only the retries of that page (client) for that file end)
    const { pkgGiveUps } = make(async () => {}, setTimeout, 8 << 20, fakeSelf, scope);
    const onMessage = listeners.at(-1)[1], path = url.pathname, mine = new AbortController(), other = new AbortController(), otherFile = new AbortController();
    pkgGiveUps.set("c1 " + path, new Set([mine])).set("c2 " + path, new Set([other])).set("c1 /pkg/" + "d".repeat(64) + ".json", new Set([otherFile]));
    onMessage({ origin: "https://evil.example", source: { id: "c1" }, data: { pkgGiveUp: url.href } });
    const foreign = mine.signal.aborted;
    onMessage({ origin: scope.origin, source: { id: "c1" }, data: { pkgGiveUp: url.href } });
    ok(!foreign && mine.signal.aborted && !other.signal.aborted && !otherFile.signal.aborted && listeners.at(-1)[0] === "message", "sw.js {pkgGiveUp}: ends that page's retries of that file only, and only from the scope's origin");
  }
  {
    // (round 2, finding 1: a long URL, as under a deep scope, is honoured too; there was a 300-character cap)
    const { pkgGiveUps } = make(async () => {}, setTimeout, 8 << 20, fakeSelf, scope);
    const onMessage = listeners.at(-1)[1], long = new URL("/" + "s".repeat(400) + "/pkg/" + "e".repeat(64) + ".json", scope.origin), c = new AbortController();
    pkgGiveUps.set("c1 " + long.pathname, new Set([c]));
    onMessage({ origin: scope.origin, source: { id: "c1" }, data: { pkgGiveUp: long.href } });
    ok(long.href.length > 400 && c.signal.aborted, `sw.js {pkgGiveUp}: a ${long.href.length}-character URL ends that file's retries`);
  }
}
// (the page's fetch for the runner goes through it, with its options as before, and its fetches end with the runner)
{
  const src = readFileSync(new URL("./notebook/runner-worker.js", import.meta.url), "utf8");
  // (the one other fetch: library files fetched ahead, never a package file, as `allowed` has none; every fetch is made in
  // `counted`, which ends it with the runner's, below)
  const AHEAD = 'const p = this.counted(fetchMovingRetried, u, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" }).catch(';
  const COUNTED = "get === fetchMoving ? fetchMoving(raw, own, undefined, got) : get(raw, own, { moved: got })";
  ok(src.split(AHEAD).length === 2 && src.split("this.fetchAhead(u").length === 3 && /if \(!urls\.every\(\(u\) => this\.allowed\.has\(u\)\)\) return false;\n    for \(const u of urls\) if \(!this\.ahead\.has\(u\)\) this\.ahead\.set\(u, this\.fetchAhead\(u\)\);/.test(src) && /const todo = .*\.filter\(\(u\) => typeof u === "string" && this\.allowed\.has\(u\)/.test(src), "web/notebook/runner-worker.js early and plan fetch allowed files only, with the same options");
  ok(/import \{ fetchMoving, fetchMovingRetried \} from "\.\.\/stall-fetch\.js";/.test(src) && /const get = !reload && retriedFetch\(raw, swControlled\(\)\) \? fetchMovingRetried : fetchMoving;\n[^]*?u = await this\.counted\(get, raw, \{ redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", \.\.\.\(reload \? \{ cache: "reload" \} : \{\}\) \}, /.test(src) && !/\bfetchMoving(Retried)?\(/.test(src.replace(COUNTED, "")), "web/notebook/runner-worker.js fetchFor fetches through fetchMovingRetried (once for the service worker's package files), credentials omitted, no redirect; a file asked for again, one fetch past the browser's cache");
  ok(/const giveUp = \(\) => \{ try \{ navigator\.serviceWorker\.controller\?\.postMessage\(\{ pkgGiveUp: raw \}\); \} catch \{\} \};\n\s*if \(get === fetchMoving\) this\.fetches\.signal\.addEventListener\("abort", giveUp, \{ once: true \}\);/.test(src) && /\} finally \{\n\s*this\.fetches\.signal\.removeEventListener\("abort", giveUp\);/.test(src), "…and when the runner's fetches end, it tells the service worker of a package file it fetches once ({pkgGiveUp}), while that fetch is in flight");
  ok(/\} catch \(e\) \{\n\s*if \(get === fetchMoving\) giveUp\(\);\n\s*throw e;/.test(src), "…and when its once-only fetch failed (its stall bound, say), it tells the service worker too");
  ok(/terminate\(\) \{\n    this\.closed = true;\n    this\.fetches\.abort\(/.test(src), "…and terminate() aborts the runner's fetches");
}
{
  // (round 2, finding 2: fetchFor run on a runner under a service worker: its package file's fetch fails, as when its stall
  // bound ends it, while the runner stays open: the service worker is told; a file it got, or a file tried again here
  // (not the service worker's), is not given up)
  const { RunnerWorker } = await import("./notebook/runner-worker.js");
  const posted = [];
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: { controller: { postMessage: (m) => posted.push(m) } } } });
  const pkg = "https://h.example/pkgset/" + "f".repeat(64) + ".json", lib = "https://h.example/lib/a.json";
  const runner = () => Object.assign(Object.create(RunnerWorker.prototype), { base: "https://h.example/", indexes: new Map(), allowed: new Set([pkg, lib]), zones: new Set(), mounted: new Set(), ahead: new Map(), fetches: new AbortController(), down: new Downloads(() => {}), sizes: new Map(), given: new Set(), closed: false, port: { postMessage: () => {} } });
  globalThis.fetch = async () => { throw stalledError(20000); };
  const w = runner();
  await w.fetchFor(1, pkg);
  const failed = posted.splice(0);
  await w.fetchFor(2, lib);
  const libFailed = posted.splice(0);
  globalThis.fetch = async () => new Response(BYTES);
  await w.fetchFor(3, pkg);
  const got = posted.splice(0);
  // (a fetch under way ends with the runner's; one begun anew by the person is a second request, whose bytes are the answer)
  {
    const signals = [], answer = [];
    globalThis.fetch = (_u, init) => new Promise((res, rej) => { signals.push(init.signal); answer.push(res); init.signal.addEventListener("abort", () => rej(init.signal.reason)); });
    const x = runner(), sent = [];
    x.port = { postMessage: (m) => sent.push(m) };
    const p = x.fetchFor(4, lib);
    await new Promise((r) => setTimeout(r, 5));
    x.retryDownload();
    await new Promise((r) => setTimeout(r, 5));
    answer[1]?.(new Response(BYTES));
    await p;
    ok(signals.length === 2 && signals[0].aborted && !signals[1].aborted && sent.length === 1 && same(new Uint8Array(sent[0].bytes)), "a download tried again: the first request ended, the second one's bytes the answer");
    const q = x.fetchFor(5, lib);
    await new Promise((r) => setTimeout(r, 5));
    x.fetches.abort(new Error("the runner was closed"));
    await q;
    // (a planned file: failed before it is waited for, it is asked for again; failed while it is waited for, that is the answer)
    const y = runner(), told = [];
    y.port = { postMessage: (m) => told.push(m) };
    let calls = 0;
    globalThis.fetch = async () => (calls++ ? new Response(BYTES) : new Response("", { status: 404 }));
    y.plan("Sage", [lib]);
    await new Promise((r) => setTimeout(r, 5));
    const clock = performance.now; performance.now = () => 1;
    await y.fetchFor(6, lib);
    performance.now = clock;
    ok(calls === 2 && same(new Uint8Array(told[0].bytes ?? [])), "a planned file that had failed before it was asked for: fetched again");
    calls = 0; y.plan("Sage", [pkg]);
    await y.fetchFor(7, pkg);
    ok(calls === 1 && told[1].bytes === null && told[1].why === "HTTP 404", "one that fails while it is waited for: that failure is the answer");
    ok(signals.length === 3 && signals[2].aborted && sent.at(-1).bytes === null, "a fetch under way ends with the runner's, and isn't begun again");
  }
  if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator;
  ok(failed.length === 1 && failed[0].pkgGiveUp === pkg && w.fetches.signal.aborted === false && libFailed.length === 0 && got.length === 0,
    `fetchFor: a failed fetch of a package file the service worker answers tells it ({pkgGiveUp}); nothing for one that was served or one tried here (${JSON.stringify([failed, libFailed, got])})`);
  // (files read ahead: one that isn't allowed is refused with nothing fetched; one that came is handed over once, not
  // fetched again; one that failed is fetched when it is asked for)
  const asked = [], out = [];
  let down = false;
  globalThis.fetch = async (u) => { asked.push(String(u)); if (down) throw stalledError(20000); return new Response(BYTES); };
  const e = runner();
  e.allowed = new Set([lib]);
  e.port.postMessage = (m) => out.push(m.bytes?.byteLength ?? null);
  const refused = await e.early([lib, pkg]), none = asked.splice(0);
  const had1 = await e.early([lib]);
  await e.fetchFor(1, lib);
  const once = asked.splice(0);
  await e.fetchFor(2, lib);
  const again = asked.splice(0);
  down = true;
  const missed = await e.early([lib]);
  down = false; asked.length = 0;
  await e.fetchFor(3, lib);
  ok(refused === false && none.length === 0 && had1 === true && once.length === 1 && again.length === 1 && missed === false && asked.length === 1 && out.length === 3 && out.every((n) => n === BYTES.length),
    `early: only allowed files, each handed over once, a failed one fetched when asked for (${JSON.stringify([refused, none, had1, once, again, missed, asked, out])})`);
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
