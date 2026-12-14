// ci: web-browser/board-unit.1 order=26 runner=bun
// The runner's brokered fetch (web/broker-fetch.ts, the interpreter worker's only way to a file) is bounded: a request
// the page never answers fails within its bound, naming the file, rather than holding the run for good (#4894); and the
// broker is not used again after that, so the late answer to it can never be read as another request's (Codex on
// #5080). An answer in pieces is put back together, and a failed one fails, as before.
//   bun web/test-broker-fetch.mjs
import { brokerFetcher, BROKER_WAIT_MS } from "./broker-fetch.ts";

let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const fresh = (size = 4) => ({ ctrl: new Int32Array(new SharedArrayBuffer(16)), chunk: new Uint8Array(new SharedArrayBuffer(size)) });
const reply = (ctrl, chunk, bytes) => { chunk.set(bytes); Atomics.store(ctrl, 1, 1); Atomics.store(ctrl, 2, bytes.length); Atomics.store(ctrl, 3, bytes.length); Atomics.store(ctrl, 0, 1); Atomics.notify(ctrl, 0); };
const attempt = (f, url) => { try { return { bytes: f(url) }; } catch (e) { return { error: e }; } };

// 1. no answer: given up at the bound, naming the file; then its late answer arrives, and the next request must not
//    take it for its own: the broker is given up, saying to restart
{
  const { ctrl, chunk } = fresh();
  const asked = [];
  let answerNow = null;
  const fetch = brokerFetcher(ctrl, chunk, (m) => { asked.push(m); answerNow?.(); }, 300);
  const t0 = Date.now();
  const a = attempt(fetch, "https://example.test/lib/a.json");
  const took = Date.now() - t0;
  check(a.error && /could not fetch https:\/\/example\.test\/lib\/a\.json: the page did not answer in 0\.3 s/.test(a.error.message), "a request never answered fails, naming the file: " + a.error?.message);
  check(took >= 280 && took < 2000, `at its bound (${took} ms)`);
  check(asked.length === 1 && asked[0].offset === 0, "asked once");
  // (A's answer, late: it arrives while B, if B were asked, would be waiting for its own)
  answerNow = () => reply(ctrl, chunk, Uint8Array.of(65, 65));
  const b = attempt(fetch, "https://example.test/lib/b.json");
  check(!b.bytes && /could not fetch https:\/\/example\.test\/lib\/b\.json: the page stopped answering \(no answer for https:\/\/example\.test\/lib\/a\.json in 0\.3 s\); restart the interpreter/.test(b.error?.message ?? ""), "after it, a request fails at once, never given another's bytes: " + (b.error?.message ?? JSON.stringify([...b.bytes])));
  check(asked.length === 1, "and the page isn't asked again on a broker given up");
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
  const fetch = brokerFetcher(ctrl, chunk, page, 300);
  const got = fetch("f");
  check(got.length === 10 && got.every((v, i) => v === i + 1), "an answer in 3 pieces, put back together");
  check(fetch("f").length === 10, "and the broker answers again after it");
}
// 3. a failed answer fails at once, as before, and doesn't give the broker up
{
  const { ctrl, chunk } = fresh();
  let fail = true;
  const fetch = brokerFetcher(ctrl, chunk, () => { if (fail) { Atomics.store(ctrl, 1, 2); Atomics.store(ctrl, 0, 1); } else reply(ctrl, chunk, Uint8Array.of(7)); }, 5000);
  const t0 = Date.now();
  const g = attempt(fetch, "g");
  check(g.error?.message === "could not fetch g" && Date.now() - t0 < 1000, "a failed answer: could not fetch, at once");
  fail = false;
  check(attempt(fetch, "h").bytes?.[0] === 7, "a failed answer leaves the broker usable");
}
check(BROKER_WAIT_MS >= 300000, "the shipped bound allows a whole chunk's download on a slow connection");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
