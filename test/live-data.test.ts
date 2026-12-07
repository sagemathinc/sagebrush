import test from "node:test";
import assert from "node:assert/strict";
import { checkParams, checkAnswer, datasetText, seabornDatasetUrl, waitForAnswer, writeAnswer, LIVE_MAX_BYTES, LIVE_MAX_POINTS, SEABORN_MAX_BYTES } from "../src/live-data";
import { fetchWith, hostLiveData, nodeLiveData } from "../src/live-data-node";
import { Worker } from "node:worker_threads";
import { join } from "node:path";
import * as net from "node:net";
import { INTR, INTR_GRADING } from "../src/runtime/interrupt";

// src/live-data.ts, the bridge's closed grammar and its wait (design-data-access r3.1 §1; grader's four edges
// and B6): the parameters' bounds, the answer's, the deadline (an injected clock), a Stop winning over an answer,
// and a late answer reaching no later call.

const buffer = () => new SharedArrayBuffer(8 + LIVE_MAX_BYTES);
const intr = () => new Int32Array(new SharedArrayBuffer(8));

test("the parameters: a closed form, checked to the character", () => {
  assert.deepEqual(checkParams("fred.series_observations", { series_id: "A".repeat(64) }), { params: { series_id: "A".repeat(64) } });
  for (const [op, p] of [
    ["fred.series_observations", { series_id: "A".repeat(65) }],
    ["fred.series_observations", { series_id: "" }],
    ["fred.series_observations", { series_id: "GDP-1" }],
    ["fred.series_observations", { series_id: "GDP", api_key: "x" }],
    ["fred.series_observations", { series_id: "GDP", realtime_start: "2020-01-01" }],
    ["fred.series_observations", { series_id: "GDP", observation_start: "2020-02-30" }],
    ["fred.series_observations", { series_id: "GDP", observation_end: "2020-1-1" }],
    ["fred.series_observations", { series_id: 7 }],
    ["fred.series_observations", Object.assign(Object.create({ series_id: "GDP" }), {})],
    ["fred.series_observations", ["GDP"]],
    ["fred.series", { series_id: "GDP" }],
  ] as [string, unknown][])
    assert.ok("refused" in checkParams(op, p), JSON.stringify(p));
  assert.deepEqual(checkParams("fred.series_observations", { series_id: "GDP", observation_start: "2024-02-29", observation_end: "2024-03-01" }), { params: { series_id: "GDP", observation_start: "2024-02-29", observation_end: "2024-03-01" } });
});

test("the answer: over its bounds, an unknown code or an extra field is unavailable, never part of it", () => {
  const n = LIVE_MAX_POINTS;
  assert.ok("ok" in checkAnswer({ ok: { dates: Array(n).fill("2020-01-01"), values: Array(n).fill(1) } }));
  for (const a of [
    { ok: { dates: Array(n + 1).fill("2020-01-01"), values: Array(n + 1).fill(1) } },
    { ok: { dates: ["2020-01-01"], values: [1], note: "x" } },
    { ok: { dates: ["2020-01-01"], values: [Infinity] } },
    { ok: { dates: ["2020-01-01"], values: ["1"] } },
    { ok: { dates: ["2020-13-01"], values: [1] } },
    { ok: { dates: ["2020-01-01"], values: [] } },
    { error: "teapot" },
    { error: "no_key", detail: "x" },
    null,
    "text",
  ])
    assert.deepEqual(checkAnswer(a), { error: "unavailable" }, JSON.stringify(a)?.slice(0, 80));
  assert.deepEqual(checkAnswer({ error: "no_key" }), { error: "no_key" });
  assert.deepEqual(checkAnswer({ ok: { dates: ["2020-01-01"], values: [null] } }), { ok: { dates: ["2020-01-01"], values: [null] } });
});

test("the wait: an answer, its deadline by an injected clock, a Stop winning, a late answer reaching no later call", () => {
  const b = buffer(), i = intr();
  assert.ok(writeAnswer(b, { error: "no_key" }));
  assert.ok(!writeAnswer(b, { error: "rate_limited" }), "written once");
  assert.deepEqual(waitForAnswer(b, i, 1000), { error: "no_key" });
  // (the deadline: 35 s by the clock it is given, here one that moves 10 s a look)
  let t = 0;
  const clock = () => (t += 10_000);
  const late = buffer();
  assert.deepEqual(waitForAnswer(late, i, 35_000, clock, 1), { error: "timeout" });
  // a late answer, to the timed-out call's buffer, reaches the next call nothing: it waits on its own
  writeAnswer(late, { ok: { dates: ["2020-01-01"], values: [1] } });
  t = 0;
  assert.deepEqual(waitForAnswer(buffer(), i, 35_000, clock, 1), { error: "timeout" });
  // a Stop wins, also over an answer already there
  const stopped = buffer();
  writeAnswer(stopped, { ok: { dates: ["2020-01-01"], values: [1] } });
  Atomics.or(i, 0, 1);
  assert.deepEqual(waitForAnswer(stopped, i, 1000), { error: "interrupted" });
  // a length that isn't in the buffer, or bytes that aren't the closed form: unavailable
  const odd = buffer(), ctl = new Int32Array(odd, 0, 2);
  Atomics.store(ctl, 1, LIVE_MAX_BYTES + 1);
  Atomics.store(ctl, 0, 1);
  assert.deepEqual(waitForAnswer(odd, intr(), 1000), { error: "unavailable" });
  const junk = buffer(), jc = new Int32Array(junk, 0, 2);
  new Uint8Array(junk, 8, 3).set([0x7b, 0xff, 0x7d]);
  Atomics.store(jc, 1, 3);
  Atomics.store(jc, 0, 1);
  assert.deepEqual(waitForAnswer(junk, intr(), 1000), { error: "unavailable" });
});

test("grader's r691 pins: the Gregorian leap rule; an answer too big for its buffer written as unavailable", () => {
  // (C4: a century is a leap year only every 400 years)
  for (const [d, ok] of [["1900-02-29", false], ["2000-02-29", true], ["2100-02-29", false], ["2024-02-29", true], ["2023-02-29", false]] as [string, boolean][])
    assert.equal("params" in checkParams("fred.series_observations", { series_id: "GDP", observation_start: d }), ok, d);
  // (C12: past the buffer, the answer written is unavailable, never a partial one nor an error thrown)
  const small = new SharedArrayBuffer(8 + 30);
  const big = { ok: { dates: Array(5).fill("2020-01-01"), values: Array(5).fill(1) } } as const;
  assert.ok(JSON.stringify(big).length > 30);
  assert.ok(writeAnswer(small, big as any));
  assert.deepEqual(waitForAnswer(small, intr(), 1000), { error: "unavailable" });
});

test("seaborn.dataset: only {name}, a name no path or query can be made of; the one URL; text answers, bounded", () => {
  for (const n of ["tips", "a", "A-b_9", "x".repeat(64)]) assert.deepEqual(checkParams("seaborn.dataset", { name: n }), { params: { name: n } });
  for (const p of [
    { name: "" }, { name: "x".repeat(65) }, { name: "../tips" }, { name: "tips.csv" }, { name: "tips?x=1" }, { name: "a/b" },
    { name: "tips#" }, { name: "t%69ps" }, { name: "tïps" }, { name: "tips\n" }, { name: 7 }, { name: ["tips"] },
    { name: "tips", url: "https://example.com/x.csv" }, {}, Object.assign(Object.create({ name: "tips" }), {}), "tips",
  ] as unknown[])
    assert.ok("refused" in checkParams("seaborn.dataset", p), JSON.stringify(p));
  assert.equal(seabornDatasetUrl("tips"), "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/tips.csv");
  // (an answer of one operation's form is unavailable as the other's)
  assert.deepEqual(checkAnswer({ ok: { text: "a,b\n1,2\n" } }, "seaborn.dataset"), { ok: { text: "a,b\n1,2\n" } });
  assert.deepEqual(checkAnswer({ ok: { text: "a,b\n" } }), { error: "unavailable" });
  assert.deepEqual(checkAnswer({ ok: { dates: [], values: [] } }, "seaborn.dataset"), { error: "unavailable" });
  for (const ok of [{ text: "a\u0000b" }, { text: "a\u001bb" }, { text: 5 }, { text: "a", more: 1 }, { text: "x".repeat(SEABORN_MAX_BYTES + 1) }])
    assert.deepEqual(checkAnswer({ ok }, "seaborn.dataset"), { error: "unavailable" }, JSON.stringify(ok).slice(0, 40));
  assert.deepEqual(checkAnswer({ error: "not_found" }, "seaborn.dataset"), { error: "not_found" });
  assert.equal(datasetText(new Uint8Array([0x61, 0xff])), null, "not UTF-8");
  assert.equal(datasetText(new TextEncoder().encode("é,\t\r\n")), "é,\t\r\n");
  assert.equal(datasetText(new Uint8Array(SEABORN_MAX_BYTES + 1).fill(0x61)), null);
  // (the largest such file fits the answer's buffer as JSON)
  const b = new SharedArrayBuffer(8 + LIVE_MAX_BYTES);
  const big = "x,y\n".repeat(SEABORN_MAX_BYTES / 4);
  assert.ok(writeAnswer(b, { ok: { text: big } }));
  assert.deepEqual(waitForAnswer(b, intr(), 1000, undefined, undefined, "seaborn.dataset"), { ok: { text: big } });
});

test("the command line's seaborn.dataset: the one URL, once per name, its errors; FRED and graded runs unavailable", () => {
  const urls: string[] = [];
  const stub = (body: Uint8Array | { error: "not_found" | "unavailable" | "timeout" }) => (u: string) => (urls.push(u), body);
  const csv = new TextEncoder().encode("total_bill,tip\n1,2\n");
  const name = "cli_" + Math.random().toString(36).slice(2, 10);
  assert.equal(hostLiveData("seaborn.dataset", JSON.stringify({ name }), stub(csv)), JSON.stringify({ ok: { text: "total_bill,tip\n1,2\n" } }));
  assert.deepEqual(urls, [`https://raw.githubusercontent.com/mwaskom/seaborn-data/master/${name}.csv`]);
  // (kept: not fetched again)
  assert.deepEqual(nodeLiveData("seaborn.dataset", { name }, stub(new Uint8Array(0))), { ok: { text: "total_bill,tip\n1,2\n" } });
  assert.equal(urls.length, 1);
  for (const [got, want] of [[{ error: "not_found" }, "not_found"], [{ error: "timeout" }, "timeout"], [{ error: "unavailable" }, "unavailable"],
    [new Uint8Array([0x61, 0xff]), "unavailable"], [new Uint8Array([0x61, 0x00]), "unavailable"], [new Uint8Array(SEABORN_MAX_BYTES + 1).fill(0x61), "unavailable"]] as const)
    assert.deepEqual(nodeLiveData("seaborn.dataset", { name: "e_" + Math.random().toString(36).slice(2) }, stub(got as any)), { error: want });
  // refused before anything is fetched: a bad name, extra parameters, an unknown operation, FRED (no key here)
  urls.length = 0;
  for (const [op, p] of [["seaborn.dataset", '{"name":"../x"}'], ["seaborn.dataset", '{"name":"x","url":"https://e.com"}'], ["seaborn.dataset", "not json"],
    ["seaborn.get", '{"name":"x"}'], ["fred.series_observations", '{"series_id":"GDP"}'], [7, "{}"]] as const)
    assert.equal(hostLiveData(op, p, stub(csv)), '{"error":"unavailable"}', `${op} ${p}`);
  assert.deepEqual(urls, []);
  // never in a graded run
  Atomics.or(INTR, 0, INTR_GRADING);
  try {
    assert.equal(hostLiveData("seaborn.dataset", '{"name":"graded"}', stub(csv)), '{"error":"unavailable"}');
  } finally {
    Atomics.and(INTR, 0, ~INTR_GRADING);
  }
  assert.deepEqual(urls, []);
});

test("the answers' edges (review round 1): C1 controls, the JSON past the buffer at the byte cap, not_found only a dataset's", () => {
  // (U+0085, NEL, among the C1 controls: refused as the C0 ones are)
  for (const c of ["\u0085", "\u0080", "\u009f"]) {
    assert.equal(datasetText(new TextEncoder().encode(`a,"x${c}y"\n`)), null, c.codePointAt(0)!.toString(16));
    assert.deepEqual(checkAnswer({ ok: { text: `a${c}` } }, "seaborn.dataset"), { error: "unavailable" });
  }
  // (a file within the byte cap whose escapes make its JSON larger than the bridge's buffer: unavailable, on every side)
  const quotes = "x\n" + '"'.repeat(SEABORN_MAX_BYTES - 2);
  assert.equal(new TextEncoder().encode(quotes).length, SEABORN_MAX_BYTES);
  assert.ok(datasetText(new TextEncoder().encode(quotes)) !== null);
  assert.deepEqual(checkAnswer({ ok: { text: quotes } }, "seaborn.dataset"), { error: "unavailable" });
  assert.deepEqual(nodeLiveData("seaborn.dataset", { name: "q_" + Math.random().toString(36).slice(2) }, () => new TextEncoder().encode(quotes)), { error: "unavailable" });
  // (FRED's answers never say not_found)
  assert.deepEqual(checkAnswer({ error: "not_found" }), { error: "unavailable" });
  assert.deepEqual(checkAnswer({ error: "not_found" }, "fred.series_observations"), { error: "unavailable" });
  assert.deepEqual(checkAnswer({ error: "not_found" }, "seaborn.dataset"), { error: "not_found" });
});

test("the command line keeps every dataset of a session: the first again after seventeen others, not fetched again", () => {
  const tag = Math.random().toString(36).slice(2, 8);
  let n = 0;
  const csv = (u: string) => (n++, new TextEncoder().encode(`url\n${u}\n`));
  for (let i = 0; i < 18; i++) assert.ok("ok" in nodeLiveData("seaborn.dataset", { name: `k${tag}_${i}` }, csv));
  assert.equal(n, 18);
  const again = nodeLiveData("seaborn.dataset", { name: `k${tag}_0` }, () => ({ error: "unavailable" }));
  assert.deepEqual(again, { ok: { text: `url\nhttps://raw.githubusercontent.com/mwaskom/seaborn-data/master/k${tag}_0.csv\n` } });
});

// (an HTTP server in a thread of its own: the test's thread is blocked while the run waits, as Python's is)
function server(): Promise<{ port: number; worker: Worker }> {
  const w = new Worker(`
    const http = require("node:http");
    const { parentPort } = require("node:worker_threads");
    const s = http.createServer((req, res) => {
      if (req.url === "/tips.csv") { res.writeHead(200, { "content-type": "text/csv" }); res.end("total_bill,tip\\n1,2\\n"); }
      else if (req.url === "/moved.csv") { res.writeHead(302, { location: "/tips.csv" }); res.end(); }
      else if (req.url === "/stall.csv") { res.writeHead(200); res.write("a"); }
      else { res.writeHead(404); res.end("404: Not Found"); }
    });
    s.listen(0, "127.0.0.1", () => parentPort.postMessage(s.address().port));`, { eval: true });
  return new Promise((ok) => w.once("message", (port) => ok({ port, worker: w })));
}

test("the command line's fetch runs in a worker of the CLI's own entry: a body, a 404, a redirect refused, a deadline, a Ctrl-C", async () => {
  const entry = join(__dirname, "..", "src", "cli.js");
  const { port, worker } = await server();
  try {
    const at = (p: string) => `http://127.0.0.1:${port}${p}`;
    const got = fetchWith(at("/tips.csv"), { entry });
    assert.ok(got instanceof Uint8Array);
    assert.equal(new TextDecoder().decode(got as Uint8Array), "total_bill,tip\n1,2\n");
    assert.deepEqual(fetchWith(at("/nope.csv"), { entry }), { error: "not_found" });
    assert.deepEqual(fetchWith(at("/moved.csv"), { entry }), { error: "unavailable" });
    // (a body that never ends: past the deadline, a timeout, the run going on)
    const t0 = Date.now();
    assert.deepEqual(fetchWith(at("/stall.csv"), { entry, deadlineMs: 1500 }), { error: "timeout" });
    assert.ok(Date.now() - t0 < 5000);
    // (a Ctrl-C while it waits, set from another thread as the CLI's front sets it: interrupted at once)
    const { INTR } = require("../src/runtime/interrupt") as { INTR: Int32Array };
    assert.ok(INTR.buffer instanceof SharedArrayBuffer, "the interrupt word is shared memory here");
    {
      const ctrl = new Worker(`const { workerData } = require("node:worker_threads"); setTimeout(() => Atomics.or(new Int32Array(workerData), 0, 1), 300);`, { eval: true, workerData: INTR.buffer });
      const t1 = Date.now();
      try {
        assert.equal(hostLiveData("seaborn.dataset", '{"name":"stalled_' + port + '"}', (u) => fetchWith(at("/stall.csv"), { entry })), '{"error":"interrupted"}');
        assert.ok(Date.now() - t1 < 5000, `${Date.now() - t1} ms`);
        assert.equal(Atomics.load(INTR, 0) & 1, 0, "the Ctrl-C consumed: it is the one KeyboardInterrupt");
      } finally {
        await ctrl.terminate();
      }
    }
    // (no entry to start a worker from: unavailable)
    assert.deepEqual(fetchWith(at("/tips.csv"), { entry: null }), { error: "unavailable" });
  } finally {
    await worker.terminate();
  }
});
