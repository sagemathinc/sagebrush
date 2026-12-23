// The functions of bench/njit/coverage.py, unmarked and marked: the same results, the ones that compile still do, and
// none is slower for being marked.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const NOT_YET = `total_enumerate dot_zip cumsum_like life trace_flat window_max window_sum smooth normalize_rows mandel_complex calls_unmarked
  rmse gaussian power_iteration where_mask list_append comprehension default_argument random_walk total_f32 total_i32 checked`.split(/\s+/);

test("marking a function never makes it slower, and its result is the same", () => {
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "bench/njit/coverage.py", "--check"], { encoding: "utf8" });
  const rows = out.trim().split("\n").map(line => line.split(" "));
  assert.equal(rows.length, 58, out);
  assert.deepEqual(rows.filter(r => r[2] !== "same").map(r => r[0]), []);
  assert.deepEqual(rows.filter(r => r[3] !== "fine").map(r => r.join(" ")), []);
  assert.deepEqual(rows.filter(r => r[1] !== "compiled").map(r => r[0]), NOT_YET);
});
