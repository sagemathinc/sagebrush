// The functions of bench/njit/coverage.py, unmarked and marked: the same results, the ones that compile still do, and
// none is slower for being marked.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const NOT_YET = `mandel_complex calls_unmarked list_append comprehension total_f32 total_i32`.split(/\s+/);

test("marking a function never makes it slower, and its result is the same", () => {
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "bench/njit/coverage.py", "--check"], { encoding: "utf8" });
  const rows = out.trim().split("\n").map(line => line.split(" "));
  assert.equal(rows.length, 58, out);
  assert.deepEqual(rows.filter(r => r[2] !== "same").map(r => r[0]), []);
  assert.deepEqual(rows.filter(r => r[3] !== "fine").map(r => r.join(" ")), []);
  assert.deepEqual(rows.filter(r => r[1] !== "compiled").map(r => r[0]), NOT_YET);
});

test("the smallest marked functions cost no more than a fraction of a microsecond a call", () => {
  // Without a loop there is nothing to gain: such a call has to cost next to nothing. (Codex measured 0.23 microseconds.)
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "bench/njit/small_calls.py"], { encoding: "utf8" });
  const rows = out.trim().split("\n").slice(2).map(line => line.split("|").map(x => x.trim()));
  assert.equal(rows.length, 10, out);
  for (const [, name, loop, plain, marked] of rows) assert.ok(Number(marked) - Number(plain) < (loop === "yes" ? 1500 : 300), `${name}\n${out}`);
});

test("one operation on whole arrays is never slower for being marked, alone or in a loop", () => {
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "bench/njit/array_ops.py", "--check"], { encoding: "utf8" });
  const rows = out.trim().split("\n");
  assert.equal(rows.length, 138, out);
  assert.deepEqual(rows.filter(r => !r.includes(" same fine ")), []);
});
