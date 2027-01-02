// ci: web-browser/board-unit.2 order=134 runner=bun
// A library file whose bytes fail their SHA-256 (web/lib-lazy.ts fetchChecked) is asked for once more, past the browser's
// cache, and the second answer is held to the same check: a good one is used; a wrong one is refused, saying the file
// was tried twice, with nothing of it installed and no third request, also when a mode's start asked first.  The page
// that asks for the sandbox (web/notebook/runner-worker.js fetchFor) does so once in ten seconds for a file, whichever
// interpreter wants it, and says why a file didn't come.  The service worker (web/sw.js) keeps a request's own headers,
// asks nothing for a job cancelled meanwhile, and checks a new copy though a read of the one before stalled.  In the
// browser: web/test-ask-again-page.mjs.
//   bun web/test-ask-again.mjs
import { Downloads } from "./notebook/download.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { libChunks } from "./lib-chunks.mts";
import { tzdataChunks } from "./tzdata-chunks.mts";
import { brokerFetcher } from "./broker-fetch.ts";

let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log((c ? "ok   " : "FAIL ") + what); };
const built = libChunks({ "core.py": "C = 1\n", "net/__init__.py": "N = 1\n" }, { py: { build: "b", modules: {} } }, "b", { registry: { format: 1, modules: {}, packages: {} }, files: {} });
const tz = tzdataChunks(join(dirname(fileURLToPath(import.meta.url)), ".."));
const files = new Map([...built.chunks, ...tz.files]);
const file = built.manifest.chunks[built.manifest.files["core.py"]].src.file;
const flipped = (b) => { const out = new Uint8Array(b); out[out.length - 2] ^= 1; return out; };

let n = 0;
// A fresh worker: `answer(file, i)` gives its i-th request's bytes (undefined: the right ones), or throws; what it asked
async function worker(answer) {
  const g = globalThis, asked = [];
  delete g.__SB_FILES__;
  g.__SB_BASE__ = "http://site.test/";
  g.__SB_LIB__ = { ...built.manifest, tzdata: tz.ref };
  g.__SAGEBRUSH_FETCH_SYNC__ = (url, again) => {
    const f = url.slice(g.__SB_BASE__.length);
    asked.push([f, again]);
    return answer(f, asked.filter(([x]) => x === f).length) ?? new Uint8Array(files.get(f));
  };
  await import("./lib-lazy.ts?again=" + ++n);
  return { read: () => g.__PYJS_LIB__["core.py"], zone: g.__SAGEBRUSH_TZDATA__, asked };
}
const said = (f) => { try { f(); return null; } catch (e) { return e.message; } };
const J = JSON.stringify;

{
  const w = await worker(() => undefined);
  ok(w.read() === "C = 1\n" && J(w.asked) === J([[file, false]]), "a good first answer: one request");
}
{
  const w = await worker((f, i) => (i === 1 ? flipped(files.get(f)) : undefined));
  ok(w.read() === "C = 1\n" && J(w.asked) === J([[file, false], [file, true]]), "wrong bytes, then the right ones: used, after one more request, past the cache: " + J(w.asked));
}
{
  let bad = true;
  const w = await worker((f) => (bad ? flipped(files.get(f)) : undefined));
  const e = said(w.read);
  ok(/not the chunk this worker was built with \(tried twice\)/.test(e ?? "") && w.asked.length === 2, "wrong bytes twice: refused, saying it was tried twice, after two requests: " + e);
  bad = false;
  ok(w.read() === "C = 1\n" && w.asked.length === 3, "nothing of it was installed: the next use asks afresh, and has the file");
}
{
  const w = await worker((f, i) => { if (i === 2) throw new Error("HTTP 503"); return flipped(files.get(f)); });
  const e = said(w.read);
  ok(/not the chunk this worker was built with; asked for again, which failed: HTTP 503/.test(e ?? "") && w.asked.length === 2, "wrong bytes, then no answer: says both, after two requests: " + e);
}
{
  const w = await worker((f, i) => (i === 1 ? flipped(files.get(f)) : undefined));
  ok(w.zone("Asia/Tokyo")?.length > 0 && w.asked.length === 4 && w.asked.filter(([, a]) => a).length === 2, "the zone data's index and a pack: each asked for once more too");
}
{
  const w = await worker((f) => (f.endsWith(".tzif") ? flipped(files.get(f)) : undefined));
  const e = said(() => w.zone("Asia/Tokyo"));
  ok(e === "the zone data's Asia/Tokyo is not the one this worker was built with (tried twice)" && w.asked.length === 3, "a pack wrong twice: refused: " + e);
}
// (the Python JIT's compiler, a file of its own: the same second try, and one wrong twice never runs)
for (const [what, wrong] of [["right the second time", 1], ["wrong twice", 2]]) {
  const jit = "lib/jit.test.json", said = [];
  files.set(jit, new TextEncoder().encode(J("globalThis.__JIT_RAN__ = true; module.exports = { host: jitHost };")));
  const w = await worker((f, i) => (i <= wrong ? flipped(files.get(f)) : undefined));
  globalThis.__SB_LIB__.jit = { file: jit, sha256: createHash("sha256").update(files.get(jit)).digest("hex") };
  delete globalThis.__JIT_RAN__;
  const { loadJit } = await import("./lib-lazy.ts?again=" + n), host = { R: { stderr: { write: (t) => said.push(t) } } }, c = loadJit(host);
  ok(J(w.asked) === J([[jit, false], [jit, true]]) && (wrong === 1 ? c?.host === host && said.length === 0 : c === null && !globalThis.__JIT_RAN__ && /not the chunk this worker was built with \(tried twice\)/.test(said.join(""))),
    `the JIT's compiler, ${what}: ${J(w.asked)} ${said.join("").trim()}`);
}
{
  const w = await worker((f) => flipped(files.get(f)));
  globalThis.__SB_FILES__ = { [file]: "blob:x" };
  globalThis.__SAGEBRUSH_FETCH_SYNC__ = () => (w.asked.push(1), flipped(files.get(file)));
  const e = said(w.read);
  ok(/not the chunk this worker was built with\)?$/.test(e ?? "") && w.asked.length === 1, "a downloaded file's own copy: no server to ask, one try: " + e);
}
{
  // (the sandbox's relay: only the first piece of a file asked for again says so)
  const ctrl = new Int32Array(new SharedArrayBuffer(16)), chunk = new Uint8Array(new SharedArrayBuffer(4)), posts = [];
  const get = brokerFetcher(ctrl, chunk, (m) => { posts.push(m); ctrl[1] = 1; ctrl[2] = Math.min(4, 6 - m.offset); ctrl[3] = 6; Atomics.store(ctrl, 0, 1); }, 300);
  get("a"); get("a", true);
  ok(J(posts.map((p) => p.again ?? false)) === J([false, false, true, false]), "the sandbox's relay passes it on, once for the file: " + J(posts));
}
{
  // (a failed answer's reason, passed on; a longer file's bytes left in the buffer are not part of it)
  const ctrl = new Int32Array(new SharedArrayBuffer(16)), chunk = new Uint8Array(new SharedArrayBuffer(64)).fill(120);
  const get = brokerFetcher(ctrl, chunk, () => { const b = new TextEncoder().encode("HTTP 503"); chunk.set(b); ctrl[1] = 3; ctrl[2] = b.length; Atomics.store(ctrl, 0, 1); }, 300);
  ok(said(() => get("u")) === "could not fetch u: HTTP 503", "the sandbox's relay says why a file didn't come: " + said(() => get("u")));
}

// ---- a mode's start (prefetchMode) asks first: its wrong answer was the first of the two tries
for (const [what, right, want] of [["wrong three times", 9, 2], ["right the second time", 2, 2], ["right at once", 1, 1]]) {
  const g = globalThis, w = await worker((f, i) => (i + 1 < right ? flipped(files.get(f)) : undefined)); // (i + 1: after the start's own request)
  const { prefetchMode } = await import("./lib-lazy.ts?again=" + n);
  const group = built.manifest.files["core.py"], modes = g.__SB_LIB__.modes, before = modes.sage;
  modes.sage = [group];
  let started = 0;
  await prefetchMode("sage", async (url) => (started++, right === 1 ? new Uint8Array(files.get(url.slice(g.__SB_BASE__.length))) : flipped(files.get(url.slice(g.__SB_BASE__.length)))), () => {});
  modes.sage = before;
  const e = said(w.read), all = started + w.asked.length, src = started && w.asked.filter(([f]) => f === file).length + 1;
  ok(src === want && (right === 9 ? /\(tried twice\)/.test(e ?? "") : e === null) && w.asked.every(([, again]) => again), `a mode's start, then its module, the file ${what}: ${src} requests (${all} with the compiled code's): ${e}`);
}

// ---- the page's side of the sandbox (fetchFor), on a server of its own
{
  const { RunnerWorker, ASK_AGAIN_MS } = await import("./notebook/runner-worker.js");
  const bytes = new TextEncoder().encode("right"), wrong = new TextEncoder().encode("wrong");
  const realFetch = globalThis.fetch, realNow = Date.now;
  let now = realNow(), reqs = [], reply = () => wrong;
  Date.now = () => now;
  globalThis.fetch = async (url, init) => { reqs.push(init.cache ?? "default"); const r = reply(reqs.length); return typeof r === "number" ? new Response("", { status: r }) : new Response(r); };
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  // (an interpreter: what fetchFor uses of one, and what it is answered)
  const interpreter = () => {
    const w = Object.assign(Object.create(RunnerWorker.prototype), { base: "http://site.test/", allowed: new Set(["http://site.test/a", "http://site.test/b"]), indexes: new Map([["http://site.test/index", [sha, () => new Set(["z"])]]]), zones: new Set(), mounted: new Set(["http://site.test/mine"]), ahead: new Map(), fetches: new AbortController(), down: new Downloads(() => {}), sizes: new Map(), given: new Set() });
    w.ask = (f, again) => new Promise((done) => { reqs = []; w.port = { postMessage: (m) => done({ got: m.bytes && new TextDecoder().decode(m.bytes), why: m.why, reqs }) }; w.fetchFor(1, "http://site.test/" + f, again); });
    return w;
  };
  try {
    const one = interpreter(), two = interpreter();
    let r = await one.ask("a", true);
    ok(r.got === "wrong" && J(r.reqs) === J(["reload"]), "asked again: one request, past the cache: " + J(r));
    r = await one.ask("a", true);
    ok(!r.got && r.reqs.length === 0 && /less than 10 s ago/.test(r.why), "asked again too soon: no request at all, and it says so: " + J(r));
    r = await two.ask("a", true);
    ok(!r.got && r.reqs.length === 0, "...nor for another interpreter of this page: " + J(r));
    r = await two.ask("b", true);
    ok(r.reqs.length === 1, "...another file is another matter");
    now += ASK_AGAIN_MS;
    r = await two.ask("a", true);
    ok(r.got === "wrong" && r.reqs.length === 1, "...and after ten seconds it is asked again");
    r = await one.ask("index");
    ok(!r.got && J(r.reqs) === J(["default", "reload"]) && /SHA-256 they must have \(tried twice\)$/.test(r.why), "an index wrong twice: refused after two requests, saying so: " + J(r));
    r = await two.ask("index");
    ok(!r.got && J(r.reqs) === J(["default"]) && /SHA-256 they must have; .*less than 10 s ago/.test(r.why), "...and a restarted interpreter's request doesn't go past the cache again: " + J(r));
    now += ASK_AGAIN_MS;
    reply = (i) => (i === 1 ? wrong : 503);
    r = await one.ask("index");
    ok(!r.got && r.reqs.length === 2 && /asked for again, which failed: HTTP 503$/.test(r.why), "an index wrong, then no answer: both said: " + J(r));
    now += ASK_AGAIN_MS;
    reply = (i) => (i === 1 ? wrong : bytes);
    r = await one.ask("index");
    ok(r.got === "right" && r.why === undefined && one.zones.has("http://site.test/z"), "an index wrong once: used, and its files allowed");
    reply = () => 404;
    r = await one.ask("a");
    ok(r.why === "HTTP 404", "a file of the build that isn't there: the status");
    r = await one.ask("mine");
    ok(!r.got && r.reqs.length === 1 && r.why === undefined, "a mounted file: no reason is given");
    r = await one.ask("other");
    ok(!r.got && r.reqs.length === 0 && r.why === undefined, "a file that isn't allowed: no request, no reason");
    // (a file read ahead, runner-worker.js early: given once, and never as the answer to `again`)
    now += ASK_AGAIN_MS;
    reply = () => wrong;
    ok((await one.early(["http://site.test/a"])) === true, "read ahead");
    r = await one.ask("a");
    ok(r.got === "wrong" && r.reqs.length === 0, "a file read ahead: given without a request: " + J(r));
    reply = () => bytes;
    r = await one.ask("a", true);
    ok(r.got === "right" && J(r.reqs) === J(["reload"]), "...its bytes were wrong: asked of the server past the cache: " + J(r));
    now += ASK_AGAIN_MS;
    reply = () => wrong;
    await one.early(["http://site.test/a"]);
    reply = () => bytes;
    r = await one.ask("a", true);
    ok(r.got === "right" && J(r.reqs) === J(["reload"]), "...and one still kept isn't the answer to `again`: " + J(r));
    r = await one.ask("a");
    ok(r.got === "right" && J(r.reqs) === J(["default"]), "...nor given afterwards: " + J(r));
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
}

// ---- the service worker's two functions, as web/sw.js has them, over a cache and a server of this test's
{
  const sw = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "sw.js"), "utf8");
  const part = (a, b) => { const i = sw.indexOf(a), j = sw.indexOf(b, i); if (i < 0 || j < 0) throw new Error("web/sw.js has no " + a); return sw.slice(i, j); };
  const code = part("let stallSaid = false;", "async function kept(") + part("const askedAgain = ", "// Optional package sets") + part("class Failed extends Error", "// the fetch job (");
  const good = new TextEncoder().encode("1234"), P = "/f", KEY = "http://site.test/f";
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", good)).toString("hex");
  const make = (answers, on = {}) => {
    const store = new Map(), reqs = [], STALLED = new Error("stalled"), k = (x) => String(x?.url ?? x);
    let hold = on.hold ?? 0;
    const cache = { match: async (x) => store.has(k(x)) ? { status: 200, redirected: false, body: store.get(k(x)) } : undefined, put: async (x, b) => void store.set(k(x), await b), delete: async (x) => { await on.delete?.(); return store.delete(k(x)); } };
    const env = {
      CACHE: "c", caches: { open: async () => cache }, wanted: new Map([[P, { size: 4, sha256: sha }]]), lazyKey: new Map([[P, KEY]]), offlineVerified: new Set(),
      INGEST: 0, READ_STALL_MS: 10000, STALLED, timeScale: 1, byob: async () => true, free: async () => Infinity, reserve: async () => () => {},
      hex: (b) => Buffer.from(b).toString("hex"), offlineSerial: (f) => f(), console: { warn() {} },
      readExact: async (b) => { if (hold-- > 0) throw STALLED; return b; },
      stored: (p, b, progress) => (progress?.(4), b),
      fetch: async (req, init) => { reqs.push(init ?? req); const a = answers[reqs.length - 1]; return { status: 200, ok: true, type: "basic", body: new TextEncoder().encode(a), clone() { return this; } }; },
    };
    const f = new Function(...Object.keys(env), code + "\nreturn { offlineKeep, fetchAndKeep };")(...Object.values(env));
    return { ...f, reqs, kept: () => store.has(KEY) && new TextDecoder().decode(store.get(KEY)), done: env.offlineVerified };
  };
  const job = () => { const c = new AbortController(); return { signal: c.signal, abort: () => c.abort(), bytes: 0, progress(n) { this.bytes += n; }, excluded: async () => false }; };
  const keep = (s, j) => s.offlineKeep(P, j).then((had) => ({ had }), (e) => ({ failed: e.message, tries: e.tries }));

  let s = make(["0234", "1234"]), j = job(), r = await keep(s, j);
  ok(r.had === false && s.kept() === "1234" && J(s.reqs.map((q) => q.cache)) === J(["default", "reload"]) && j.bytes === 4, "an offline file wrong once: asked for once more, past the cache: " + J(r));
  s = make(["0234", "1234"]); j = job();
  const cancelled = make(["0234", "1234"], { delete: () => j.abort() });
  r = await keep(cancelled, j);
  ok(r.failed === "cancelled" && cancelled.reqs.length === 1 && cancelled.kept() === false && j.bytes === 0, "cancelled while its wrong copy is deleted: no second request, nothing kept, nothing counted: " + J(r));
  j = job(); j.abort();
  r = await keep(s, j);
  ok(r.failed === "cancelled" && s.reqs.length === 0, "cancelled before it began: no request: " + J(r));
  s = make(["0234", "1234"], { hold: 1 }); j = job();
  r = await keep(s, j);
  ok(r.had === false && s.kept() === "1234" && s.done.has(P) && j.bytes === 4, "the first copy's check stalled: the second copy is checked, and good: " + J(r));
  s = make(["1234", "0234"], { hold: 1 });
  r = await keep(s, job());
  ok(r.failed === "digest" && r.tries === 2 && s.kept() === false, "...and a wrong second copy is checked too, and doesn't stay: " + J(r));

  const page = async (headers) => { const s = make(["1234"]); await s.fetchAndKeep(new Request(KEY, { headers }), KEY, P, { waitUntil() {} }); const q = s.reqs[0]; return { cache: q.cache, headers: Object.fromEntries(q.headers) }; };
  r = await page({ "Cache-Control": "no-cache", Range: "bytes=0-3" });
  ok(r.headers.range === "bytes=0-3" && r.headers["cache-control"] === "no-cache" && r.cache !== "reload", "a request that only says no-cache goes on as it came: " + J(r));
  r = await page({ "Cache-Control": "no-cache", "If-None-Match": '"again"', Accept: "x/y" });
  ok(r.cache === "reload" && J(r.headers) === J({ accept: "x/y" }), "the loader's second request: past the cache, without its two headers, with its others: " + J(r));
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
