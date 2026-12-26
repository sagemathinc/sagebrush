import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A class of values that a file of lib/_matlab_fn/ brings with it (design/matlab.md, "Adding a class of values"):
// indexing, assignment, joining, operators, display and its own versions of built-ins (test/matlab_values_cases.py).
const CLI = __dirname + "/../src/cli.js";

test("matlab values: a class with every hook, and what is beside it unchanged", () => {
  const r = spawnSync(process.execPath, [CLI, __dirname + "/../../test/matlab_values_cases.py"], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\n17 of 17\n$/);
});
