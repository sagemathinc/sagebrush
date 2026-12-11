import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scipy.stats' forms Sagebrush doesn't compute are refused, never answered with another computation (the Codex audit
// R02b): spearmanr of two 2-d samples, which SciPy answers with the matrix of the variables' correlations, once
// flattened both into one correlation.  1-d samples, the control, still give SciPy's correlation (scipy-tests compare
// those values); so do the two columns of one 2-d sample (scipy-tests/test_stats_audit_b1408.py).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("spearmanr of two 2-d samples is refused, not two samples flattened; 1-d samples still answer", () => {
  const got = py(`
import numpy as np
from scipy import stats
a = np.array([[1, 3], [2, 2], [3, 1]])
b = np.array([[3, 1], [2, 2], [1, 3]])
for x, y in ((a, b), (a, b[:, 0]), (a[:, 0], b)):
    try:
        print(stats.spearmanr(x, y))
    except NotImplementedError as e:
        print("NotImplementedError", e)
r = stats.spearmanr(a[:, 0], b[:, 0])
print(float(r.statistic), float(r.pvalue))
`);
  const refused = (k: number) => `NotImplementedError scipy.stats.spearmanr: ${k} variables (a matrix of their correlations) are not supported in Sagebrush (give two variables)`;
  assert.equal(got, `${refused(4)}\n${refused(3)}\n${refused(3)}\n-1.0 0.0\n`);
});
