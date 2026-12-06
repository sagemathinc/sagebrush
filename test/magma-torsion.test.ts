import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (torsion), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("TorsionSubgroup's map (its second value) and TorsionSubgroup of a group are refused in words, not a Python exception (Magma Handbook worked examples)", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const cases: [string, RegExp][] = [
    ["E := EllipticCurve([0, 0, 0, -1, 0]); T, h := TorsionSubgroup(E); print #T; print h;", /^4 [\s\S]*the map TorsionSubgroup returns \(its second value\) is not supported yet/],
    ["E := EllipticCurve([0, 0, 0, -1, 0]); T, h := TorsionSubgroup(E); P := h(T);", /the map TorsionSubgroup returns \(its second value\) is not supported yet/],
    ["E := EllipticCurve([0, 0, 0, -1, 0]); T, h := TorsionSubgroup(E); print #Domain(h);", /the map TorsionSubgroup returns \(its second value\) is not supported yet/],
    ["E := EllipticCurve([0, 0, 0, -1, 0]); T, h := TorsionSubgroup(E); print Codomain(h);", /the map TorsionSubgroup returns \(its second value\) is not supported yet/],
    ["U := UnitGroup(MaximalOrder(QuadraticField(5))); print #TorsionSubgroup(U);", /TorsionSubgroup of (a [A-Z][A-Za-z]+|this argument) is not supported yet/],
  ];
  for (const [src, said] of cases) {
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src + '\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, src + r.stderr);
    assert.match(r.stdout.replace(/[ \n]+/g, " "), said, src + "\n" + r.stdout);  // (Magma wraps its messages at 80 columns)
    assert.doesNotMatch(r.stdout, /Error:|Traceback|object has no attribute|a None/, src);
    assert.match(r.stdout, /AFTER\n$/, src);
  }
});

