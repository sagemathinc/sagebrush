import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("packed binary elimination agrees with the previous GF(p) path across mutations", (t) => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const cases = join(__dirname, "..", "..", "test", "gf2_echelon.py");
  const r = spawnSync(process.execPath, ["--expose-gc", "--max-old-space-size=1024", cli, "--sage", cases],
    { timeout: 900000, encoding: "utf8" });
  assert.ifError(r.error);
  assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-2000));
  if (r.stdout.includes("older engine")) return t.skip("engine predates packed reduction");
  assert.match(r.stdout, /ok 40 shapes, 120 states/);
});
