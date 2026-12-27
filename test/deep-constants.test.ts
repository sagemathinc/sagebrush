// The parts of constants nested hundreds of levels deep: test/deep_constants_cases.sage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("the parts of deeply nested hyperbolic and trigonometric constants are right, each argument evaluated once", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", __dirname + "/../../test/deep_constants_cases.sage"], { encoding: "utf8", timeout: 300000 });
  const rows = out.trim().split("\n");
  const names = "tanh coth sech csch sinh cosh tan cot sec csc sin cos arctan arcsinh log".split(" ");
  assert.deepEqual(rows.slice(0, names.length), names.map((n) => n + (["tanh", "sech", "tan"].includes(n) ? " True True" : " True")));
  const quotient = "[False, False, False] [True, True, True]", other = "[True, False, True] [False, True, False]";
  assert.deepEqual(rows.slice(names.length), ["0.980397751614894", quotient, quotient, other, other, other, other]);
});
