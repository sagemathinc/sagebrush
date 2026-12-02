import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Complex numpy.linalg inputs where NumPy 2.5.1 returns NaN arrays that sagebrush doesn't reproduce yet: a named
// refusal (NotImplementedError), never a LinAlgError NumPy doesn't raise or a different array. The cases next to
// them pin what does match NumPy (NaN singular values without vectors, a 1 x 1 Inf, and SVD's own error for NaN).
const CLI = join(__dirname, "..", "src", "cli.js");

const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim().split("\n");

test("complex eigh and svd with infs or NaNs: a named refusal where NumPy returns NaN arrays", () => {
  const code = [
    "import numpy as np",
    "def show(f):",
    "    try:",
    "        r = f()",
    "        print('ok', [np.asarray(x).tolist() for x in (r if isinstance(r, tuple) else (r,))])",
    "    except Exception as e:",
    "        print(type(e).__name__, e)",
    "for ct in (np.complex64, np.complex128):",
    "    show(lambda: np.linalg.eigh(np.array([[1, 0], [np.nan, 3]], dtype=ct)))",
    "    show(lambda: np.linalg.eigh(np.array([[np.inf, 0], [0, 1]], dtype=ct)))",
    "    show(lambda: np.linalg.svd(np.array([[np.inf, 1j]], dtype=ct)))",
    "    show(lambda: np.linalg.svd(np.array([[np.inf, 1j]], dtype=ct), compute_uv=False))",
    "    show(lambda: np.linalg.svd(np.array([[np.nan, 1j]], dtype=ct)))",
    "    show(lambda: tuple(np.linalg.svd(np.array([[np.inf]], dtype=ct)))[1:])",
  ].join("\n");
  const eigh = "NotImplementedError eigh of a complex matrix with infs or NaNs is not supported by sagebrush's numpy.linalg yet";
  const svd = "NotImplementedError svd with vectors of a complex matrix with infs is not supported by sagebrush's numpy.linalg yet";
  const once = [eigh, eigh, svd, "ok [[nan]]", "LinAlgError SVD did not converge", "ok [[nan], [[(1+0j)]]]"];
  assert.deepEqual(run(code), [...once, ...once]);
});
