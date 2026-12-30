import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/_sage_interval.py against a second method (exact fractions, every interval of a small number system) and against
// answers printed by Sage 10.10: test/real-intervals/tests.py, run by this Python.
test("the ends, diameters, membership and != of real intervals are right by a second method", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/real-intervals/tests.py"], { encoding: "utf8", timeout: 600000 });
  assert.match(out, /cases: passed 379, left out 96 .*, differences 10$/m);
});
