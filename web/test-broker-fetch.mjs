// ci: web-browser/board-unit.1 order=26 runner=bun
// The runner's brokered fetch (web/broker-fetch.ts, the interpreter worker's only way to a file) is bounded: a request
// the page never answers fails within its bound, naming the file, rather than holding the run for good (#4894); an
// answer in pieces is put back together, and a failed one fails, as before.
//   bun web/test-broker-fetch.mjs
import { brokerFetchSync, BROKER_WAIT_MS } from "./broker-fetch.ts";

let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const fresh = (size = 4) => ({ ctrl: new Int32Array(new SharedArrayBuffer(16)), chunk: new Uint8Array(new SharedArrayBuffer(size)) });

// 1. no answer: given up at the bound, naming the file
{
  const { ctrl, chunk } = fresh();
  const asked = [];
  const t0 = Date.now();
  let err = null;
  try { brokerFetchSync(ctrl, chunk, (m) => asked.push(m), "https://example.test/lib/stats.json", 300); } catch (e) { err = e; }
  const took = Date.now() - t0;
  check(err && /could not fetch https:\/\/example\.test\/lib\/stats\.json: the page did not answer in 0\.3 s/.test(err.message), "a request never answered fails, naming the file: " + err?.message);
  check(took >= 280 && took < 2000, `at its bound (${took} ms)`);
  check(asked.length === 1 && asked[0].offset === 0, "asked once");
}
// 2. an answer in pieces (the page answering as it is asked): the whole file, in order
{
  const { ctrl, chunk } = fresh(4);
  const file = Uint8Array.from({ length: 10 }, (_, i) => i + 1);
  const page = (m) => {
    const n = Math.min(chunk.length, file.length - m.offset);
    chunk.set(file.subarray(m.offset, m.offset + n));
    Atomics.store(ctrl, 1, 1); Atomics.store(ctrl, 2, n); Atomics.store(ctrl, 3, file.length); Atomics.store(ctrl, 0, 1); Atomics.notify(ctrl, 0);
  };
  const got = brokerFetchSync(ctrl, chunk, page, "f", 300);
  check(got.length === 10 && got.every((v, i) => v === i + 1), "an answer in 3 pieces, put back together");
}
// 3. a failed answer fails at once, as before
{
  const { ctrl, chunk } = fresh();
  const t0 = Date.now();
  let err = null;
  try { brokerFetchSync(ctrl, chunk, () => { Atomics.store(ctrl, 1, 2); Atomics.store(ctrl, 0, 1); }, "g", 5000); } catch (e) { err = e; }
  check(err && err.message === "could not fetch g" && Date.now() - t0 < 1000, "a failed answer: could not fetch, at once");
}
check(BROKER_WAIT_MS >= 60000, "the shipped bound allows a whole chunk's download on a slow connection");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
