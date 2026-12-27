import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// numpy._ufunc_loops, the ufunc loop selection, is imported on first use only (its own browser chunk,
// mod-numpy-ufunc-loops): test/numpy_ufunc_loops_lazy_cases.py prints one "ok" line per check under the engine.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("numpy._ufunc_loops: not imported by numpy's import nor a plain ufunc call; a dtype=, signature= or casting='no'/'equiv' call imports it", () => {
  const r = spawnSync(process.execPath, [CLI, TEST + "numpy_ufunc_loops_lazy_cases.py"], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split("\n");
  assert.ok(lines.every((l) => l.startsWith("ok ")), r.stdout);
  assert.equal(lines.length, 3, r.stdout);
});

test("numpy._object_loops: not imported by numpy's import nor by numbers; a ufunc of objects imports it", () => {
  const r = spawnSync(process.execPath, [CLI, TEST + "numpy_object_loops_lazy_cases.py"], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split("\n");
  assert.ok(lines.every((l) => l.startsWith("ok ")), r.stdout);
  assert.equal(lines.length, 3, r.stdout);
});
