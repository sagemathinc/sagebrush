import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (lists), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("a list comprehension of a large shared value fits a 96 MiB heap, as a sequence's does (its elements are copied only when assigned)", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", join(__dirname, "..", "src", "cli.js"), "--magma"],
    { input: 'S := [i : i in [1..1500]];\nprint #[* S : j in [1..12000] *];\nprint "after";\n', encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "12000\nafter\n");
});


test("a value nested as deep as allowed is refused by Append, Insert and Include, by reference or not, and S stays as it was", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const input = `x := 1; for i in [1..100] do x := [x]; end for;
L := [* *]; Append(~L, x);
Insert(~L, 1, x);
M := Append(L, x);
S := {}; Include(~S, x);
Q := []; Append(~Q, x);
T := L; #T, #S, #Q;
`;
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal((r.stdout.match(/a value nested more than 100 deep is not supported yet/g) ?? []).length, 5, r.stdout.slice(0, 2000));
  assert.match(r.stdout, /^0 0 0$/m);
});
