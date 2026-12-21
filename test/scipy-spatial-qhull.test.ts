import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const cases = __dirname + "/../../test/scipy_spatial_qhull_cases";
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("Qhull: all vendored hashes and both verbatim notices match", () => {
  execFileSync(process.execPath, [__dirname + "/../../scripts/build-qhull.mjs", "--check"]);
});

test("scipy.spatial: SciPy 1.18.1 guide, examples, ordered geometry and plots", () => {
  assert.equal(run(cases + ".py"), readFileSync(cases + ".expected", "utf8"));
});

test("scipy.spatial: star import combines trees, distances and geometry on duplicate points", () => {
  assert.equal(run("-c", `
from scipy.spatial import *
points = [[0,0], [2,0], [0,2], [0,0]]
hull = ConvexHull(points)
print(hull.vertices.tolist(), hull.volume, distance.euclidean(*hull.points[1:3]))
print(KDTree(hull.points).query([2,0])[1], cKDTree(hull.points).query([0,2])[1])
print(Delaunay(points).find_simplex([[1,1],[1,1.01]]).tolist())
`), "[0, 1, 2] 2.0 2.8284271247461903\n1 2\n[0, -1]\n");
});

test("scipy.spatial: unsupported options and incremental construction fail explicitly", () => {
  assert.equal(run("-c", `
from scipy.spatial import Delaunay, Voronoi
for f, opt in [(Delaunay, dict(incremental=True)), (Voronoi, dict(qhull_options="Qw"))]:
    try:
        f([[0,0],[1,0],[0,1]], **opt)
    except NotImplementedError as e:
        print(str(e))
`), "scipy.spatial Qhull: incremental=True\nscipy.spatial qhull_options: Qw\n");
});

test("HalfspaceIntersection: the guide and docstring require a supplied point without linprog", () => {
  assert.equal(run("-c", `
import numpy as np
from scipy.spatial import HalfspaceIntersection
h = np.array([[-1.,0.,0.], [0.,-1.,0.], [2.,1.,-4.], [-.5,1.,-2.]])
for args in [(), (None,)]:
    try:
        HalfspaceIntersection(h, *args)
    except NotImplementedError as e:
        print(str(e))
`), "HalfspaceIntersection requires interior_point because scipy.optimize.linprog is not available\n".repeat(2));
});

test("Qhull: the array allowance bounds Wasm creation and growth, and a refusal is recoverable", () => {
  const c = require("../src/compile");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  c.R.importModule("sys").path.push(c.libDir());
  const saved = ARRAY_LIMITS.bytes;
  const exec = (source: string) => c.execModule(source, "<spatial>", "__main__");
  const refused = `
import numpy as np
from scipy.spatial import Delaunay
try:
    Delaunay(np.random.default_rng(42).random((10000, 2)))
except MemoryError as e:
    assert e.allowance_for == "Qhull" and e.need_bytes > e.limit_bytes
else:
    raise AssertionError("Qhull exceeded its memory allowance")
`;
  try {
    ARRAY_LIMITS.bytes = 2 ** 20;
    exec(refused);
    ARRAY_LIMITS.bytes = 2 ** 21;
    exec(refused);
  } catch (e) {
    throw new Error(c.R.formatException(e));
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
  exec("from scipy.spatial import Delaunay\nassert Delaunay([[0,0],[0,1],[1,0]]).nsimplex == 1");
});
