import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (perm-ops), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("iteration over a number is Magma's error, over a permutation group each of its elements once, never a Python message", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const cases: [string, RegExp][] = [
    ["for t in 5 do print t; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["print { t : t in 1/2 };", /Runtime error in for: Iteration is not possible over this object/],
    // (an element of any kind, and an infinite structure: Magma's words)
    ["R<t> := PolynomialRing(Integers()); for c in t + 1 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["R<t> := PolynomialRing(GF(5)); for c in t + 1 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["R<t> := PolynomialRing(Integers()); for c in R do print c; break; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in Integers() do print c; break; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in GF(5)!2 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    ["for c in Integers(7)!2 do print c; end for;", /Runtime error in for: Iteration is not possible over this object/],
    // (the six powers of a permutation of order 6, by hand; the order in which they come is Sagebrush's own)
    ["C := sub< Sym(7) | (2,6,3)(4,5) >; print #{ c : c in C };", /^ ?6 AFTER/],
    ["C := sub< Sym(7) | (2,6,3)(4,5) >; for c in C do print c; end for;", /^ ?Id\(C\) \(2, 6, 3\)\(4, 5\) \(2, 3, 6\)\(4, 5\) \(4, 5\) \(2, 6, 3\) \(2, 3, 6\) AFTER/],
  ];
  for (const [src, said] of cases) {
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src + '\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, src + r.stderr);
    assert.match(r.stdout.replace(/\s+/g, " "), said, src + "\n" + r.stdout);
    assert.doesNotMatch(r.stdout, /cannot iterate|acting on a set|a None/, src);
    assert.match(r.stdout, /AFTER\n$/, src);
  }
});
