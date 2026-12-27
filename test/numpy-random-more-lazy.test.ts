import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// numpy._random_more, numpy.random's seldom-used parts, is imported on first use only (its own browser chunk,
// mod-numpy-random-more): test/numpy_random_more_lazy_cases.py prints one "ok" line per check under the engine.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("numpy._random_more: not imported by numpy's import nor the common calls; multivariate_normal, dirichlet, permuted ... import it", () => {
  const r = spawnSync(process.execPath, [CLI, TEST + "numpy_random_more_lazy_cases.py"], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split("\n");
  assert.ok(lines.every((l) => l.startsWith("ok ")), r.stdout);
  assert.equal(lines.length, 4, r.stdout);
});
