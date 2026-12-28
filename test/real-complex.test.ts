import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

// lib/_sage_complex.py and lib/_sage_log.py against second methods (exact fractions at both ends of the exponent range,
// a separate log and arctangent) and against answers printed by Sage 10.10: test/real-complex/rounding.py, its parts side
// by side.
const run = promisify(execFile);
const root = __dirname + "/../..";
const start = (program: string, first: string[], parts: string[]) =>
  run(program, [...first, root + "/test/real-complex/rounding.py", root + "/lib", ...parts], { timeout: 900000 }).then(r => r.stdout, e => String(e));
const parts = ([["sage_lines", 30], ["bottom_and_top", 52800], ["traps", 36], ["small_range", 119188], ["bases", 460], ["gamma", 1]] as const)
  .map(([part, cases]) => [part, cases, start("python3", ["-B"], [part])] as const);
for (const [part, cases, out] of parts)
  test(`complex functions and logarithms are rounded once: ${part}`, async () => {
    assert.match(await out, new RegExp(`^${cases} cases, 0 wrong$`, "m"));
  });

// (in the shipped runtime, too: its integers are not CPython's)
test("the ends of the range in the shipped runtime", async () => {
  assert.match(await start(process.execPath, [__dirname + "/../src/cli.js"], ["sage_lines", "traps"]), /^66 cases, 0 wrong$/m);
});
