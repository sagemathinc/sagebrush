import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The live scipy-tests harness also compares these programs to the installed
// SciPy. Pin the complete output here for CI jobs without a SciPy installation.
// Recorded with SciPy 1.18.1, NumPy 2.5.1, CPython 3.14.10 (AVX2).
const root = join(__dirname, "../..");
const cli = join(__dirname, "../src/cli.js");
for (const program of ["test_ndimage", "test_ndimage_guide", "test_ndimage_examples", "test_ndimage_masks"]) {
  test(`scipy.ndimage matches the pinned SciPy output of ${program}`, () => {
    const got = execFileSync(process.execPath, [cli, join(root, "scipy-tests", program + ".py")], { encoding: "utf8" });
    assert.equal(got, readFileSync(join(root, "test", program + ".expected"), "utf8"));
  });
}

test("scipy.ndimage loads lazily and guards large workspaces before allocation", () => {
  const got = execFileSync(process.execPath, [cli, "-c", `
import scipy
from _memguard import SagebrushMemoryError
nd = scipy.ndimage
print(nd.__name__, hasattr(nd, "no_such_filter"))
for f in [lambda: nd.gaussian_filter1d([1], 1, radius=10**12),
          lambda: nd.zoom([1, 2], 10**12), lambda: nd.find_objects([1], 10**12)]:
    try:
        f()
    except SagebrushMemoryError as e:
        print(e.need_bytes > e.limit_bytes, e.fixed)
`], { encoding: "utf8" });
  assert.equal(got, "scipy.ndimage False\nTrue False\nTrue False\nTrue False\n");
});

test("scipy.ndimage names ambiguous positions and unsupported filter variants", () => {
  const got = execFileSync(process.execPath, [cli, "-c", `
import numpy as np
from scipy import ndimage as nd
for f in [lambda: nd.minimum_position([3, 1, 1], [1, 1, 1], [1]),
          lambda: nd.maximum_position([3, 3, 1], [1, 1, 1], [1]),
          lambda: nd.median_filter(np.arange(5), size=3, output=np.float32),
          lambda: nd.binary_dilation([1, 0], [1, 0, 1], iterations=-1),
          lambda: nd.distance_transform_edt([1, 0], sampling=0),
          lambda: nd.fourier_ellipsoid(np.ones((1, 1, 1, 1)), 2)]:
    try:
        f()
    except NotImplementedError as e:
        print(e)
`], { encoding: "utf8" });
  assert.equal(got, [
    "scipy.ndimage tied minimum positions for multiple labels",
    "scipy.ndimage tied maximum positions for multiple labels",
    "scipy.ndimage rank filter with unequal line element widths",
    "scipy.ndimage binary convergence without a central element",
    "scipy.ndimage.distance_transform_edt zero sampling",
    "scipy.ndimage.fourier_ellipsoid supports up to three dimensions",
    "",
  ].join("\n"));
});
