// Where Sagebrush's SciPy differs from SciPy 1.18.1 on purpose (design/python-deviations.md). Each result is checked
// against something other than SciPy's value: exact integer arithmetic, or the same data by another path.
import test from "node:test";
import { execFileSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8" });

test("scalar distances of integer vectors do not wrap around", () => {
  run(`
import math
import random
import numpy as np
from scipy.spatial import distance as D

def near(a, b):
    assert abs(float(a) - b) <= 4e-15 * max(1, abs(b)), (dtype, a, b)

rng = random.Random(5)
for dtype in ("uint8", "int8", "uint16", "int16", "uint32", "int32"):
    lo, hi = int(np.iinfo(dtype).min), int(np.iinfo(dtype).max)
    for trial in range(8):
        a, b = [[rng.choice([lo, hi, rng.randint(lo, hi)]) for _ in range(5)] for _ in range(2)]
        u, v = np.array(a, dtype), np.array(b, dtype)
        d = [x - y for x, y in zip(a, b)]
        square = sum(x * x for x in d)
        assert int(D.cityblock(u, v)) == sum(map(abs, d)), dtype
        assert int(D.chebyshev(u, v)) == max(map(abs, d)), dtype
        assert int(D.chebyshev(u, v, w=[1, 0, 1, 1, 1])) == max(abs(x) for i, x in enumerate(d) if i != 1), dtype
        near(D.euclidean(u, v), math.sqrt(square))
        near(D.minkowski(u, v, np.inf), max(map(abs, d)))
        near(D.minkowski(u, v, 1), sum(map(abs, d)))
        near(D.seuclidean(u, v, np.full(5, 4.)), math.sqrt(square) / 2)
        near(D.mahalanobis(u, v, np.eye(5)), math.sqrt(square))
        near(D.canberra(u, v), sum(abs(x - y) / (abs(x) + abs(y)) for x, y in zip(a, b) if x or y))
        dot = sum(x * y for x, y in zip(a, b))
        norms = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
        near(D.cosine(u, v), 1 - dot / norms)
        near(D.cosine(u, v), float(D.cdist([u], [v], "cosine")[0, 0]))

dtype = "bool"
x, y = np.array([[1, 1, 0, 0], [1, 0, 1, 1]], bool)
near(D.cosine(x, y), 1 - 1 / math.sqrt(6))

# The scalar types stay SciPy's where the value fits.
u, v = np.array([[10, 250], [20, 240]], np.uint8)
assert repr((D.cityblock(u, v), D.chebyshev(u, v), D.cosine(u, v))) == "(np.uint64(20), np.uint8(10), np.float64(0.0009313580280889688))"
p, q = np.array([[100, -100], [-100, 100]], np.int8)
assert repr((D.cityblock(p, q), D.chebyshev(p, q))) == "(np.int64(400), np.int64(200))"
`);
});

test("undefined distances and correlations are NaN", () => {
  run(`
import warnings
import numpy as np
from scipy import stats
from scipy.spatial import distance as D

warnings.simplefilter("ignore")
nan = np.nan
a, b = [nan, 1, 2], [5, nan, 0]
assert np.isnan(D.jensenshannon(a, b))
assert np.isnan(D.pdist([a, b], "jensenshannon")).all()
assert np.isnan(D.cdist([a], [b], "jensenshannon")).all()
for alternative in ("two-sided", "less", "greater"):
    omitted = stats.spearmanr([1, nan, 3, 4, 6], [2, 5, 2, 2, 2], nan_policy="omit", alternative=alternative)
    dropped = stats.spearmanr([1, 3, 4, 6], [2, 2, 2, 2], alternative=alternative)
    assert np.isnan([omitted.statistic, omitted.pvalue, dropped.statistic, dropped.pvalue]).all()
`);
});
