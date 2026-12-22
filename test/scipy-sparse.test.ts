import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

for (const backend of ["engine/nd", "TypeScript"]) {
  test(`sparse formats and independent Krylov checks on ${backend}`, () => {
    const r = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), join(__dirname, "../../test/scipy_sparse_cases.py")], {
      encoding: "utf8", env: { ...process.env, SAGEBRUSH_NO_WASM: backend === "TypeScript" ? "1" : "" },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /all sparse checks passed/);
  });
}
