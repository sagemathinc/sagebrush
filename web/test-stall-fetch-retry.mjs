// ci: checks.3 order=158 runner=bun
// The runner's chunk fetch tried again for a passing failure (web/stall-fetch.js fetchMovingRetried, used by the page
// for the runner: web/notebook/runner-worker.js fetchFor; plan v3.24 §8.1 item 3, #5398): a 5xx
// or 429 gets two more tries, after 250 ms and 1 s, and the bytes of the first that works; a 404, another 4xx, a
// stall or a caller's abort is said at once; after three passing failures, the last one is said.
//   bun web/test-stall-fetch-retry.mjs
import { readFileSync } from "node:fs";
import { runnerFetch, runnerTransient, swControlled } from "./notebook/runner-worker.js";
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
  // (2, #5853) a package set's index or chunk, which a service worker controlling the page answers itself (web/sw.js
  // pkgResponse): only its 503, a passing failure, is tried again; its 403 (a redirect, the wrong bytes) and a 4xx are
  // not, nor an older service worker's 504 or 502, which it gave every failure, a redirect too (Codex round 1, #10221).
  // Without a service worker, and for every other file, a 5xx or 429 is tried again
  const pkg = "https://h.example/pkg/" + "a".repeat(64) + ".json", set = "https://h.example/pkgset/" + "b".repeat(64) + ".json";
  const lib = "https://h.example/lib/sage.src.0123456789abcdef.json";
  const tries = async (url, controlled, status) => {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return { ok: false, status, type: "default", body: null }; };
    const r = await fetchMovingRetried(url, { redirect: "error" }, { sleep: async () => {}, transient: runnerTransient(url, controlled) }).catch((e) => e);
    return r?.status === status ? calls : -1;
  };
  for (const url of [pkg, set]) {
    for (const [status, want] of [[503, 3], [504, 1], [502, 1], [500, 1], [429, 1], [403, 1], [404, 1]]) {
      const c = await tries(url, true, status);
      ok(c === want, `under a service worker, its ${status} for ${url.includes("pkgset") ? "an index" : "a chunk"}: ${want === 3 ? "tried twice more" : "said at once"} (${c} requests)`);
    }
  }
  for (const [url, controlled] of [[pkg, false], [set, false], [lib, true], [lib, false]]) {
    const c = [await tries(url, controlled, 504), await tries(url, controlled, 502), await tries(url, controlled, 429), await tries(url, controlled, 404)];
    ok(JSON.stringify(c) === "[3,3,3,1]", `${url.split("/").at(-2)}/ ${controlled ? "under" : "without"} a service worker: a 504, 502 or 429 tried again, a 404 not (${JSON.stringify(c)})`);
  }
  const near = [await tries("https://h.example/pkg/" + "a".repeat(63) + ".json", true, 504), await tries("https://h.example/pkg/x.json", true, 504)];
  ok(JSON.stringify(near) === "[3,3]", `…only an exact pkg/<sha256>.json is the service worker's (${JSON.stringify(near)})`);
}
{
  // (3) a sandboxed frame, where reading navigator.serviceWorker throws SecurityError: not controlled, never a failure
  // from the check itself
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const set = (sw) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: Object.defineProperty({}, "serviceWorker", { configurable: true, get: sw }) });
  set(() => { throw new DOMException("denied", "SecurityError"); });
  const sandboxed = swControlled();
  set(() => ({ controller: {} }));
  const controlled = swControlled();
  // (runnerFetch itself, under the service worker: its 504 asked once, its 503 three times, the real 250 ms and 1 s)
  const counted = async (status) => {
    let calls = 0;
    globalThis.fetch = async (u, init) => { calls++; return init.redirect === "error" && init.credentials === "omit" && init.referrerPolicy === "no-referrer" ? { ok: false, status, type: "default", body: null } : { ok: false, status: 400, body: null }; };
    const e = await runnerFetch("https://h.example/pkg/" + "c".repeat(64) + ".json", new AbortController().signal).catch((x) => x);
    return [calls, e?.status];
  };
  const wired = [await counted(504), await counted(503)];
  set(() => ({ controller: null }));
  const uncontrolled = swControlled();
  const plain = await counted(504);
  if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator;
  ok(sandboxed === false && controlled === true && uncontrolled === false, "swControlled: a SecurityError reading navigator.serviceWorker is not controlled; a controller is; none is not");
  ok(JSON.stringify(wired) === "[[1,504],[3,503]]" && JSON.stringify(plain) === "[3,504]", `runnerFetch: under a service worker its 504 once and its 503 three times; without one a 504 three times (${JSON.stringify([wired, plain])})`);
}
// (the page's fetch for the runner goes through it, with its options as before, and its fetches end with the runner)
{
  const src = readFileSync(new URL("./notebook/runner-worker.js", import.meta.url), "utf8");
  ok(/import \{ fetchMovingRetried, transientFetch \} from "\.\.\/stall-fetch\.js";/.test(src) && /fetchMovingRetried\(raw, \{ redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", signal \}, \{ transient: runnerTransient\(raw, swControlled\(\)\) \}\)/.test(src) && /const u = await runnerFetch\(raw, this\.fetches\.signal\);/.test(src) && src.match(/\bfetchMoving(Retried)?\(/g)?.length === 1, "web/notebook/runner-worker.js fetchFor fetches through runnerFetch (fetchMovingRetried with runnerTransient), credentials omitted, no redirect, with the runner's signal");
  ok(/terminate\(\) \{\n    this\.closed = true;\n    this\.fetches\.abort\(/.test(src), "…and terminate() aborts the runner's fetches");
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
