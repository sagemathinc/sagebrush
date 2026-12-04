import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const fixture = __dirname + "/../../test/audit_b1032_cases";
const expected = readFileSync(fixture + ".out", "utf8").split(/^\[(\w+)\]\n/m);
for (let i = 1; i < expected.length; i += 2) {
  const id = expected[i];
  test(`B1032 #${id}`, () => {
    const actual = execFileSync(process.execPath, [
      __dirname + "/../src/cli.js", fixture + ".py", id,
    ], { encoding: "utf8" });
    assert.equal(actual, expected[i + 1]);
  });
}
