import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEST = __dirname + "/../../test/";
// (a callable that writes to its mutable subject: CPython's live-buffer scan
// is not reproduced, so the change is detected and refused)
const refusals: Record<string, string> = {
  "08": "a callable replacement that changes its mutable bytes-like subject is not supported",
};

test("B1066 regex regressions against pinned CPython rows", () => {
  const want = readFileSync(TEST + "re_b1066_cases.out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "re_b1066_cases.py"], {
    encoding: "utf8",
  }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (const [i, row] of want.entries()) {
    const label = row.split(" ", 1)[0];
    const reason = refusals[label];
    assert.equal(got[i], reason === undefined ? row : `${label} ('NotImplementedError', '${reason}')`, label);
  }
});
