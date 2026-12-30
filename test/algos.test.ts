import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The packs' kernels (engine/algos-<area> through src/runtime/algos.ts, the builtin `_algos`), by the first ones:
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
let polled: (...a: number[]) => void = () => {};
const S = require(DIST + "/src/runtime/skltree.js"), algoInstance = S.algoInstance;
const made: WebAssembly.Instance[] = [];
S.algoInstance = (of: any, host: any, beside: bigint) => {
  const inst = algoInstance(of, (...a: number[]) => (polled(...a), host(...a)), beside);
  made.push(inst);
  return inst;
};

const CLUSTER = S.algoModule("cluster");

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
  const large = CLUSTER.held.bytes;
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
  // (the refusal gave back what the other modules' idle instances held)
  assert.ok(CLUSTER.held.bytes > 30e6 && CLUSTER.held.bytes <= large && S.SKLTREE.held.bytes === 0, `${CLUSTER.held.bytes} ${S.SKLTREE.held.bytes}`);
});

test("a function that itself minimizes and clusters: each call has an instance of its own, and is run in it again", () => {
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

test("three calls deep, many times: nothing is given up, so nothing stays charged", () => {
  run(`
points = np.arange(12.0)[:, None] ** 2
calls = [0]
def middle(x):
    calls[0] += 1
    return float(hierarchy.linkage(points * x[0], "average")[-1, 2])
def outer(x):
    return x[0] ** 2 + differential_evolution(middle, [(1, 2)], rng=1, maxiter=1, popsize=5, polish=False).fun
before = held()
_skltree._test_bound(64 * 1024 * 1024)
try:
    r = differential_evolution(outer, [(-3, 3)], rng=2, maxiter=60, popsize=5, tol=0, atol=-1, polish=False)
finally:
    _skltree._test_bound(None)
assert r.nfev > 300 and calls[0] > 3000 and held() == before, (r.nfev, calls, before, held())
`);
});

test("calls within calls stay within the bound together: what each has grown to is charged before the next", () => {
  // (a process of its own: nothing of the tests above waits to be collected)
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
MB = 1024 * 1024
def run(depth, reached, size=2600):
    def f(x):
        reached.append(depth)
        if depth > 1:
            run(depth - 1, reached)
        return x[0]
    return differential_evolution(f, [(0.0, 1.0)] * 64, init=np.zeros((size, 64)), vectorized=True, updating="deferred", maxiter=0, polish=False, rng=0)
_skltree._test_bound(20 * MB)
for again in range(20):
    reached = []
    raises(MemoryError, lambda: run(4, reached))
    assert 1 <= len(reached) < 4, reached
    # (and what they leave is used again)
    assert run(1, []).nfev == 1
assert held() == (0, 0), held()
# (the arrays the outer calls hold count too: the three modules alone would fit in here)
_skltree._test_bound(36 * MB)
raises(MemoryError, lambda: run(3, []))
assert run(2, []).nfev == 1
_skltree._test_bound(64 * MB)
assert run(4, []).nfev == 1
print("ok")
`], { encoding: "utf8" });
  assert.equal(got, "ok\n");
});

test("a refused call within a call leaves nothing that the outer one, made again, has no room for", () => {
  // (the outer call's arrays wait outside its module: a new instance for the inner one is admitted beside them)
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
refused = []
def f(x):
    try:
        hierarchy.single([[1.0], [2.0]])
    except MemoryError:
        refused.append(1)
    return x[0]
_skltree._test_bound(98 * 65536)
for again in range(3):
    r = differential_evolution(f, [(0, 1)] * 64, init=np.zeros((1000, 64)), vectorized=True, updating="deferred", maxiter=0, polish=False, rng=0)
    assert r.nfev == 1 and len(refused) == again + 1, (r.nfev, refused)
assert held() == (0, 0), held()
print("ok")
`], { encoding: "utf8" });
  assert.equal(got, "ok\n");
});

test("the areas have one bound together: what one's instances hold is not there for another's", () => {
  const program = (code: string) => execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
_skltree._test_bound(32 * 1024 * 1024)
def minimize():
    return differential_evolution(lambda x: x[0], [(0, 1)] * 64, init=np.zeros((5000, 64)), vectorized=True, updating="deferred", maxiter=0, polish=False, rng=0).nfev
def cluster():
    return hierarchy.linkage(np.arange(1500.0)[:, None], "ward").shape[0]
${code}
`], { encoding: "utf8" });
  assert.equal(program("print(minimize())"), "1\n");
  assert.equal(program("print(cluster())"), "1499\n");
  assert.equal(program("print(minimize())\nraises(MemoryError, cluster)\nprint('refused')"), "1\nrefused\n");
});

test("after a call its arrays are out of the module, and an instance whose kernel failed is given up", () => {
  made.length = 0;
  run(`
failed = held()[1]
assert "refused its arguments" in raises(SystemError, lambda: _algos.call("cluster", "linkage", (), (3, 0, 0)))
assert held()[1] == failed + 1, (failed, held())
assert hierarchy.linkage(np.arange(200.0)[:, None], "ward").shape == (199, 4)
assert held()[1] == failed + 1, (failed, held())
`);
  assert.ok(made.length > 0);
  // (engine/algo-host's slots: a call's arrays, its numbers, the results)
  const x = made.at(-1)!.exports as any;
  assert.deepEqual(Array.from({ length: 64 }, (_, i) => x.alg_len(i)), Array(64).fill(0));
});

test("the command line's file of modules: each reads back as it was built, those of one stream too, in any order", async () => {
  const { algosParts, algosSide, TOGETHER } = await import(join(root, "scripts/algos-archive.mjs")), { areaBytes } = require(DIST + "/src/runtime/algos-modules.js");
  const { areas: known, madeAreas } = await import(join(root, "scripts/packs-areas.mjs"));
  // (a name misspelt in the lists would only be stored less well, and nobody would see it)
  const listed: string[] = TOGETHER.flat();
  // (subjects whose packs are on their way: listed before they are here, so that each finds its place as it comes)
  const coming = ("combinatorial delays denoise elliptic evolution expint implicit choosek knapsack kummer legendre linkage medoids minimax " +
    "numerals polynomials spheroidal tours wigner words").split(" ");
  assert.deepEqual(listed.filter((area, i) => !(Object.hasOwn(known(), area) || coming.includes(area)) || listed.indexOf(area) !== i), []);
  const whole = readFileSync(join(root, "wasm/sagebrush-algos.wasm")), built: Record<string, Uint8Array> = algosParts(whole);
  const { file, areas, blob } = await algosSide(whole), g = globalThis as any, zlib = require("node:zlib"), unpack = zlib.brotliDecompressSync;
  const names = Object.keys(built), streams = new Map<number, string[]>();
  for (const area of names) streams.set(areas[area][0], [...(streams.get(areas[area][0]) ?? []), area]);
  const together = [...streams.values()].find((s) => s.includes("certify"))!;
  assert.deepEqual(Object.keys(areas).sort(), names.sort());
  assert.deepEqual(names, madeAreas().sort());
  assert.ok(together.length > 1);
  // (a stream is a line of the lists, or a module by itself)
  for (const s of streams.values()) {
    const line: string[] = TOGETHER.find((line: string[]) => line.includes(s[0])) ?? [s[0]];
    assert.deepEqual(s, names.filter((area) => line.includes(area)));
  }
  let unpacked = 0;
  zlib.brotliDecompressSync = (...a: any[]) => (unpacked++, unpack(...a));
  try {
    g.__SAGEBRUSH_ALGOS_BIN__ = blob.toString("base64");
    for (const order of [names, [...names].reverse()]) {
      g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas };
      unpacked = 0;
      for (const area of order) assert.ok(Buffer.from(built[area]).equals(areaBytes(area)), area);
      // (each stream is unpacked once, whatever is read between two of its modules)
      assert.equal(unpacked, streams.size);
    }
    // each area as the first one asked for, and two of a stream one after the other: neither's bytes are the other's
    for (const area of names) {
      g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas };
      assert.ok(Buffer.from(built[area]).equals(areaBytes(area)), area);
    }
    for (const s of streams.values()) if (s.length > 1) {
      g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas };
      const first = areaBytes(s[0]), second = areaBytes(s[1]);
      second.fill(0);
      assert.ok(Buffer.from(built[s[0]]).equals(first) && Buffer.from(built[s[1]]).equals(areaBytes(s[1])), s[0]);
      first.fill(0);
      assert.ok(Buffer.from(built[s[2] ?? s[0]]).equals(areaBytes(s[2] ?? s[0])), s[0]);
    }
    // two at the same moment, in two threads that read one file
    const { Worker } = require("node:worker_threads"), dir = mkdtempSync(join(tmpdir(), "algos-side-"));
    try {
      writeFileSync(join(dir, file), blob);
      writeFileSync(join(dir, "cli.js"), "");
      const gate = new Int32Array(new SharedArrayBuffer(8)), [a, b] = together;
      const got = await Promise.all([a, b].map((area) => new Promise((done, fail) => {
        const w = new Worker(`const { parentPort, workerData: d } = require("node:worker_threads");
          const { areaBytes } = require(d.reader);
          globalThis.__SAGEBRUSH_ALGOS_SIDE__ = d.side;
          Atomics.add(d.gate, 0, 1);
          Atomics.notify(d.gate, 0);
          while (Atomics.load(d.gate, 0) < 2) Atomics.wait(d.gate, 0, 1, 10000);
          parentPort.postMessage(areaBytes(d.area));`,
          { eval: true, workerData: { reader: DIST + "/src/runtime/algos-modules.js", side: { file, areas }, gate, area, sagebrushCli: { entry: join(dir, "cli.js") } } });
        w.on("message", done);
        w.on("error", fail);
      })));
      assert.ok(Buffer.from(built[a]).equals(got[0] as Uint8Array) && Buffer.from(built[b]).equals(got[1] as Uint8Array));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // a stream that is damaged as it is stored: each of its areas is refused in words, and the other streams are read
    for (const s of streams.values()) {
      const bad = Buffer.from(blob), at = areas[s[0]][0];
      bad.fill(0xff, at + 40, at + 104);
      g.__SAGEBRUSH_ALGOS_BIN__ = bad.toString("base64");
      g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas };
      for (const area of s.slice(0, 2)) assert.throws(() => areaBytes(area), /^Error: sagebrush-algos\.bin isn't this build's: install Sagebrush again$/);
      const other = names.find((area) => !s.includes(area))!;
      assert.ok(Buffer.from(built[other]).equals(areaBytes(other)));
    }
    // damaged in one module: that one is refused, after another of the stream was read too
    const [a, b] = together, bytes = Buffer.from(unpack(blob.subarray(areas[a][0], areas[a][0] + areas[a][1])));
    bytes[areas[b][3] + 40] ^= 1;
    const z = zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } });
    g.__SAGEBRUSH_ALGOS_BIN__ = z.toString("base64");
    g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas: Object.fromEntries(together.map((area) => [area, [0, z.length, ...areas[area].slice(2)]])) };
    assert.ok(Buffer.from(built[a]).equals(areaBytes(a)));
    assert.throws(() => areaBytes(b), /isn't this build's/);
  } finally {
    zlib.brotliDecompressSync = unpack;
    delete g.__SAGEBRUSH_ALGOS_SIDE__;
    delete g.__SAGEBRUSH_ALGOS_BIN__;
  }
});

test("the command line's file of modules: another build's, a damaged or a missing one is said, never run", async () => {
  const { algosSide } = await import(join(root, "scripts/algos-archive.mjs")), { areaBytes } = require(DIST + "/src/runtime/algos-modules.js");
  // (each by itself: those of one stream are in the test above)
  const { file, areas, blob } = await algosSide(readFileSync(join(root, "wasm/sagebrush-algos.wasm")), []), g = globalThis as any;
  const [a, b] = Object.keys(areas);
  const use = (areas: any, bin?: Buffer) => {
    g.__SAGEBRUSH_ALGOS_SIDE__ = { file, areas };
    if (bin === undefined) delete g.__SAGEBRUSH_ALGOS_BIN__;
    else g.__SAGEBRUSH_ALGOS_BIN__ = bin.toString("base64");
  };
  try {
    use(areas, blob);
    assert.ok(WebAssembly.validate(areaBytes(a)));
    // (whole, but another area's)
    use({ ...areas, [a]: [areas[b][0], areas[b][1], areas[a][2]] }, blob);
    assert.throws(() => areaBytes(a), /isn't this build's/);
    const bad = Buffer.from(blob);
    bad[areas[a][0] + 40] ^= 1;
    use(areas, bad);
    assert.throws(() => areaBytes(a), /isn't this build's/);
    // (cut short, or empty)
    for (const n of [areas[a][0] + areas[a][1] - 1, 0]) {
      use(areas, blob.subarray(0, n));
      assert.throws(() => areaBytes(a), /isn't this build's/);
    }
    use(areas);
    assert.throws(() => areaBytes(a), /isn't beside its program/);
    assert.throws(() => areaBytes("nowhere"), /no area nowhere/);
  } finally {
    delete g.__SAGEBRUSH_ALGOS_SIDE__;
    delete g.__SAGEBRUSH_ALGOS_BIN__;
  }
});

test("without the kernels' code (no connection) everything that calls no kernel works", () => {
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
import sys
sys.modules["_algos"] = None
sys.modules["_packs"] = None
from scipy.cluster import hierarchy
from scipy.optimize import differential_evolution
from scipy.spatial.distance import cdist, pdist
from scipy.interpolate import CubicSpline, griddata
from sagebrush import kmeans, ml
from scipy import optimize, differentiate, interpolate, special as sc
import numpy as np
from scipy.interpolate import *
from scipy import stats
from sympy.physics.wigner import wigner_3j
import _matlab as M
print(interp1d([0, 1], [0, 2])(0.5), hasattr(__import__("scipy.interpolate").interpolate, "KroghInterpolator"))
print(round(float(CubicSpline([0, 1, 2, 3], [0, 1, 8, 27])(1.5)), 6))
print([round(float(v), 12) for v in (sc.eval_legendre(3, 0.5), *sc.eval_chebyt([2, 3], 0.5), sc.eval_laguerre(2, 1.0), sc.eval_hermite(3, 1.0), sc.eval_jacobi(1, 0.5, 0.5, 0.5))])
print(pdist([[0, 0], [3, 4]]).tolist(), cdist([[0]], [[3]], "sqeuclidean").tolist())
Z = [[0.0, 1.0, 3.0, 2.0], [2.0, 3.0, 4.0, 3.0]]
x = [float(i) for i in range(2100)]
s = CubicSpline(x, x)
print([round(float(v), 6) for v in (s(1.5), s.integrate(0, 300), s.antiderivative()(300.0))], PPoly([[1.0], [-1.0], [0.0]], [0.0, 1.0]).roots().tolist())
from difflib import SequenceMatcher
print(SequenceMatcher(None, [str(i) for i in range(15000)], [str(i) for i in range(1, 15001)]).get_matching_blocks()[0])
print(hierarchy.is_valid_linkage(Z), hierarchy.is_monotonic(Z), hierarchy.num_obs_linkage(Z), hierarchy.to_mlab_linkage(Z).shape, hierarchy.to_tree(Z).count)
print([round(float(v), 6) for v in
      [sc.airy(1.5)[0], sc.struve(1, 2.0), sc.jv(2.5, 3.0), sc.kv(0.5, 2.0), sc.hankel1(0, 1.0).real, sc.jv(0, 1+1j).real, sc.fresnel(1.5)[0],
       sc.spherical_jn(1, 2.0), sc.jn_zeros(1, 2)[1], sc.xlogy(np.ones(250000), 2.0)[-1], sc.sinc(0.5), sc.softplus(0.0), sc.sph_harm_y(60, 0, 0.0, 0.0).real]])
for f in (lambda: hierarchy.linkage([[0.0], [3.0]]), lambda: differential_evolution(lambda x: 1.0, [(0, 1)]), lambda: kmeans.fit([[0.0], [1.0]], [[0.0]]),
          lambda: optimize.dual_annealing(abs, [(0, 1)]), lambda: optimize.basinhopping(abs, [1.0]), lambda: optimize.direct(abs, [(0, 1)]),
          lambda: optimize.quadratic_assignment(np.eye(2), np.eye(2)), lambda: optimize.fmin_tnc(lambda x: x @ x, [1.0], approx_grad=True),
          lambda: optimize.minimize(lambda x: x @ x, [1.0], method="TNC"), lambda: optimize.curve_fit(lambda x, a: a * x, [0.0, 1.0], [0.0, 2.0]), lambda: differentiate.derivative(np.exp, 1.0),
          lambda: ml.dbscan([[0.0]]), lambda: ml.hdbscan([[0.0], [1.0]]), lambda: ml.birch_tree(), lambda: ml.bisecting_kmeans([[0.0], [1.0]], 2, [0.1, 0.9]),
          lambda: ml.rand_score([0, 1], [0, 1]), lambda: ml.ranking_pairs([0, 1], [[1, 0], [0, 1]]),
          lambda: ml.gaussian_mixture([[0.0], [1.0]]),
          lambda: interpolate.KroghInterpolator([0, 1], [1, 2]), lambda: interpolate.BarycentricInterpolator([0, 1]), lambda: interpolate.AAA([0.0, 1.0], [1.0, 2.0]),
          lambda: interpolate.griddata([[0, 0], [1, 0], [0, 1]], [1, 2, 3], [[0.2, 0.2]]), lambda: interpolate.RBFInterpolator([[0.0], [1.0]], [0.0, 1.0]),
          lambda: interpolate.pade([1.0, 1.0, 0.5], 1), lambda: RegularGridInterpolator(([0, 1],), [2, 3]), lambda: interpn(([0, 1],), [2, 3], [0.5]),
          lambda: sc.airy(1j), lambda: sc.itairy(1.0), lambda: sc.ai_zeros(2), lambda: sc.ber(1.0), lambda: sc.k0(1.0), lambda: sc.fresnel(1j),
          lambda: sc.jvp(1, 2.0), lambda: sc.jv(1, 1+1j), lambda: sc.pbdv(1.5, 2.0), lambda: sc.exprel(1.0), lambda: sc.diric(1, 3),
          lambda: sc.radian(1, 2, 3), lambda: sc.mathieu_a(1, 2.0), lambda: sc.wrightomega(1.0), lambda: sc.sph_legendre_p(2, 1, 0.5), lambda: sc.sph_harm_y(2, 1, 0.5, 0.5, diff_n=1),
          lambda: optimize.minimize(lambda x: x @ x, [1.0], method="Powell"), lambda: optimize.newton_krylov(lambda x: x, [1.0]), lambda: optimize.linprog([1, 2]),
          lambda: optimize.milp([1.0]), lambda: optimize.minimize(lambda x: x[0] ** 2, [1.0], method="SLSQP"), lambda: optimize.isotonic_regression([1.0, 2.0]),
          lambda: optimize.minimize(lambda x: x[0] ** 2, [1.0], method="trust-constr"), lambda: optimize.nnls([[1.0]], [1.0]),
          lambda: stats.wasserstein_distance([0, 1, 3], [5, 6, 8]), lambda: M._B["quadprog"].call(1, [1.0, -1.0]),
          lambda: M._B["coneprog"].call(1, [1.0, M._B["secondordercone"].call(1, [1.0, 0.0, 0.0, -1.0])]), lambda: M._B["lsqlin"].call(1, [1.0, 1.0]),
          lambda: sc.eval_chebyu(3, 0.5), lambda: sc.legendre(3), lambda: sc.hyp0f1(1.5, 2.0), lambda: sc.hyp1f1(1, 2, 1j), lambda: sc.hyp2f1(1, 2, 3, 1j),
          lambda: sc.sici(1.0), lambda: sc.stirling2(3, 2), lambda: sc.pro_cv(0, 1, 1.0), lambda: sc.lqn(2, 0.5), lambda: sc.wofz(1.0),
          lambda: sc.elliprf(1.0, 2.0, 3.0), lambda: wigner_3j(1, 1, 2, 0, 0, 0)):
    try:
        f()
    except ImportError:
        print("ImportError")
`], { encoding: "utf8" });
  assert.equal(got, "1.0 True\n3.375\n[-0.4375, -0.5, -1.0, -0.5, -4.0, 0.75]\n[5.0] [[9.0]]\n[1.5, 45000.0, 45000.0] [0.0, 1.0]\nMatch(a=1, b=0, size=14999)\nTrue True 3 (2, 3) 3\n[0.071749, 0.646764, 0.41271, 0.119938, 0.765198, 0.937608, 0.697505, 0.435398, 7.015587, 0.693147, 0.63662, 0.693147, 3.103043]\n" + "ImportError\n".repeat(66));
});

// (from 100 points on their kernels are asked, but what the loops in Python can do needs none)
test("without the packs scipy.interpolate does what it did before them; what needs a kernel says that it isn't there", () => {
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
import sys
sys.modules["_algos"] = None
sys.modules["_packs"] = None
from scipy.interpolate import *
import numpy as np
x = np.arange(150) * .1
y = np.sin(x + .1)
closed = np.r_[y[:-1], y[0]]
t = splrep(x, y)
print(sproot(t).round(6).tolist(), len(splrep(x, y, s=.5)[0]), make_interp_spline(x, y)(1.05).round(8))
print(len(splrep(x, closed, per=1)[0]), len(make_lsq_spline(x, y, [0]*4 + [5] + [x[-1]]*4).c), len(splprep([x, y], s=1)[0][0]))
for f in (lambda: UnivariateSpline(x, y), lambda: make_smoothing_spline(x, y), lambda: splrep(x, closed, s=1, per=1),
          lambda: make_interp_spline(x, closed, bc_type="periodic"), lambda: CubicSpline(x, y).roots(),
          lambda: RectBivariateSpline(x, x, np.outer(y, y))):
    try:
        f()
    except ImportError:
        print("ImportError")
`], { encoding: "utf8" });
  assert.equal(got, "[3.041593, 6.183185, 9.324778, 12.466371] 13 0.9127637\n156 5 13\n" + "ImportError\n".repeat(6));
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
    if (dst.length < 100) return; // (the call's numbers)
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

test("Stop in an engine crate below a kernel: KeyboardInterrupt, and a failure stays a SystemError; the next call is right", () => {
  // (the first to ask is the loop over the zeros of Ai, by sagebrush_interrupt::check, before it asks for itself: the crate says that it stops,
  // the last number of a poll, and traps)
  const zeros = `
from scipy.special import ai_zeros
def right():
    a, ap, ai, aip = ai_zeros(200)
    assert abs(a[0] + 2.338107410459767) < 1e-14 and len(a) == 200 and (np.diff(a) < 0).all()
right()
`;
  let polls = -1, said = 0;
  c.R.importModule("sys").stop_at_once = Obj.builtin(() => ((polls = 0), null), "stop_at_once");
  polled = (op, _i, _l, _r, _o, _c, extra) => {
    if (op !== 0) return;
    if (extra === 1) said++;
    else if (polls >= 0 && ++polls === 1) requestCtrlC();
  };
  try {
    run(zeros + `
import sys
sys.stop_at_once()
raises(KeyboardInterrupt, lambda: ai_zeros(100000))
right()
right()
`);
  } finally {
    polled = () => {};
  }
  assert.equal(said, 1);
  // (a trap that nobody announced)
  let fails = true;
  polled = () => {
    if (!fails) return;
    fails = false;
    throw new WebAssembly.RuntimeError("unreachable");
  };
  try {
    run(zeros.replace(/\nright\(\)\n$/, "\n") + `
assert "the kernel failed: unreachable" in raises(SystemError, lambda: ai_zeros(100))
right()
`);
    assert.equal(fails, false);
  } finally {
    polled = () => {};
  }
});

test("Stop that a kernel hears through the crate's flag and returns from: its instance is used again, without that Stop", () => {
  // (exact linear programs ask for themselves and then by sagebrush_interrupt::requested: the request comes between the two)
  let polls = -1, said = 0;
  c.R.importModule("sys").stop_at_second = Obj.builtin(() => ((polls = 0), null), "stop_at_second");
  polled = (op, _i, _l, _r, _o, _c, extra) => {
    if (op !== 0) return;
    if (extra === 1) said++;
    else if (polls >= 0 && ++polls === 2) requestCtrlC();
  };
  try {
    const right = `
from _packs import certify_certify as K
import sys
p = K.Program([1, 1], [[1, 2], [3, 1]], [4, 6], None, [0, 0])
def right():
    assert [str(x) for x in K.solve(p).x] == ["8/5", "6/5"]
right()
`;
    run(right + "sys.stop_at_second()\nraises(KeyboardInterrupt, right)");
    const before = made.length;
    run(right);
    assert.deepEqual([said, made.length], [0, before]);
  } finally {
    polled = () => {};
  }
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
from scipy import special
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
# a series of large parameters, which has no limit but Stop
stops("hyp2f1", lambda: special.hyp2f1(1e5, 2.28, 30, 0.5))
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

test("memory: clustering by a metric of one's own is refused before the metric is called, with the order of the leaves too", () => {
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
calls = [0]
def metric(a, b):
    calls[0] += 1
    return 1.0
X, MB = np.arange(360.0)[:, None], 1024 * 1024
Z = hierarchy.linkage(X)
for bound, f in [(2, lambda: hierarchy.fclusterdata(X, 2, metric=metric)), (2, lambda: hierarchy.linkage(X, metric=metric)),
                 (3, lambda: hierarchy.linkage(X, metric=metric, optimal_ordering=True)), (3, lambda: hierarchy.optimal_leaf_ordering(Z, X, metric=metric))]:
    _skltree._test_bound(bound * MB)
    raises(MemoryError, f)
    assert calls == [0], calls
_skltree._test_bound(None)
assert hierarchy.linkage(X, metric=metric, optimal_ordering=True).shape == (359, 4) and calls == [360 * 359 // 2]
print("ok")
`], { encoding: "utf8" });
  assert.equal(got, "ok\n");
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
_skltree._test_bound(int((${CLUSTER.start + 4 * 65536} + ${need}) / 0.9))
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
const { algosParts, packAlgos } = require(${JSON.stringify(join(root, "scripts/algos-archive.mjs"))});
const leb = (b, i) => { let r = 0, s = 0, x; do { x = b[i++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return [r, i]; };
const enc = (n) => { const o = []; do { const x = n % 128; n = Math.floor(n / 128); o.push(n ? x | 128 : x); } while (n); return o; };
const capped = (b) => {
  for (let i = 8; i < b.length; ) {
    const id = b[i], [size, at] = leb(b, i + 1);
    if (id === 5) {
      if (b[at] !== 1 || b[at + 1] !== 0) throw new Error("the memory section");
      const section = [1, 1, ...enc(leb(b, at + 2)[0]), ...enc(${pages})];
      return Buffer.concat([b.subarray(0, i), Buffer.from([5, section.length, ...section]), b.subarray(at + size)]);
    }
    i = at + size;
  }
};
const parts = Object.entries(algosParts(readFileSync(${JSON.stringify(join(root, "wasm/sagebrush-algos.wasm"))})));
globalThis.__SAGEBRUSH_ALGOS__ = packAlgos(Object.fromEntries(parts.map(([area, b]) => [area, capped(b)]))).toString("base64");
`);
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

test("sagebrush.ml: each function, through its kernel", () => {
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), join(root, "test/ml_core.py")], { encoding: "utf8" });
  assert.equal(got, readFileSync(join(root, "test/ml_core.expected"), "utf8"));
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

for (const program of ["test_cluster_hierarchy", "test_differential_evolution", "test_differential_evolution_crossing"]) {
  test(`${program}: SciPy 1.18.1's pinned output`, () => {
    const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), join(root, "scipy-tests", program + ".py")], { encoding: "utf8" });
    assert.equal(got, readFileSync(join(root, "test", program + ".expected"), "utf8"));
  });
}

test("NumPy's integers and floats as arguments, and what SciPy refuses", () => {
  run(`
i, X = np.int64, np.arange(6.0).reshape(3, 2)
u = np.random.RandomState(0).random(3)
assert kmeans.seeds(X, i(2), u, trials=i(2)).tolist() == kmeans.seeds(X, 2, u, trials=2).tolist() == [1, 2]
assert kmeans.fit(X, X[:2], max_iter=i(2), tol=np.float32(0))[0].tolist() == kmeans.fit(X, X[:2], max_iter=2, tol=0)[0].tolist() == [0, 1, 1]
raises(TypeError, lambda: kmeans.fit(X, X[:2], max_iter=2.0))
Z = hierarchy.linkage(X)
assert hierarchy.fcluster(Z, i(1), "maxclust", depth=i(2)).tolist() == [1, 1, 1] and hierarchy.inconsistent(Z, i(3)).shape == (2, 4)
a, b = [differential_evolution(bowl, box, rng=t(3), maxiter=t(4), popsize=t(5), tol=t(0), atol=t(0), mutation=(t(0), t(1)), recombination=t(1), polish=False) for t in (int, i)]
assert a.x.tolist() == b.x.tolist() and a.nfev == b.nfev
# (numbers, not None or text, and a whole number of members)
for tol in (None, "0.01"):
    assert "real number" in raises(TypeError, lambda: differential_evolution(bowl, box, tol=tol))
raises(TypeError, lambda: differential_evolution(bowl, box, popsize=3.5, callback=lambda intermediate_result: False))
start = np.random.default_rng(1).random((7, 2))
a, b = [differential_evolution(bowl, box, rng=1, maxiter=2, popsize=p, init=start, polish=False, callback=lambda intermediate_result: False) for p in (3.5, 15)]
assert a.x.tolist() == b.x.tolist() and a.population.shape == (7, 2)
assert differential_evolution(bowl, box, rng=1, maxiter=1, popsize=2.4, polish=False).population.shape == (5, 2)
for f in (hierarchy.leaves_list, lambda Z: hierarchy.optimal_leaf_ordering(Z, X)):
    assert "must contain doubles" in raises(TypeError, lambda: f(Z.astype(np.float32)))
assert "Number of workers" in raises(RuntimeError, lambda: differential_evolution(bowl, box, workers=0))
assert "upper bound" in raises(ValueError, lambda: differential_evolution(bowl, [(1, -1), (0, 2)], maxiter=1))
one = differential_evolution(bowl, box, x0=[[0, 1]], rng=1, polish=False)
assert one.x.tolist() == differential_evolution(bowl, box, x0=[0, 1], rng=1, polish=False).x.tolist()
# polishing asks through the given worker, a point at a time
asked = []
def w(f, X):
    X = list(X)
    asked.append(len(X))
    return list(map(f, X))
r = differential_evolution(lambda x: (x[0] - 0.25) ** 2, [(0, 1)], workers=w, rng=0, maxiter=0, updating="deferred")
assert asked == [15] + [1] * (r.nfev - 15) and len(asked) > 5, (asked, r.nfev)
`);
});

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

test("_algos.call: an area and a kernel that aren't there, a wrong array or function are named", () => {
  run(`
raises(Exception, lambda: _algos.call("nowhere", "linkage", (), ()))
assert "has no kernel nothing" in raises(SystemError, lambda: _algos.call("cluster", "nothing", (), ()))
assert "refused its arguments" in raises(SystemError, lambda: _algos.call("cluster", "linkage", (), (3, 0, 0)))
assert "C-contiguous" in raises(TypeError, lambda: _algos.call("cluster", "linkage", (np.arange(3),), (3, 0, 0)))
assert "C-contiguous" in raises(TypeError, lambda: _algos.call("cluster", "linkage", ([1.0],), (3, 0, 0)))
assert hierarchy.linkage(np.arange(4.0)[:, None]).shape == (3, 4)
`);
});

test("the packs' file: what is packed is read back, and anything else is refused", async () => {
  const { algosParts, packAlgos } = await import(join(root, "scripts/algos-archive.mjs")), wasm = (...b: number[]) => Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...b]);
  const parts = { b: wasm(), a: wasm(...Array(300).fill(0)) }, packed = packAlgos(parts);
  assert.deepEqual(Object.entries(algosParts(packed)).map(([k, v]: any) => [k, v.length]), [["a", 308], ["b", 8]]);
  assert.ok(algosParts(packed).a.equals(parts.a) && WebAssembly.validate(packed));
  assert.throws(() => packAlgos({ "a/b": wasm() }), /lowercase/);
  for (const bad of [wasm(0), wasm(1, 0), wasm(0, 9, 1, 97, 0), packed.subarray(0, 100), Buffer.concat([packed, packed.subarray(8)])]) assert.throws(() => algosParts(bad), /not the modules/);
});
