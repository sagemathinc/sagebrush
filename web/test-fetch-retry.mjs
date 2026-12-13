// ci: checks.3 order=155 runner=bun
// A lazy asset's synchronous fetch tried again for a passing failure (web/fetch-retry.ts, used by web/lib-lazy.ts
// fetchSync; plan v3.24 §8.1 item 3): a dropped connection, a 5xx or 429 gets two more tries, after 250 ms and 1 s,
// and the value of the first that works; a 404, another 4xx or a timeout is said at once; after three passing
// failures, the last one is said.  And lib-lazy's fetchSync goes through it.
//   bun web/test-fetch-retry.mjs
import { readFileSync } from "node:fs";
import { RETRY_DELAYS_MS, retrySync, transient } from "./fetch-retry.ts";

let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const http = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const dropped = () => Object.assign(new Error("A network error occurred."), { name: "NetworkError" });
const timeout = () => Object.assign(new Error("no answer within 60 s"), { timeout: true });
// (an attempt that fails with these errors in turn, then answers "bytes"; the waits it was given, recorded)
const run = (errors) => {
  const slept = [];
  let calls = 0;
  const attempt = () => { const e = errors[calls++]; if (e) throw e(); return "bytes"; };
  try { return { value: retrySync(attempt, RETRY_DELAYS_MS, (ms) => slept.push(ms)), calls, slept }; }
  catch (e) { return { error: e, calls, slept }; }
};

ok(JSON.stringify(RETRY_DELAYS_MS) === "[250,1000]", "two more tries, after 250 ms and 1 s");
{ const r = run([]); ok(r.value === "bytes" && r.calls === 1 && r.slept.length === 0, "an answer at once: one request, no wait"); }
{ const r = run([() => http(503)]); ok(r.value === "bytes" && r.calls === 2 && JSON.stringify(r.slept) === "[250]", "a 503, then an answer: the answer, after 250 ms"); }
{ const r = run([dropped, () => http(502)]); ok(r.value === "bytes" && r.calls === 3 && JSON.stringify(r.slept) === "[250,1000]", "a dropped connection, a 502, then an answer: the answer, after 250 ms and 1 s"); }
{ const r = run([() => http(429)]); ok(r.value === "bytes" && r.calls === 2, "a 429, then an answer: the answer"); }
{ const r = run([() => http(500), () => http(500), () => http(503)]); ok(r.error?.status === 503 && r.calls === 3 && r.slept.length === 2, "three 5xx: the last one is said, after three requests"); }
{ const r = run([() => http(404)]); ok(r.error?.status === 404 && r.calls === 1 && r.slept.length === 0, "a 404: said at once, one request"); }
{ const r = run([() => http(403)]); ok(r.error?.status === 403 && r.calls === 1, "a 403: said at once"); }
{ const r = run([timeout]); ok(r.error?.timeout === true && r.calls === 1 && r.slept.length === 0, "a timeout: said at once (it already waited its bound)"); }
{ const r = run([() => http(503), () => http(404)]); ok(r.error?.status === 404 && r.calls === 2, "a 503, then a 404: the 404, no third request"); }
ok(transient(dropped()) && transient(http(500)) && transient(http(599)) && transient(http(429)) && !transient(http(400)) && !transient(http(410)) && !transient(timeout()) && !transient({ status: 0 }),
  "passing: no status, 5xx, 429; not: other statuses (a 0 included), a timeout");
// (the real wait: about its length, in this thread)
{ const t = Date.now(); let calls = 0; retrySync(() => { if (calls++ === 0) throw http(503); return 1; }, [120]); const ms = Date.now() - t; ok(ms >= 110 && ms < 2000, `the default wait waits (${ms} ms for 120)`); }
// (lib-lazy's fetchSync tries again through it; a timeout is marked as one, so it isn't)
{
  const src = readFileSync(new URL("./lib-lazy.ts", import.meta.url), "utf8");
  ok(/import \{ retrySync \} from "\.\/fetch-retry";/.test(src) && /return retrySync\(\(\) => fetchOnce\(url\)\);/.test(src), "web/lib-lazy.ts fetchSync goes through retrySync");
  ok(/TimeoutError[^\n]*\{ timeout: true \}/.test(src), "…and its timeout error is marked as a timeout");
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
