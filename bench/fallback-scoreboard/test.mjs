// Offline checks using native outputs. Optionally re-score a saved python.json.
import assert from "node:assert/strict";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { runNotebook } from "./browser.mjs";
import { dir, hash, json, pin, rows, perfRow } from "./common.mjs";
import { budgetFailure, score, table } from "./score.mjs";

const corpus = rows(), { expected, ...oracle } = json(join(dir, "ORACLE.json"));
assert.equal(oracle.integrity, pin().integrity);
assert.equal(oracle.corpus_sha256, hash(JSON.stringify(corpus)));
assert.deepEqual(Object.keys(expected), corpus.map(r => r.id));

// Exercise the same serialized function as DevTools, with a one-cell snapshot.
async function capture(row, outputs, ok, globals = {}) {
  const notebook = {
    mode: "cpython", setReactive() {}, setMode() {},
    cells: () => [{ ta: { value: row.code[0] } }],
    run: () => ({ ok }), snapshot: () => ({ cells: [{ outputs }] }),
  };
  return structuredClone(await runInNewContext(`(${runNotebook})(row)`, {
    row, window: { sagebrush: { notebook } }, performance, clearTimeout,
    MutationObserver: class { observe() {} disconnect() {} }, ...globals,
  }));
}

// Native CPython 3.14.10: print to stderr, flush, then open('absent.txt').
const missing = corpus.find(r => r.id === "missing");
const failure = text => capture(missing, [{ output_type: "stream", name: "stderr", text }], false);
const traceback = 'Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nFileNotFoundError: [Errno 44] No such file or directory: \'absent.txt\'\n';
assert.equal(score(missing, expected.missing, await failure(traceback)).status, "pass");
for (const stderr of ["before\n", "before"]) {
  const actual = await failure(stderr + traceback);
  const ref = structuredClone(expected.missing);
  ref.cells[0].unshift({ stderr });
  assert.equal(score(missing, ref, actual).status, "pass");
  assert.equal(score(missing, expected.missing, actual).status, "fail");
}
assert.deepEqual((await failure("before\nKeyboardInterrupt\n")).cells[0],
  [{ stderr: "before\n" }, { error: "KeyboardInterrupt", message: "" }]);

const scatter = corpus.find(r => r.id === "scatter");
// First 36 bytes of the native scatter PNG. Replay the browser decoder's
// rejection after checking that capture actually passed it the broken image.
const truncated = "iVBORw0KGgoAAAANSUhEUgAAAWkAAAESCAYAAAA/niRMAAAA";
function figure(png, createImageBitmap, OffscreenCanvas) {
  return capture(scatter, [{ data: { "image/png": png } }], true, {
    Blob, Uint8Array: { fromBase64: s => Buffer.from(s, "base64") }, createImageBitmap, OffscreenCanvas,
  });
}
const broken = await figure(truncated, async blob => {
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), Buffer.from(truncated, "base64"));
  throw new DOMException("The source image could not be decoded.", "InvalidStateError");
});
assert.deepEqual(score(scatter, expected.scatter, broken), { status: "fail", reason: "undecodable PNG" });
await assert.rejects(figure(truncated, () => { throw Error("capture unavailable"); }), /capture unavailable/);

// Sparse samples from native Agg 3.10.8. The black axis keeps even the
// marker-free image nonblank. Remove each color independently, then all.
const { width, height } = expected.scatter.cells[0][0].image;
const markers = [[55, 20, 255, 0, 0], [196, 230, 0, 128, 0], [337, 88, 0, 0, 255]];
for (const omit of [null, ...markers, "all"]) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  data.set([0, 0, 0], 4 * (12 * width + 42));
  for (const marker of markers) {
    const [x, y, ...rgb] = marker;
    if (omit !== marker && omit !== "all") data.set(rgb, 4 * (y * width + x));
  }
  const actual = await figure("", () => ({ width, height, close() {} }), class {
    getContext() { return { fillRect() {}, drawImage() {}, getImageData: () => ({ data }) }; }
  });
  assert.equal(score(scatter, expected.scatter, actual).status, omit ? "fail" : "pass");
}

function check(row, mutate, status) {
  const ref = expected[row.id];
  const actual = { ...structuredClone(ref), elapsed_ms: row.code.map(() => 1), first_ms: 1, interrupted: !!row.stop };
  if (row.category === "perf") Object.assign(actual, { ready_ms: 1, bytes: row.budget_bytes });
  mutate(actual);
  assert.equal(score(row, ref, actual).status, status, row.id);
}
for (const row of corpus) {
  const cold = row.category === "cold-start";
  check(row, () => {}, cold ? "report" : "pass");
  check(row, a => a.cells.at(-1).pop(), cold ? "skip" : "fail");
}
function probe(id, mutate, status = "fail") {
  check(corpus.find(r => r.id === id), mutate, status);
}
probe("perf-cold", a => a.bytes++);
probe("perf-cold", a => a.bytes = 0);
probe("perf-cold", a => a.bytes = 1, "pass");
check({ ...corpus.find(r => r.id === "perf-cached"), min_bytes: 2, budget_bytes: 5 }, a => a.bytes = 1, "fail");
probe("perf-cached", a => a.bytes = 0, "pass");
probe("perf-cached", a => a.bytes = 1);
probe("perf-cached", a => delete a.bytes);
probe("perf-restart", a => a.ready_ms = null);
probe("perf-restart", a => a.first_ms = 12001);
probe("perf-cold", a => { a.first_ms = 31000; a.ready_ms = 30001; });
probe("perf-refusal", a => a.cells.pop());
probe("perf-refusal", a => a.issue = "crash");
probe("import-pandas", a => a.cells[0][0].stdout = "other\n");
probe("dict-frame", a => delete a.cells[0][0]["text/html"]);
probe("read-text", a => a.cells[0][0].stdout = a.cells[0][0].stdout.trim());
probe("linear-solve", a => a.cells[0][0]["text/plain"] = "[2.000000001,3]", "pass");
for (const text of ["[2,3.001]", "[2,3,0]", "[[2,3]]", "2,3", "[2,null]"])
  probe("linear-solve", a => a.cells[0][0]["text/plain"] = text);
probe("line", a => a.cells[0][0].image.nonblank = false);
probe("scatter", a => a.cells[0][0].image.width++);
probe("scatter", a => a.issue = "notebook setup or capture failed", "skip");
probe("busy-stop", a => a.interrupted = false);
probe("busy-stop", a => a.elapsed_ms[0] = 2000, "pass");
probe("busy-stop", a => a.elapsed_ms[0] = 2001);
probe("huge-array", a => a.cells[1][0].error = "ValueError");
probe("huge-array", a => a.elapsed_ms[1] = 2001);
probe("write-text", a => delete a.writes["answer.txt"]);
probe("write-csv", a => a.writes["out.csv"] = "changed");
probe("savefig", a => a.writes["plot.png"].nonblank = false);
probe("cached", a => a.first_ms = null, "skip");
console.log(`ok: ${corpus.length} native outputs, missing outputs and targeted mutations`);

function replay(run) {
  // Only this immutable first perf snapshot lacks cell outputs. Its exception
  // class was recorded at run time and cannot be independently re-scored.
  const aggregate = hash(JSON.stringify(run)) === "40960eee92211f2c950b0dab247c73bc45bce1aa8eaac5e0df342e5c5c1f7547";
  const inputs = aggregate ? corpus.map(({ min_bytes, ...row }) => row)
    : run.perf || run.oracle.corpus_sha256 === oracle.corpus_sha256
      ? corpus : corpus.filter(r => r.category !== "perf");
  assert.deepEqual(run.oracle, { ...oracle, generated: run.oracle.generated,
    corpus_sha256: hash(JSON.stringify(inputs)) });
  const recorded = run.perf ? corpus.filter(perfRow) : inputs;
  assert.equal(run.rows.length, recorded.length);
  for (const [i, { actual, ...record }] of run.rows.entries()) {
    const row = recorded[i], { id, category } = row;
    if (aggregate) {
      assert.equal(record.id, id);
      assert.equal(record.category, category);
      const reason = budgetFailure(row, actual);
      if (reason || record.status === "pass") assert.equal(reason, record.reason);
    } else {
      assert.deepEqual(record, { id, category, ...score(row, expected[id], actual) });
    }
  }
  if (aggregate) console.log("Historical aggregate only. Checked budgets and Stop, no saved cell outputs.");
}

const sample = { perf: true, oracle, rows: corpus.filter(perfRow).map(row => ({
  id: row.id, category: row.category, status: "pass",
  actual: { ...expected[row.id], first_ms: 2, ready_ms: 1, bytes: row.budget_bytes,
    elapsed_ms: row.code.map(() => 1), interrupted: !!row.stop },
})) };
replay(sample);
assert.throws(() => replay({ ...sample, rows: sample.rows.slice(1) }));
const wrong = structuredClone(sample);
wrong.rows.find(r => r.id === "perf-restart").actual.cells[1][0].stdout = "wrong";
assert.throws(() => replay(wrong));

if (process.argv[2]) {
  const run = json(process.argv[2]);
  replay(run);
  console.log(table(run));
}
