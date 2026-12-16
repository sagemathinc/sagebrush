import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (minpoly-ring), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("a structure's name inside func< >: the frame walk's documented best effort falls back to the oldest global, never an error", () => {
  // (Magma prints $.1^2 - 2 here: inside a function no global names the ring.  Sagebrush's frame walk finds the
  // Magma function's frame for a function's def but not for func< >, a lambda; there it falls back cleanly to the
  // global's name, P.1, as at the top level: a known deviation, tracked in the backlog)
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const src = 'K<a> := QuadraticField(2);\nP := PolynomialRing(Rationals());\nf := MinimalPolynomial(a);\nShow := func<g | Sprint(g)>; print Show(f);\nprint "AFTER";\n';
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "P.1^2 - 2\nAFTER\n");
});

