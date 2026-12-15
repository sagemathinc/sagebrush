import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// RandomState.get_state(legacy=False)'s dict and set_state's dict, 5-tuple and 3-tuple forms, their refusals, and an
// integral float (a gauss of 0.0, a pos of 3.0) set as its value, not NaN (#6642; lib/numpy/random.py RandomState,
// src/runtime/numpy_random.ts set_state). test/random_state_formats_cases.out is NumPy 2.5.1's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/random_state_formats_cases.py");
const OUT = join(ROOT, "test/random_state_formats_cases.out");

test("RandomState's state formats (dict, 5-tuple, 3-tuple) and their refusals are NumPy 2.5.1's", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 40, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `random_state_formats_cases.py line ${i + 1}`);
});
