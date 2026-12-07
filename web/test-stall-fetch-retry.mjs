// ci: checks.3 order=158 runner=bun
// The runner's chunk fetch tried again for a passing failure (web/stall-fetch.js fetchMovingRetried, used by the page
// for the runner: web/notebook/runner-worker.js fetchFor; plan v3.24 §8.1 item 3, #5398): a dropped connection, a 5xx
// or 429 gets two more tries, after 250 ms and 1 s, and the bytes of the first that works; a 404, another 4xx, a
// stall or a caller's abort is said at once; after three passing failures, the last one is said.
//   bun web/test-stall-fetch-retry.mjs
import { readFileSync } from "node:fs";
import { RETRY_DELAYS_MS, fetchMovingRetried, stalledError, transientFetch } from "./stall-fetch.js";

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
{ const r = await run(["drop", 502]); ok(same(r.value) && r.calls === 3 && JSON.stringify(r.slept) === "[250,1000]", "a dropped connection, a 502, then the bytes: the bytes, after 250 ms and 1 s"); }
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
ok(transientFetch(new TypeError("Failed to fetch")) && transientFetch({ status: 500 }) && transientFetch({ status: 429 }) && !transientFetch({ status: 404 }) && !transientFetch(stalledError(20000)) && !transientFetch(new TypeError("x"), { aborted: true }),
  "passing: no status, 5xx, 429; not: other statuses, a stall, an aborted request");
// (the real wait: about its length)
{
  let calls = 0;
  globalThis.fetch = async () => (calls++ === 0 ? new Response("", { status: 503 }) : new Response(BYTES));
  const t = Date.now();
  const v = await fetchMovingRetried("https://x.example/a", {}, { delays: [120] });
  const ms = Date.now() - t;
  ok(same(v) && ms >= 110 && ms < 2000, `the default wait waits (${ms} ms for 120)`);
}
// (the page's fetch for the runner goes through it, with its options as before)
{
  const src = readFileSync(new URL("./notebook/runner-worker.js", import.meta.url), "utf8");
  ok(/import \{ fetchMovingRetried \} from "\.\.\/stall-fetch\.js";/.test(src) && /await fetchMovingRetried\(raw, \{ redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" \}\)/.test(src) && !/\bfetchMoving\(/.test(src), "web/notebook/runner-worker.js fetchFor fetches through fetchMovingRetried, credentials omitted, no redirect");
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
