import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The clustering and minimization kernels (engine/algo-* through src/runtime/algos.ts, the builtin `_algos`):
// scipy.cluster.hierarchy, differential_evolution and sagebrush.kmeans.  The values against SciPy (the programs of
// scipy-tests/, pinned here for jobs without a SciPy), and in process what those can't show: the module is made only
// at the first call, a call inside a call has its own instance, Stop, an exception in the minimized function, and
// the memory refusal, after each of which the next call works and the memory held doesn't grow.
const DIST = __dirname + "/..";
const root = join(__dirname, "../..");
const c = require(DIST + "/src/compile.js");
const Obj = require(DIST + "/src/runtime/object.js");
const { requestCtrlC } = require(DIST + "/src/runtime/interrupt.js");
c.R.importModule("sys").path.push(c.libDir());

// (`polled` is called at every callback of a kernel, whichever test made its instance)
let polled = () => {};
const S = require(DIST + "/src/runtime/skltree.js"), algoInstance = S.algoInstance;
S.algoInstance = (of: any, who: string, host: any) => algoInstance(of, who, (...a: number[]) => (polled(), host(...a)));

const SETUP = [
  "import numpy as np",
  "import _algos, _skltree",
  "from scipy.cluster import hierarchy",
  "from scipy.optimize import differential_evolution",
  "from sagebrush import kmeans",
  "held = _algos._state",
  "def raises(cls, f):",
  "    try:",
  "        f()",
  "    except cls as e:",
  "        return str(e)",
  "    raise AssertionError('no ' + cls.__name__)",
  "def bowl(x):",
  "    return float((x[0] - 1) ** 2 + (x[1] + 2) ** 2)",
  "box = [(-5, 5), (-5, 5)]",
].join("\n");

function run(code: string) {
  try {
    c.execModule(SETUP + "\n" + code, "<algos>", "__main__");
  } catch (e) {
    throw new Error(c.R.formatException(e));
  }
}

test("importing the front ends compiles nothing; an exception in the function comes back as it is, and the next call works", () => {
  const compiled = WebAssembly.Module;
  let n = 0;
  (WebAssembly as any).Module = new Proxy(compiled, { construct: (t, a: any) => (n++, new t(a[0])) });
  try {
    run("");
    assert.equal(n, 0);
    run(`
class Mine(Exception):
    pass
seen = []
def late(x):
    seen.append(1)
    if len(seen) == 100:
        raise Mine("the hundredth")
    return bowl(x)
assert raises(Mine, lambda: differential_evolution(late, box, rng=1)) == "the hundredth"
assert len(seen) == 100
r = differential_evolution(bowl, box, rng=1)
assert r.success and abs(r.x[0] - 1) < 1e-5 and abs(r.x[1] + 2) < 1e-5
# (an exception is no trap: no instance is given up for it)
assert held() == (0, 0), held()
`);
    assert.equal(n, 1);
  } finally {
    (WebAssembly as any).Module = compiled;
  }
});

test("the decision trees' module has its own instances and bound; a bound that memory doesn't change is said to be fixed", () => {
  run(`hierarchy.linkage(np.zeros((3000, 1)) + np.arange(3000.0)[:, None], "ward")`);
  const large = S.ALGOS.algos;
  assert.ok(large > 30e6, `${large}`);
  run(`
_skltree._test_bound(${large})
try:
    from sagebrush import skltree
    skltree.dataset(np.zeros((100, 2), np.float32), np.zeros((100, 1))).release()
    said = raises(MemoryError, lambda: kmeans.fit(np.zeros((${large} // 8, 1)), np.array([[0.0], [1.0]])))
    assert "same whatever memory there is" in said and "NODE_OPTIONS" not in said, said
finally:
    _skltree._test_bound(None)
`);
  assert.ok(S.ALGOS.algos === large && S.SKLTREE.algos === 0, `${S.ALGOS.algos} ${S.SKLTREE.algos}`);
});

test("a function that itself minimizes and clusters: each call has an instance of its own, and one is kept", () => {
  run(`
def outer(x):
    Z = hierarchy.linkage(np.array([[0.0], [x[0]], [5.0]]), "average")
    inner = differential_evolution(lambda y: float((y[0] - x[0]) ** 2), [(-5, 5)], rng=1, maxiter=2, popsize=5, polish=False)
    labels = kmeans.fit(np.array([[0.0], [1.0], [9.0]]), np.array([[0.0], [9.0]]))[0]
    assert labels.tolist() == [0, 0, 1] and Z.shape == (2, 4)
    return float(x[0] ** 2 + inner.fun)
a = differential_evolution(outer, [(-3, 3)], rng=2, maxiter=3, popsize=5, polish=False)
debt, retired = held()
b = differential_evolution(outer, [(-3, 3)], rng=2, maxiter=3, popsize=5, polish=False)
assert a.x.tolist() == b.x.tolist() and a.fun == b.fun and a.nfev == b.nfev
`);
});

test("a call after smaller ones of other sizes: the idle instance's free pieces are not taken for one", () => {
  run(`
rng = np.random.default_rng(0)
for n in (1000, 700, 1000, 2000, 300, 2100, 1500, 2600):
    for method in ("single", "average", "ward", "centroid"):
        assert hierarchy.linkage(rng.normal(size=(n, 2)), method).shape == (n - 1, 4)
`);
});

test("Stop: in the minimized function, and in a kernel's own poll", () => {
  c.R.importModule("sys").stop_now = Obj.builtin(() => (requestCtrlC(), null), "stop_now");
  run(`
import sys
n = [0]
def f(x):
    n[0] += 1
    if n[0] == 60:
        sys.stop_now()
    return bowl(x)
raises(KeyboardInterrupt, lambda: differential_evolution(f, box, rng=1))
assert 60 <= n[0] < 80, n
assert differential_evolution(bowl, box, rng=1).success
`);
  // (the linkage's first poll after its points are in: the request is made as they are copied)
  const A = require(DIST + "/src/runtime/skltree.js"), copy = A.copyIn;
  let armed = true;
  A.copyIn = (dst: any, src: any) => {
    copy(dst, src);
    if (armed) requestCtrlC();
    armed = false;
  };
  try {
    run(`
X = np.random.default_rng(0).normal(size=(3000, 2))
raises(KeyboardInterrupt, lambda: hierarchy.linkage(X, "ward"))
`);
    assert.equal(armed, false);
  } finally {
    A.copyIn = copy;
  }
  run(`
X = np.random.default_rng(0).normal(size=(300, 2))
assert hierarchy.linkage(X, "ward").shape == (299, 4)
`);
});

test("Stop answers within a second on inputs above the kernels' former size caps, whenever it is asked", () => {
  // (set from another thread while the kernel runs, as the page does; the time from there to the exception)
  const { Worker } = require("node:worker_threads");
  const { INTR } = require(DIST + "/src/runtime/interrupt.js");
  const at = new Float64Array(new SharedArrayBuffer(8)), go = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(`const { workerData: w } = require("node:worker_threads");
    for (;;) {
      Atomics.wait(w.go, 0, 0);
      const ms = Atomics.load(w.go, 0);
      if (ms < 0) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      Atomics.store(w.go, 0, 0);
      w.at[0] = performance.timeOrigin + performance.now();
      Atomics.or(w.intr, 0, 1);
    }`, { eval: true, workerData: { go, at, intr: INTR } });
  // (the clock starts at the kernel's first poll)
  let ms = 0;
  polled = () => {
    if (ms > 0) (Atomics.store(go, 0, ms), Atomics.notify(go, 0), (ms = 0));
  };
  c.R.importModule("sys").after = Obj.builtin((t: any) => ((ms = Number(t)), null), "after");
  c.R.importModule("sys").since = Obj.builtin(() => c.R.mkfloat(performance.timeOrigin + performance.now() - at[0]), "since");
  try {
    run(`
import sys
def stops(name, f):
    for ms in (1, 300, 1500):
        sys.after(ms)
        raises(KeyboardInterrupt, f)
        waited = sys.since()
        assert 0 <= waited < 1000, (name, ms, waited)
rng = np.random.default_rng(0)
# the leaf order of 5200 points (the cap was 5000)
n = 5200
Z = np.empty((n - 1, 4))
level, count, k = [(i, 1) for i in range(n)], n, 0
while len(level) > 1:
    up = []
    for a, b in zip(level[::2], level[1::2]):
        Z[k] = a[0], b[0], k + 1, a[1] + b[1]
        up.append((n + k, a[1] + b[1]))
        k += 1
    level = up + level[len(level) // 2 * 2:]
Y = rng.random(n * (n - 1) // 2)
stops("leaf order", lambda: hierarchy.optimal_leaf_ordering(Z, Y))
# a round of k-means of 1.2 * 10**11 multiplications (the cap was 10**11)
X = rng.random((60000, 100))
stops("k-means", lambda: kmeans.fit(X, X[:20000]))
`);
  } finally {
    polled = () => {};
    Atomics.store(go, 0, -1);
    Atomics.notify(go, 0);
    worker.unref();
  }
});

test("memory: a call over the bound is refused before anything is made, and explained", () => {
  // (a process of its own: nothing of the tests above is held or waits to be collected)
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
_skltree._test_bound(8 * 1024 * 1024)
X = np.zeros((4000, 2))
print(raises(MemoryError, lambda: hierarchy.linkage(X, "ward")))
print(raises(MemoryError, lambda: kmeans.fit(np.zeros((400000, 2)), np.ones((2, 2)))))
print(raises(MemoryError, lambda: differential_evolution(lambda x: 0.0, box, popsize=100000)))
print(held(), hierarchy.linkage(X[:100] + np.arange(100.0)[:, None], "single").shape)
_skltree._test_bound(None)
print(hierarchy.linkage(X, "ward").shape)
`], { encoding: "utf8" });
  for (const what of ["Hierarchical clustering", "k-means", "Differential evolution"]) assert.ok(got.includes(what), got);
  assert.ok(got.endsWith("(0, 0) (99, 4)\n(3999, 4)\n"), got);
});

test("near the bound: the same call again, a slightly smaller and a larger one use the memory the module has", async () => {
  // (each a process of its own; the bound is what the first call needs, by algos.ts' own estimate with the new
  // instance's memory, over 0.9)
  const near = (call: string, need: string) => new Promise<string>((done, fail) => execFile(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
from scipy.spatial.distance import pdist
data = lambda n: np.random.default_rng(n).normal(size=(n, 2))
n = 1200
sizes = n, n, n * 99 // 100, n * 101 // 100, n // 4, n
Y = {n: pdist(data(n)) for n in sizes}
Z = {}
for m in set(sizes):
    # (a tree without the module: the points joined one after another)
    Z[m] = np.zeros((m - 1, 4))
    Z[m][:, 0] = np.r_[0, m + np.arange(m - 2)]; Z[m][:, 1] = 1 + np.arange(m - 1); Z[m][:, 2] = 1 + np.arange(m - 1); Z[m][:, 3] = 2 + np.arange(m - 1)
call = lambda n: ${call}
_skltree._test_bound(int((${S.ALGOS.start + 4 * 65536} + ${need}) / 0.9))
got, retired = [call(m).tolist() for m in sizes], held()[1]
_skltree._test_bound(None)
print(got == [call(m).tolist() for m in sizes], retired)
`], { encoding: "utf8" }, (e, out) => (e ? fail(e) : done(out))));
  const list = "4 * n * n + 512 * n + 65536", own = "4 * n * n + 32 * n";
  assert.deepEqual(await Promise.all([
    near('hierarchy.linkage(data(n), "ward")', `${list} + ${own}`),
    near('hierarchy.linkage(Y[n], "average")', `${list} + ${own}`),
    near("hierarchy.optimal_leaf_ordering(Z[n], Y[n])", `17 * n * n + ${list} + ${own}`),
  ]), Array(3).fill("True 0\n"));
});

test("one array over 2 GiB is refused by that limit, before the function or the kernel is called", () => {
  // (arrays that repeat one number: nothing of their size is made)
  run(`
def refused(f):
    said = raises(MemoryError, f)
    assert "one array in a WebAssembly module" in said and "same whatever memory there is" in said, said
refused(lambda: hierarchy.linkage(np.zeros((23171, 1)), "ward"))
Z = np.zeros((23170, 4))
Z[:, 0] = np.r_[0, 23171 + np.arange(23169)]; Z[:, 1] = 1 + np.arange(23170); Z[:, 3] = 2 + np.arange(23170)
refused(lambda: hierarchy.cophenet(Z))
def never(x): raise AssertionError("called")
refused(lambda: differential_evolution(never, box * 100, popsize=1400000))
`);
});

/** A process whose kernels' module may have at most `pages` of memory: the browser's refusal to grow it. */
function capped(pages: number, code: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-algos-"));
  try {
    writeFileSync(join(dir, "cap.cjs"), `
const { readFileSync } = require("fs");
{
  const key = "ALGOS", file = "sagebrush-algos.wasm";
  const b = readFileSync(${JSON.stringify(join(root, "wasm"))} + "/" + file);
  const leb = (i) => { let r = 0, s = 0, x; do { x = b[i++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return [r, i]; };
  const enc = (n) => { const o = []; do { const x = n % 128; n = Math.floor(n / 128); o.push(n ? x | 128 : x); } while (n); return o; };
  for (let i = 8; i < b.length; ) {
    const id = b[i], [size, at] = leb(i + 1);
    if (id === 5) {
      if (b[at] !== 1 || b[at + 1] !== 0) throw new Error("the memory section");
      const section = [1, 1, ...enc(leb(at + 2)[0]), ...enc(${pages})];
      globalThis["__SAGEBRUSH_" + key + "__"] = Buffer.concat([b.subarray(0, i), Buffer.from([5, section.length, ...section]), b.subarray(at + size)]).toString("base64");
      break;
    }
    i = at + size;
  }
}`);
    return execFileSync(process.execPath, ["--require", join(dir, "cap.cjs"), join(DIST, "src/cli.js"), "-c", SETUP + "\n" + code], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("memory the system doesn't give is a MemoryError, and the next call works in a new instance", () => {
  const got = capped(200, `
small = lambda: (hierarchy.linkage(np.arange(50.0)[:, None], "ward").shape, kmeans.fit(np.arange(100.0)[:, None], np.array([[0.0], [99.0]]))[3] > 0)
print(small())
print(raises(MemoryError, lambda: hierarchy.linkage(np.zeros((3000, 1)), "ward")))
print(small())
print(raises(MemoryError, lambda: kmeans.fit(np.zeros((1000000, 2)), np.zeros((2, 2)))))
print(small())
print(raises(MemoryError, lambda: differential_evolution(bowl, box, popsize=200000)))
print(small())
`).trim().split("\n");
  assert.equal(got.length, 7, got.join("\n"));
  for (const i of [0, 2, 4, 6]) assert.equal(got[i], "((49, 4), True)");
  for (const i of [1, 3, 5]) assert.match(got[i], /WebAssembly needs \d+\.\d GB of memory for it and the system didn't give it that much/);
});

// (8 GB of memory and a minute: by hand, SB_LARGE_MEMORY=1)
test("arrays and results above 2 GiB in the module", { skip: !process.env.SB_LARGE_MEMORY }, () => {
  run(`
n = 23170
Z = hierarchy.linkage(np.arange(float(n))[:, None] ** 1.5, "single")
assert (np.diff(Z[:, 2]) > 0).all() and Z[-1, 3] == n and np.allclose(Z[:, 2], np.sort(np.diff(np.arange(float(n)) ** 1.5)), rtol=1e-12)
c = hierarchy.cophenet(Z)
assert c.size == n * (n - 1) // 2 and c[0] == 1.0 and c[-1] == Z[-1, 2]
W = hierarchy.linkage(c, "single")
assert np.array_equal(W[:, 2], Z[:, 2])
del c, W
# (again, and a larger one after a smaller one: the module's free piece is over 2 GiB)
for m in 23000, n, n:
    assert np.array_equal(hierarchy.linkage(np.arange(float(m))[:, None] ** 1.5, "single")[:, 2], Z[:m - 1, 2])
n = 14000
x = np.random.default_rng(0).permutation(np.arange(float(n)) ** 1.5)
Z = hierarchy.linkage(x[:, None], "single")
from scipy.spatial.distance import pdist
o = hierarchy.leaves_list(hierarchy.optimal_leaf_ordering(Z, pdist(x[:, None])))
assert np.isclose(np.abs(np.diff(x[o])).sum(), x.max() - x.min(), rtol=1e-12)
`);
});

test("sagebrush.kmeans: Lloyd's and Elkan's give the same, float32 is taken, and its refusals", () => {
  run(`
X = np.random.default_rng(3).normal(size=(500, 3)) + 4 * np.random.default_rng(4).integers(0, 3, size=(500, 1))
start = X[kmeans.seeds(X, 4, np.random.default_rng(5).random(1 + 3 * 3), trials=3)]
a, b = [kmeans.fit(X, start, algorithm=w) for w in ("lloyd", "elkan")]
assert a[0].tolist() == b[0].tolist() and np.allclose(a[2], b[2], rtol=1e-12) and a[3] == b[3]
assert abs(a[1] - sum(((X - a[2][a[0]]) ** 2).ravel().tolist())) < 1e-8
assert kmeans.fit(X.astype(np.float32), start)[0].tolist() == a[0].tolist()
assert "finite" in raises(ValueError, lambda: kmeans.fit(np.array([[np.nan], [1.0]]), [[0.0]]))
assert "fewer points" in raises(ValueError, lambda: kmeans.fit(np.zeros((1, 1)), [[0.0], [1.0]]))
assert "all weights" in raises(ValueError, lambda: kmeans.fit(np.zeros((2, 1)), [[0.0]], weights=[0, 0]))
assert "lloyd" in raises(ValueError, lambda: kmeans.fit(X, start, algorithm="full"))
assert "max_iter" in raises(ValueError, lambda: kmeans.fit(X, start, max_iter=0))
assert "draws" in raises(ValueError, lambda: kmeans.seeds(X, 4, [0.5], trials=3))
assert "2-D" in raises(ValueError, lambda: kmeans.fit(np.zeros(3), start))
`);
});

for (const program of ["test_cluster_hierarchy", "test_differential_evolution"]) {
  test(`${program}: SciPy 1.18.1's pinned output`, () => {
    const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), join(root, "scipy-tests", program + ".py")], { encoding: "utf8" });
    assert.equal(got, readFileSync(join(root, "test", program + ".expected"), "utf8"));
  });
}

test("what isn't here says so, before the function is called", () => {
  run(`
from scipy.optimize import Bounds
Z = hierarchy.linkage(np.arange(4.0)[:, None])
assert "not in Sagebrush yet" in raises(AttributeError, lambda: hierarchy.dendrogram(Z))
for f in [lambda: differential_evolution(bowl, box, init="sobol"),
          lambda: differential_evolution(bowl, box, strategy=lambda *a: a),
          lambda: differential_evolution(bowl, box, constraints={'type': 'ineq', 'fun': bowl})]:
    raises(NotImplementedError, f)
def never(x):
    raise AssertionError("called")
within = Bounds([-1, -1], [1, 1])
assert "1 or 2 dimensional" in raises(ValueError, lambda: hierarchy.linkage(3.0))
assert "polish=False" in raises(NotImplementedError, lambda: differential_evolution(never, box, constraints=within))
assert "'deferred'" in raises(ValueError, lambda: differential_evolution(never, box, updating='Deferred'))
raises(NotImplementedError, lambda: differential_evolution(never, box, workers=2))
raises(NotImplementedError, lambda: differential_evolution(never, box, init="halton"))
assert "recombination" in raises(ValueError, lambda: differential_evolution(never, box, recombination=2))
raises(MemoryError, lambda: differential_evolution(never, box, popsize=10**9))
raises(MemoryError, lambda: hierarchy.linkage(np.zeros((60000, 1)), "ward"))
`);
});
