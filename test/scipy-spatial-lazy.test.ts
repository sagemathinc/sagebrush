import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Qhull: startup and imports do not fetch the module, two constructions fetch once", () => {
  // Start before the runtime is loaded, using the worker's synchronous asset loader.
  const g = globalThis as any;
  let fetches = 0;
  const bytes = readFileSync(__dirname + "/../../wasm/sagebrush-qhull.wasm");
  g.__SAGEBRUSH_QHULL_URL__ = "sagebrush-qhull.wasm";
  g.__SAGEBRUSH_QHULL_SHA256__ = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
  g.__SAGEBRUSH_FETCH_SYNC__ = (url: string) => {
    assert.equal(url, g.__SAGEBRUSH_QHULL_URL__);
    fetches++;
    return bytes;
  };
  try {
    const c = require("../src/compile");
    c.R.importModule("sys").path.push(c.libDir());
    const exec = (source: string) => c.execModule(source, "<lazy>", "__main__");
    assert.equal(fetches, 0);
    exec("import scipy");
    assert.equal(fetches, 0);
    exec(`
import sys, scipy
sp = scipy.spatial
assert sp.KDTree([[0], [1]]).query([0])[1] == 0
assert "ConvexHull" in dir(sp) and "voronoi_plot_2d" in dir(sp)
assert "scipy.spatial._qhull" not in sys.modules
assert "scipy.spatial._plotutils" not in sys.modules
for module in (sp, sp.distance):
    try:
        module.unavailable
    except AttributeError as e:
        assert module.__name__ + ".unavailable is not in Sagebrush yet" in str(e)
    else:
        raise AssertionError(module)
from scipy.spatial import ConvexHull
assert ConvexHull is sp.ConvexHull
assert "scipy.spatial._plotutils" not in sys.modules
`);
    assert.equal(fetches, 0);
    for (let i = 0; i < 2; i++) {
      exec("from scipy.spatial import ConvexHull\nassert ConvexHull([[0,0],[1,0],[0,1]]).volume == 0.5");
      assert.equal(fetches, 1);
    }
  } finally {
    delete g.__SAGEBRUSH_FETCH_SYNC__;
    delete g.__SAGEBRUSH_QHULL_URL__;
    delete g.__SAGEBRUSH_QHULL_SHA256__;
  }
});
