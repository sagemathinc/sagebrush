import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (perm-ops), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("iteration over a number is Magma's error, over a permutation group its elements, never a Python message", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const cases: [string, RegExp][] = [
    ["for k in 38 do print k; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["print { k : k in 7/3 };", /Runtime error in for: Iteration is not possible over this object/],
    // (an element of any kind, and an infinite structure: Magma's words)
    ["R<w> := PolynomialRing(Integers()); for c in 3*w^2 - 8 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["R<w> := PolynomialRing(GF(17)); for c in w^3 + 6*w do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["R<w> := PolynomialRing(Integers()); for c in R do print c; break; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in Integers() do print c; break; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in GF(17)!6 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in Integers(12)!9 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["C := CyclicGroup(10); print #{ c : c in C };", /^ ?10 AFTER/],
    ["H := PermutationGroup< 5 | (1,5)(2,3) >; for c in H do print c; end for;", /^ ?Id\(H\) \(1, 5\)\(2, 3\) AFTER/],
  ];
  for (const [src, said] of cases) {
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src + '\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, src + r.stderr);
    assert.match(r.stdout.replace(/\s+/g, " "), said, src + "\n" + r.stdout);
    assert.doesNotMatch(r.stdout, /cannot iterate|acting on a set|a None/, src);
    assert.match(r.stdout, /AFTER\n$/, src);
  }
});
